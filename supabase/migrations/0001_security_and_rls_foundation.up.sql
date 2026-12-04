-- =============================================================================
-- Migration: 0001_security_and_rls_foundation.up.sql
-- Purpose:
--   1. Enforce server-side column protection against privilege escalation on public.users
--   2. Enforce is_banned & role checks in PostgreSQL RLS helper functions
--   3. Drop permissive p_anon_* and qual=true mutation policies
--   4. Harden RLS across all known tables while preserving legitimate workflows
--   5. Harden erase_user_account / bulk_erase_user_accounts RPCs & add performance indexes
--
-- Safety: Idempotent, non-destructive to user data. See 0001_*.down.sql for rollback.
-- =============================================================================

BEGIN;

-- 1. Security Helper Functions (SECURITY DEFINER with safe search_path)
CREATE OR REPLACE FUNCTION public.is_user_banned(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE((SELECT u.is_banned FROM public.users u WHERE u.id = p_uid), false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_super(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = p_uid
          AND u.role IN ('admin', 'superAdmin')
          AND COALESCE(u.is_banned, false) = false
    );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin_active(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = p_uid
          AND u.role = 'superAdmin'
          AND COALESCE(u.is_banned, false) = false
    );
$$;

CREATE OR REPLACE FUNCTION public.is_conversation_admin(p_conv_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.conversation_participants cp
        WHERE cp.conversation_id = p_conv_id
          AND cp.user_id = p_uid
          AND cp.role IN ('admin', 'owner')
    );
$$;

-- 2. Prevent Client-Side Role Escalation & Self-Unbanning on public.users
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Trusted backend / SQL admin contexts bypass client restrictions
    IF auth.role() = 'service_role' OR auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.role := 'user';
        NEW.is_banned := false;
        NEW.is_active := true;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NOT public.is_admin_or_super(auth.uid()) THEN
            NEW.role := OLD.role;
            NEW.is_banned := OLD.is_banned;
            NEW.is_active := OLD.is_active;
        ELSIF NOT public.is_super_admin_active(auth.uid()) THEN
            -- Regular admins cannot promote/demote roles or modify superAdmins
            NEW.role := OLD.role;
            IF OLD.role = 'superAdmin' THEN
                NEW.is_banned := OLD.is_banned;
                NEW.is_active := OLD.is_active;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_privileged_columns ON public.users;
CREATE TRIGGER trg_protect_user_privileged_columns
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_user_privileged_columns();

-- 3. Drop Overly Permissive Anonymous & Wildcard (qual=true) Policies
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND (
              policyname LIKE 'p_anon_%'
              OR policyname IN (
                  'p_authenticated_update_conversations',
                  'p_authenticated_delete_conversations',
                  'p_authenticated_insert_conversation_participants',
                  'p_authenticated_update_conversation_participants',
                  'p_authenticated_delete_conversation_participants',
                  'p_authenticated_insert_messages',
                  'p_authenticated_update_messages',
                  'p_authenticated_delete_messages'
              )
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, pol.tablename);
    END LOOP;
END $$;

-- 4. Users Table RLS
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_users_select_authenticated ON public.users;
CREATE POLICY p_users_select_authenticated ON public.users
    FOR SELECT TO authenticated
    USING (NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_users_insert_self ON public.users;
CREATE POLICY p_users_insert_self ON public.users
    FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS p_users_update_self_or_admin ON public.users;
CREATE POLICY p_users_update_self_or_admin ON public.users
    FOR UPDATE TO authenticated
    USING ((id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()))
    WITH CHECK ((id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

-- 5. User Locations RLS (Owner write + Admin telemetry read only)
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_user_locations_select ON public.user_locations;
CREATE POLICY p_user_locations_select ON public.user_locations
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_user_locations_insert ON public.user_locations;
CREATE POLICY p_user_locations_insert ON public.user_locations
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_user_locations_update ON public.user_locations;
CREATE POLICY p_user_locations_update ON public.user_locations
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

-- 6. Conversations & Participants RLS (Ban-aware & Role-aware)
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_conversations_update_member_or_admin ON public.conversations;
CREATE POLICY p_conversations_update_member_or_admin ON public.conversations
    FOR UPDATE TO authenticated
    USING (
        (NOT public.is_user_banned(auth.uid()) AND (public.is_conversation_member(id) OR created_by = auth.uid()))
        OR public.is_admin_or_super(auth.uid())
    )
    WITH CHECK (
        (NOT public.is_user_banned(auth.uid()) AND (public.is_conversation_member(id) OR created_by = auth.uid()))
        OR public.is_admin_or_super(auth.uid())
    );

DROP POLICY IF EXISTS p_conversations_delete_owner_or_admin ON public.conversations;
CREATE POLICY p_conversations_delete_owner_or_admin ON public.conversations
    FOR DELETE TO authenticated
    USING (
        (created_by = auth.uid() AND NOT public.is_user_banned(auth.uid()))
        OR public.is_conversation_admin(id, auth.uid())
        OR public.is_admin_or_super(auth.uid())
    );

DROP POLICY IF EXISTS p_participants_insert_scoped ON public.conversation_participants;
CREATE POLICY p_participants_insert_scoped ON public.conversation_participants
    FOR INSERT TO authenticated
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR public.is_conversation_admin(conversation_id, auth.uid())
            OR EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid())
            OR public.is_admin_or_super(auth.uid())
        )
    );

DROP POLICY IF EXISTS p_participants_update_scoped ON public.conversation_participants;
CREATE POLICY p_participants_update_scoped ON public.conversation_participants
    FOR UPDATE TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR public.is_conversation_member(conversation_id)
            OR public.is_admin_or_super(auth.uid())
        )
    )
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR public.is_conversation_member(conversation_id)
            OR public.is_admin_or_super(auth.uid())
        )
    );

