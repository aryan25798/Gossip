-- =============================================================================
-- Migration: 0006_polls_and_disappearing.down.sql
-- Reverses 0006_polls_and_disappearing.up.sql safely.
-- =============================================================================

BEGIN;

DROP TABLE IF EXISTS public.poll_votes;
DROP TABLE IF EXISTS public.polls;

DROP INDEX IF EXISTS idx_messages_expires_at;
ALTER TABLE public.messages DROP COLUMN IF EXISTS expires_at;
ALTER TABLE public.conversations DROP COLUMN IF EXISTS disappearing_ttl_seconds;

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_message_type_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_message_type_check
    CHECK (message_type::text = ANY (ARRAY['text', 'image', 'video', 'audio', 'document', 'file', 'system']::text[]));

COMMIT;
