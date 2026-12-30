-- =============================================================================
-- Migration: 0006_polls_and_disappearing.up.sql
-- Adds group/chat polls (public.polls, public.poll_votes) and disappearing
-- messages (conversations.disappearing_ttl_seconds, messages.expires_at).
-- Safe, idempotent, and non-destructive to existing data.
-- =============================================================================

BEGIN;

-- 1. Allow 'poll' message type
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_message_type_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_message_type_check
    CHECK (message_type::text = ANY (ARRAY['text', 'image', 'video', 'audio', 'document', 'file', 'system', 'poll']::text[]));

-- 2. Disappearing messages TTL on conversations and expiry on messages
ALTER TABLE public.conversations
    ADD COLUMN IF NOT EXISTS disappearing_ttl_seconds integer NOT NULL DEFAULT 0;

ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_messages_expires_at
    ON public.messages (expires_at)
    WHERE expires_at IS NOT NULL;

-- 3. Polls table
CREATE TABLE IF NOT EXISTS public.polls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    message_id uuid UNIQUE NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
    created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    question text NOT NULL,
    options jsonb NOT NULL DEFAULT '[]'::jsonb,
    allow_multiple boolean NOT NULL DEFAULT false,
    is_closed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Poll votes table
CREATE TABLE IF NOT EXISTS public.poll_votes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
    option_id text NOT NULL,
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (poll_id, option_id, user_id)
);

-- 5. Indexes
CREATE INDEX IF NOT EXISTS idx_polls_conversation
    ON public.polls (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll
    ON public.poll_votes (poll_id);

CREATE INDEX IF NOT EXISTS idx_poll_votes_user
    ON public.poll_votes (user_id);

-- 6. Member-scoped Row-Level Security
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_polls_select ON public.polls;
CREATE POLICY p_polls_select ON public.polls
    FOR SELECT TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND public.is_conversation_member(conversation_id)
    );

DROP POLICY IF EXISTS p_polls_insert ON public.polls;
CREATE POLICY p_polls_insert ON public.polls
    FOR INSERT TO authenticated
    WITH CHECK (
        created_by = auth.uid()
        AND NOT public.is_user_banned(auth.uid())
        AND public.is_conversation_member(conversation_id)
    );

DROP POLICY IF EXISTS p_polls_update ON public.polls;
CREATE POLICY p_polls_update ON public.polls
    FOR UPDATE TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND (created_by = auth.uid() OR public.is_conversation_admin(conversation_id, auth.uid()) OR public.is_admin_or_super(auth.uid()))
    )
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (created_by = auth.uid() OR public.is_conversation_admin(conversation_id, auth.uid()) OR public.is_admin_or_super(auth.uid()))
    );

ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_poll_votes_select ON public.poll_votes;
CREATE POLICY p_poll_votes_select ON public.poll_votes
    FOR SELECT TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.polls p
            WHERE p.id = poll_votes.poll_id
              AND public.is_conversation_member(p.conversation_id)
        )
    );

DROP POLICY IF EXISTS p_poll_votes_insert ON public.poll_votes;
CREATE POLICY p_poll_votes_insert ON public.poll_votes
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND NOT public.is_user_banned(auth.uid())
        AND EXISTS (
            SELECT 1 FROM public.polls p
            WHERE p.id = poll_votes.poll_id
              AND NOT p.is_closed
              AND public.is_conversation_member(p.conversation_id)
        )
    );

DROP POLICY IF EXISTS p_poll_votes_delete ON public.poll_votes;
CREATE POLICY p_poll_votes_delete ON public.poll_votes
    FOR DELETE TO authenticated
    USING (
        user_id = auth.uid()
        AND NOT public.is_user_banned(auth.uid())
    );

-- 7. Realtime publication
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.polls;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.poll_votes;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

COMMIT;
