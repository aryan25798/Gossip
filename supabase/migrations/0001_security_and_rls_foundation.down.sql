-- =============================================================================
-- Migration Rollback: 0001_security_and_rls_foundation.down.sql
-- Purpose: Safely revert objects created in 0001_security_and_rls_foundation.up.sql
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS idx_calls_receiver_created;
DROP INDEX IF EXISTS idx_calls_caller_created;
DROP INDEX IF EXISTS idx_notifications_user_read_created;
DROP INDEX IF EXISTS idx_user_statuses_expires;
DROP INDEX IF EXISTS idx_contacts_target_status;
DROP INDEX IF EXISTS idx_contacts_user_status;
DROP INDEX IF EXISTS idx_conv_participants_user_conv;
DROP INDEX IF EXISTS idx_messages_conv_created;

DROP POLICY IF EXISTS p_messages_delete_sender_or_admin ON public.messages;
DROP POLICY IF EXISTS p_messages_update_member_or_sender ON public.messages;
DROP POLICY IF EXISTS p_messages_insert_member ON public.messages;

DROP POLICY IF EXISTS p_participants_delete_scoped ON public.conversation_participants;
DROP POLICY IF EXISTS p_participants_update_scoped ON public.conversation_participants;
DROP POLICY IF EXISTS p_participants_insert_scoped ON public.conversation_participants;

DROP POLICY IF EXISTS p_conversations_delete_owner_or_admin ON public.conversations;
DROP POLICY IF EXISTS p_conversations_update_member_or_admin ON public.conversations;

DROP POLICY IF EXISTS p_user_locations_update ON public.user_locations;
DROP POLICY IF EXISTS p_user_locations_insert ON public.user_locations;
DROP POLICY IF EXISTS p_user_locations_select ON public.user_locations;

DROP POLICY IF EXISTS p_users_update_self_or_admin ON public.users;
DROP POLICY IF EXISTS p_users_insert_self ON public.users;
DROP POLICY IF EXISTS p_users_select_authenticated ON public.users;

DROP TRIGGER IF EXISTS trg_protect_user_privileged_columns ON public.users;
DROP FUNCTION IF EXISTS public.protect_user_privileged_columns();
DROP FUNCTION IF EXISTS public.is_conversation_admin(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_super_admin_active(uuid);
DROP FUNCTION IF EXISTS public.is_admin_or_super(uuid);
DROP FUNCTION IF EXISTS public.is_user_banned(uuid);

COMMIT;
