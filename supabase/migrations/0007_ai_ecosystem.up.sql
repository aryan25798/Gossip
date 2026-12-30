-- =============================================================================
-- Migration: 0007_ai_ecosystem.up.sql
-- Adds persistent Gossip AI conversations, messages, encrypted BYOK credentials,
-- optional user AI memory, non-sensitive AI usage logs, and group opt-in AI flag.
-- Safe, idempotent, and non-destructive to existing data.
-- =============================================================================

BEGIN;

-- 1. Dedicated Gossip AI conversations (per user)
CREATE TABLE IF NOT EXISTS public.ai_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title text NOT NULL DEFAULT 'New Chat',
    preferred_provider text NOT NULL DEFAULT 'auto' CHECK (preferred_provider IN ('auto', 'openai', 'gemini')),
    preferred_model text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_updated
    ON public.ai_conversations (user_id, updated_at DESC);

ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_ai_conversations_owner ON public.ai_conversations;
CREATE POLICY p_ai_conversations_owner ON public.ai_conversations
    FOR ALL TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

-- 2. AI conversation messages
CREATE TABLE IF NOT EXISTS public.ai_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
    content text NOT NULL DEFAULT '',
    provider text CHECK (provider IN ('openai', 'gemini') OR provider IS NULL),
    model text,
    attachments jsonb,
    tool_calls jsonb,
    usage jsonb,
    feedback text CHECK (feedback IN ('up', 'down') OR feedback IS NULL),
    status text NOT NULL DEFAULT 'completed',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_created
    ON public.ai_messages (conversation_id, created_at ASC);

ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_ai_messages_owner ON public.ai_messages;
CREATE POLICY p_ai_messages_owner ON public.ai_messages
    FOR ALL TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

-- 3. Encrypted user-managed BYOK AI credentials (server-only access)
CREATE TABLE IF NOT EXISTS public.user_ai_credentials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('openai', 'gemini')),
    encrypted_key text NOT NULL,
    key_iv text NOT NULL,
    key_tag text NOT NULL,
    masked_key text NOT NULL,
    is_enabled boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, provider)
);

ALTER TABLE public.user_ai_credentials ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_user_ai_credentials_deny_client ON public.user_ai_credentials;
CREATE POLICY p_user_ai_credentials_deny_client ON public.user_ai_credentials
    FOR ALL TO authenticated
    USING (false)
    WITH CHECK (false);

REVOKE ALL ON public.user_ai_credentials FROM anon, authenticated;

-- 4. Optional user-controlled AI memory
CREATE TABLE IF NOT EXISTS public.user_ai_memory (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    key text NOT NULL,
    value text NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_memory_user
    ON public.user_ai_memory (user_id);

ALTER TABLE public.user_ai_memory ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_user_ai_memory_owner ON public.user_ai_memory;
CREATE POLICY p_user_ai_memory_owner ON public.user_ai_memory
    FOR ALL TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

-- 5. Non-sensitive AI usage & telemetry logs (never stores prompts or responses)
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    provider text NOT NULL,
    model text NOT NULL,
    feature text NOT NULL,
    status text NOT NULL,
    fallback_used boolean NOT NULL DEFAULT false,
    prompt_tokens integer,
    completion_tokens integer,
    latency_ms integer,
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created
    ON public.ai_usage_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_provider_created
    ON public.ai_usage_logs (provider, created_at DESC);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_ai_usage_logs_admin_select ON public.ai_usage_logs;
CREATE POLICY p_ai_usage_logs_admin_select ON public.ai_usage_logs
    FOR SELECT TO authenticated
    USING (public.is_admin_or_super(auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.ai_usage_logs FROM anon, authenticated;

-- 6. Additive columns on user_preferences & conversations
ALTER TABLE public.user_preferences
    ADD COLUMN IF NOT EXISTS ai_preferred_provider text DEFAULT 'auto',
    ADD COLUMN IF NOT EXISTS ai_fallback_enabled boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS ai_memory_enabled boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS ai_response_language text DEFAULT 'auto';

ALTER TABLE public.conversations
    ADD COLUMN IF NOT EXISTS ai_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS ai_enabled_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS ai_enabled_at timestamptz;

COMMIT;
