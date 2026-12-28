-- 0003_production_hardening_and_features.up.sql
-- Additive, idempotent migration for Gossip production hardening, search indexes,
-- message pinning/starring, user preferences, status reactions/font/privacy, and RLS fixes.
-- Safe against existing customer data: never drops or truncates tables.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Additive columns on existing tables
ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
    ADD COLUMN IF NOT EXISTS pinned_by uuid REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.user_statuses
    ADD COLUMN IF NOT EXISTS font text,
    ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS privacy text NOT NULL DEFAULT 'friends';

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS dedupe_key text;

-- 2. New tables: starred_messages & user_preferences
CREATE TABLE IF NOT EXISTS public.starred_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, message_id)
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
    user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    show_last_seen text NOT NULL DEFAULT 'everyone' CHECK (show_last_seen IN ('everyone', 'friends', 'nobody')),
    show_online_status boolean NOT NULL DEFAULT true,
    read_receipts boolean NOT NULL DEFAULT true,
    ai_smart_replies boolean NOT NULL DEFAULT true,
    ai_tone text NOT NULL DEFAULT 'natural',
    enter_to_send boolean NOT NULL DEFAULT true,
    notify_messages boolean NOT NULL DEFAULT true,
    notify_calls boolean NOT NULL DEFAULT true,
    notify_friend_requests boolean NOT NULL DEFAULT true,
    notify_status boolean NOT NULL DEFAULT true,
    notification_sound boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. RLS for new tables
ALTER TABLE public.starred_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_starred_select_own ON public.starred_messages;
CREATE POLICY p_starred_select_own ON public.starred_messages
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_starred_insert_own ON public.starred_messages;
CREATE POLICY p_starred_insert_own ON public.starred_messages
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND NOT public.is_user_banned(auth.uid())
        AND public.is_conversation_member(conversation_id)
    );

DROP POLICY IF EXISTS p_starred_delete_own ON public.starred_messages;
CREATE POLICY p_starred_delete_own ON public.starred_messages
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_preferences_select_own ON public.user_preferences;
CREATE POLICY p_preferences_select_own ON public.user_preferences
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_preferences_insert_own ON public.user_preferences;
CREATE POLICY p_preferences_insert_own ON public.user_preferences
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS p_preferences_update_own ON public.user_preferences;
CREATE POLICY p_preferences_update_own ON public.user_preferences
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- 4. RLS hardening on existing tables (fixes critical escalation/tampering flaws)

-- 4a. conversation_participants: block arbitrary self-join & role escalation
DROP POLICY IF EXISTS p_participants_insert_scoped ON public.conversation_participants;
CREATE POLICY p_participants_insert_scoped ON public.conversation_participants
    FOR INSERT TO authenticated
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (
            public.is_admin_or_super(auth.uid())
            OR public.is_conversation_admin(conversation_id, auth.uid())
            OR EXISTS (
                SELECT 1 FROM public.conversations c
                WHERE c.id = conversation_id AND c.created_by = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS p_participants_update_scoped ON public.conversation_participants;
CREATE POLICY p_participants_update_scoped ON public.conversation_participants
    FOR UPDATE TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR public.is_conversation_admin(conversation_id, auth.uid())
            OR public.is_admin_or_super(auth.uid())
        )
    )
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR public.is_conversation_admin(conversation_id, auth.uid())
            OR public.is_admin_or_super(auth.uid())
        )
    );

