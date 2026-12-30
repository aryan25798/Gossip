-- =============================================================================
-- Migration: 0007_ai_ecosystem.down.sql
-- Reverses 0007_ai_ecosystem.up.sql safely.
-- =============================================================================

BEGIN;

ALTER TABLE public.conversations
    DROP COLUMN IF EXISTS ai_enabled_at,
    DROP COLUMN IF EXISTS ai_enabled_by,
    DROP COLUMN IF EXISTS ai_enabled;

ALTER TABLE public.user_preferences
    DROP COLUMN IF EXISTS ai_response_language,
    DROP COLUMN IF EXISTS ai_memory_enabled,
    DROP COLUMN IF EXISTS ai_fallback_enabled,
    DROP COLUMN IF EXISTS ai_preferred_provider;

DROP TABLE IF EXISTS public.ai_usage_logs;
DROP TABLE IF EXISTS public.user_ai_memory;
DROP TABLE IF EXISTS public.user_ai_credentials;
DROP TABLE IF EXISTS public.ai_messages;
DROP TABLE IF EXISTS public.ai_conversations;

COMMIT;
