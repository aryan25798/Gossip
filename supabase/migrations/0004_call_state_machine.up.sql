-- 0004_call_state_machine.up.sql
-- Additive, idempotent migration for authoritative voice/video call state machine and signaling audit/dedupe.

ALTER TABLE public.calls
    ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
    ADD COLUMN IF NOT EXISTS connected_at timestamptz,
    ADD COLUMN IF NOT EXISTS ended_at timestamptz,
    ADD COLUMN IF NOT EXISTS end_reason text,
    ADD COLUMN IF NOT EXISTS caller_connection_state text NOT NULL DEFAULT 'new',
    ADD COLUMN IF NOT EXISTS receiver_connection_state text NOT NULL DEFAULT 'new',
    ADD COLUMN IF NOT EXISTS expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS client_call_id text,
    ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS idx_calls_client_call_id
    ON public.calls (client_call_id)
    WHERE client_call_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_calls_caller_status
    ON public.calls (caller_id, status);

CREATE INDEX IF NOT EXISTS idx_calls_receiver_status
    ON public.calls (receiver_id, status);

CREATE INDEX IF NOT EXISTS idx_calls_caller_created
    ON public.calls (caller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_calls_receiver_created
    ON public.calls (receiver_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_calls_status_expires
    ON public.calls (status, expires_at);

CREATE TABLE IF NOT EXISTS public.call_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id text UNIQUE NOT NULL,
    call_id uuid NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
    sender_id uuid,
    receiver_id uuid,
    event_type text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_call_events_call_created
    ON public.call_events (call_id, created_at ASC);

ALTER TABLE public.call_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_call_events_select ON public.call_events;
CREATE POLICY p_call_events_select ON public.call_events
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.calls c
            WHERE c.id = call_events.call_id
              AND (c.caller_id = auth.uid() OR c.receiver_id = auth.uid() OR public.is_admin_or_super(auth.uid()))
        )
    );

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.calls;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;