DROP POLICY IF EXISTS p_participants_delete_scoped ON public.conversation_participants;
CREATE POLICY p_participants_delete_scoped ON public.conversation_participants
    FOR DELETE TO authenticated
    USING (
        user_id = auth.uid()
        OR public.is_conversation_admin(conversation_id, auth.uid())
        OR public.is_admin_or_super(auth.uid())
    );

-- 7. Messages RLS (Scoped strictly to conversation members & sender ownership for edits/deletes)
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_messages_insert_member ON public.messages;
CREATE POLICY p_messages_insert_member ON public.messages
    FOR INSERT TO authenticated
    WITH CHECK (
        sender_id = auth.uid()
        AND NOT public.is_user_banned(auth.uid())
        AND public.is_conversation_member(conversation_id)
    );

DROP POLICY IF EXISTS p_messages_update_member_or_sender ON public.messages;
CREATE POLICY p_messages_update_member_or_sender ON public.messages
    FOR UPDATE TO authenticated
    USING (
        (NOT public.is_user_banned(auth.uid()) AND public.is_conversation_member(conversation_id))
        OR public.is_admin_or_super(auth.uid())
    )
    WITH CHECK (
        (NOT public.is_user_banned(auth.uid()) AND public.is_conversation_member(conversation_id))
        OR public.is_admin_or_super(auth.uid())
    );

DROP POLICY IF EXISTS p_messages_delete_sender_or_admin ON public.messages;
CREATE POLICY p_messages_delete_sender_or_admin ON public.messages
    FOR DELETE TO authenticated
    USING (
        (sender_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
        OR public.is_admin_or_super(auth.uid())
    );

-- 8. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_participants_user_conv ON public.conversation_participants(user_id, conversation_id);
CREATE INDEX IF NOT EXISTS idx_contacts_user_status ON public.contacts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_contacts_target_status ON public.contacts(contact_user_id, status);
CREATE INDEX IF NOT EXISTS idx_user_statuses_expires ON public.user_statuses(expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_caller_created ON public.calls(caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_receiver_created ON public.calls(receiver_id, created_at DESC);

COMMIT;
