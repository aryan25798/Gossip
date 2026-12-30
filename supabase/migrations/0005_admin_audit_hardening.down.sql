-- =============================================================================
-- Migration: 0005_admin_audit_hardening.down.sql
-- Reverses 0005_admin_audit_hardening.up.sql safely.
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS idx_messages_status_flagged;
DROP INDEX IF EXISTS idx_message_reports_status_created;
DROP INDEX IF EXISTS idx_users_last_seen_at;
DROP INDEX IF EXISTS idx_users_created_at;
DROP INDEX IF EXISTS idx_admin_audit_logs_admin_id;
DROP INDEX IF EXISTS idx_admin_audit_logs_action_created;
DROP INDEX IF EXISTS idx_admin_audit_logs_created_at;

GRANT INSERT ON public.admin_audit_logs TO authenticated;

CREATE POLICY p_admin_audit_logs_insert ON public.admin_audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (public.is_admin_or_super(auth.uid()) AND (admin_id IS NULL OR admin_id = auth.uid()));

ALTER TABLE public.admin_audit_logs
    DROP COLUMN IF EXISTS outcome,
    DROP COLUMN IF EXISTS after_state,
    DROP COLUMN IF EXISTS before_state,
    DROP COLUMN IF EXISTS correlation_id,
    DROP COLUMN IF EXISTS reason;

COMMIT;
