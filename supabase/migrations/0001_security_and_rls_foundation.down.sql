-- =============================================================================
-- Migration Rollback: 0001_security_and_rls_foundation.down.sql
-- Purpose: Reverts Phase 2 migration objects safely without deleting table data.
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS idx_notifications_user_read_created;
DROP INDEX IF EXISTS idx_user_statuses_expires;
DROP INDEX IF EXISTS idx_contacts_target_status;
DROP INDEX IF EXISTS idx_contacts_user_status;

DROP POLICY IF EXISTS "Authenticated Upload novachat-media" ON storage.objects;
UPDATE storage.buckets SET allowed_mime_types = NULL WHERE id = 'novachat-media';

DROP POLICY IF EXISTS p_authenticated_delete_user_statuses ON public.user_statuses;
DROP POLICY IF EXISTS p_authenticated_update_user_statuses ON public.user_statuses;
DROP POLICY IF EXISTS p_authenticated_insert_user_statuses ON public.user_statuses;
DROP POLICY IF EXISTS p_authenticated_select_user_statuses ON public.user_statuses;
DROP POLICY IF EXISTS p_push_subscriptions_owner ON public.push_subscriptions;
DROP POLICY IF EXISTS p_notifications_delete ON public.notifications;
DROP POLICY IF EXISTS p_notifications_update ON public.notifications;
DROP POLICY IF EXISTS p_notifications_insert ON public.notifications;
DROP POLICY IF EXISTS p_notifications_select ON public.notifications;

DROP POLICY IF EXISTS p_admin_audit_logs_insert ON public.admin_audit_logs;
DROP POLICY IF EXISTS p_admin_audit_logs_select ON public.admin_audit_logs;

DROP POLICY IF EXISTS p_message_reports_admin_delete ON public.message_reports;
DROP POLICY IF EXISTS p_message_reports_admin_modify ON public.message_reports;
DROP POLICY IF EXISTS p_message_reports_insert ON public.message_reports;
DROP POLICY IF EXISTS p_message_reports_select ON public.message_reports;

DROP POLICY IF EXISTS p_announcements_admin_all ON public.announcements;
DROP POLICY IF EXISTS p_announcements_select ON public.announcements;

DROP POLICY IF EXISTS p_calls_delete ON public.calls;
DROP POLICY IF EXISTS p_calls_update ON public.calls;
DROP POLICY IF EXISTS p_calls_insert ON public.calls;
DROP POLICY IF EXISTS p_calls_select ON public.calls;

DROP POLICY IF EXISTS p_messages_delete_sender_or_admin ON public.messages;
DROP POLICY IF EXISTS p_messages_update_member_or_sender ON public.messages;
DROP POLICY IF EXISTS p_messages_insert_member ON public.messages;

DROP POLICY IF EXISTS p_participants_delete_scoped ON public.conversation_participants;
DROP POLICY IF EXISTS p_participants_update_scoped ON public.conversation_participants;
DROP POLICY IF EXISTS p_participants_insert_scoped ON public.conversation_participants;

DROP POLICY IF EXISTS p_conversations_delete_owner_or_admin ON public.conversations;
DROP POLICY IF EXISTS p_conversations_update_member_or_admin ON public.conversations;

DROP POLICY IF EXISTS p_user_locations_delete ON public.user_locations;
DROP POLICY IF EXISTS p_user_locations_update ON public.user_locations;
DROP POLICY IF EXISTS p_user_locations_insert ON public.user_locations;
DROP POLICY IF EXISTS p_user_locations_select ON public.user_locations;

DROP POLICY IF EXISTS p_users_delete_superadmin ON public.users;
DROP POLICY IF EXISTS p_users_update_self_or_admin ON public.users;
DROP POLICY IF EXISTS p_users_insert_self ON public.users;
DROP POLICY IF EXISTS p_users_select_authenticated ON public.users;

DROP TRIGGER IF EXISTS trg_protect_user_privileged_columns ON public.users;
DROP FUNCTION IF EXISTS public.protect_user_privileged_columns() CASCADE;
DROP FUNCTION IF EXISTS public.is_conversation_admin(uuid, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.is_super_admin_active(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.is_admin_or_super(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.is_user_banned(uuid) CASCADE;

COMMIT;