CREATE OR REPLACE FUNCTION public.enforce_participant_update_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL OR current_setting('role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;
    IF public.is_admin_or_super(auth.uid()) THEN
        RETURN NEW;
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_conversation_admin(OLD.conversation_id, auth.uid()) THEN
        RAISE EXCEPTION 'Only group admins or owners can modify participant roles';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id THEN
        RAISE EXCEPTION 'Cannot reassign participant membership identity';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_participant_update_scope ON public.conversation_participants;
CREATE TRIGGER trg_enforce_participant_update_scope
    BEFORE UPDATE ON public.conversation_participants
    FOR EACH ROW EXECUTE FUNCTION public.enforce_participant_update_scope();

-- 4b. messages: restrict non-sender updates to reactions, status, deleted_for, and pin metadata
CREATE OR REPLACE FUNCTION public.enforce_message_update_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL OR current_setting('role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;
    IF public.is_admin_or_super(auth.uid()) OR OLD.sender_id = auth.uid() THEN
        RETURN NEW;
    END IF;
    IF NEW.content IS DISTINCT FROM OLD.content
       OR NEW.media_url IS DISTINCT FROM OLD.media_url
       OR NEW.message_type IS DISTINCT FROM OLD.message_type
       OR NEW.is_deleted IS DISTINCT FROM OLD.is_deleted
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id THEN
        RAISE EXCEPTION 'Only the message sender or an admin can edit or delete message content';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_message_update_scope ON public.messages;
CREATE TRIGGER trg_enforce_message_update_scope
    BEFORE UPDATE ON public.messages
    FOR EACH ROW EXECUTE FUNCTION public.enforce_message_update_scope();

-- 4c. conversations: restrict group metadata changes to owner/admin
CREATE OR REPLACE FUNCTION public.enforce_conversation_metadata_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL OR current_setting('role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;
    IF public.is_admin_or_super(auth.uid()) THEN
        RETURN NEW;
    END IF;
    IF OLD.type = 'group' AND (
        NEW.title IS DISTINCT FROM OLD.title
        OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
        OR NEW.created_by IS DISTINCT FROM OLD.created_by
    ) AND NOT public.is_conversation_admin(OLD.id, auth.uid()) THEN
        RAISE EXCEPTION 'Only group admins or owners can modify group metadata';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_conversation_metadata_scope ON public.conversations;
CREATE TRIGGER trg_enforce_conversation_metadata_scope
    BEFORE UPDATE ON public.conversations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_conversation_metadata_scope();

-- 4d. contacts: blocked users cannot unblock or delete the blocker's block row
DROP POLICY IF EXISTS p_contacts_update ON public.contacts;
CREATE POLICY p_contacts_update ON public.contacts
    FOR UPDATE TO authenticated
    USING (
        public.is_admin_or_super(auth.uid())
        OR (
            NOT public.is_user_banned(auth.uid())
            AND (
                user_id = auth.uid()
                OR (contact_user_id = auth.uid() AND status <> 'blocked')
            )
        )
    )
    WITH CHECK (
        public.is_admin_or_super(auth.uid())
        OR (
            NOT public.is_user_banned(auth.uid())
            AND (
                user_id = auth.uid()
                OR (contact_user_id = auth.uid() AND status <> 'blocked')
            )
        )
    );

DROP POLICY IF EXISTS p_contacts_delete ON public.contacts;
CREATE POLICY p_contacts_delete ON public.contacts
    FOR DELETE TO authenticated
    USING (
        public.is_admin_or_super(auth.uid())
        OR (
            NOT public.is_user_banned(auth.uid())
            AND (
                user_id = auth.uid()
                OR (contact_user_id = auth.uid() AND status <> 'blocked')
            )
        )
    );

-- 5. Performance & Search Indexes
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
    ON public.messages (conversation_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_conv_client_id
    ON public.messages (conversation_id, client_message_id)
    WHERE client_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_status
    ON public.messages (conversation_id, status);

CREATE INDEX IF NOT EXISTS idx_messages_sender
    ON public.messages (sender_id);

CREATE INDEX IF NOT EXISTS idx_messages_content_trgm
    ON public.messages USING gin (content gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_users_searchable_trgm
    ON public.users USING gin (searchable_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_conv_participants_conv_user
    ON public.conversation_participants (conversation_id, user_id);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user_archived
    ON public.conversation_participants (user_id, is_archived);

CREATE INDEX IF NOT EXISTS idx_starred_messages_user_conv
    ON public.starred_messages (user_id, conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_dedupe
    ON public.notifications (user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;
