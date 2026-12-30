-- =============================================================================
-- Migration: 0005_admin_audit_hardening.up.sql
-- Hardens admin_audit_logs (reason, correlation_id, before/after state, outcome,
-- server-only append-only immutability) and adds admin analytics indexes.
-- Safe, idempotent, and non-destructive to existing data.
-- =============================================================================

BEGIN;

-- 1. Extend admin_audit_logs with structured forensic fields
ALTER TABLE public.admin_audit_logs
    ADD COLUMN IF NOT EXISTS reason TEXT,
    ADD COLUMN IF NOT EXISTS correlation_id TEXT,
    ADD COLUMN IF NOT EXISTS before_state JSONB,
    ADD COLUMN IF NOT EXISTS after_state JSONB,
    ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT 'success';

-- 2. Enforce server-only append-only audit trail
DROP POLICY IF EXISTS p_admin_audit_logs_insert ON public.admin_audit_logs;
DROP POLICY IF EXISTS p_admin_audit_logs_update ON public.admin_audit_logs;
DROP POLICY IF EXISTS p_admin_audit_logs_delete ON public.admin_audit_logs;

REVOKE INSERT, UPDATE, DELETE ON public.admin_audit_logs FROM anon, authenticated;

-- 3. Indexes for fast audit log browsing and admin operational analytics
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action_created
    ON public.admin_audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_id
    ON public.admin_audit_logs (admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_created_at
    ON public.users (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_last_seen_at
    ON public.users (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_reports_status_created
    ON public.message_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_status_flagged
    ON public.messages (created_at DESC)
    WHERE status = 'flagged';

COMMIT;
