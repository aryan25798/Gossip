-- =============================================================================
-- Migration: 0001_security_and_rls_foundation.up.sql
-- Reconciled against live database fijjtocoiaumfxzdjxbi (PostgreSQL 17.11).
-- Safe & non-destructive to existing user data. Reversible via *.down.sql.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Hardened Security Helper Functions
-- -----------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = auth.uid()
          AND u.role = 'superAdmin'
          AND COALESCE(u.is_banned, false) = false
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_conversation_member(p_conv_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.conversation_participants cp
        WHERE cp.conversation_id = p_conv_id
          AND cp.user_id = auth.uid()
    );
END;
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

-- -----------------------------------------------------------------------------
-- 2. Harden handle_new_user() Trigger & Add Privileged Column Protection
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.users (
        id,
        email,
        display_name,
        searchable_name,
        avatar_url,
        role,
        is_active,
        is_banned,
        last_seen_at
    )
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'displayName', NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        LOWER(COALESCE(NEW.raw_user_meta_data->>'displayName', NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1))),
        NEW.raw_user_meta_data->>'avatar_url',
        'user',
        true,
        false,
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        display_name = COALESCE(public.users.display_name, EXCLUDED.display_name),
        last_seen_at = NOW();

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Trusted backend / direct DB superuser migrations bypass client guards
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

-- -----------------------------------------------------------------------------
-- 3. Harden SECURITY DEFINER RPCs (Authorization & Caller Integrity)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_or_create_direct_chat(p_user_1 uuid, p_user_2 uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_conv_id uuid;
BEGIN
    IF COALESCE(auth.role(), '') = 'service_role' THEN
        -- trusted backend
    ELSIF auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin') THEN
        -- trusted direct SQL / migration session
    ELSIF auth.uid() IS NULL OR auth.uid() <> p_user_1 OR public.is_user_banned(auth.uid()) THEN
        RAISE EXCEPTION 'Forbidden: caller cannot create conversation for another user or is banned';
    END IF;

    IF p_user_1 = p_user_2 THEN
        SELECT cp.conversation_id INTO v_conv_id
        FROM public.conversation_participants cp
        JOIN public.conversations c ON c.id = cp.conversation_id
        WHERE cp.user_id = p_user_1 AND c.type = 'direct'
        GROUP BY cp.conversation_id
        HAVING COUNT(cp.user_id) = 1
        LIMIT 1;
    ELSE
        SELECT cp1.conversation_id INTO v_conv_id
        FROM public.conversation_participants cp1
        JOIN public.conversation_participants cp2 ON cp1.conversation_id = cp2.conversation_id
        JOIN public.conversations c ON c.id = cp1.conversation_id
        WHERE cp1.user_id = p_user_1
          AND cp2.user_id = p_user_2
          AND c.type = 'direct'
        LIMIT 1;
    END IF;

    IF v_conv_id IS NOT NULL THEN
        RETURN v_conv_id;
    END IF;

    INSERT INTO public.conversations (type, created_by)
    VALUES ('direct', p_user_1)
    RETURNING id INTO v_conv_id;

    IF p_user_1 = p_user_2 THEN
        INSERT INTO public.conversation_participants (conversation_id, user_id, role)
        VALUES (v_conv_id, p_user_1, 'owner');
    ELSE
        INSERT INTO public.conversation_participants (conversation_id, user_id, role)
        VALUES
            (v_conv_id, p_user_1, 'member'),
            (v_conv_id, p_user_2, 'member');
    END IF;

    RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_direct_chat(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.erase_user_account(
    target_user_id uuid,
    executing_admin_id uuid DEFAULT NULL::uuid,
    admin_email text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_deleted_messages INT := 0;
    v_deleted_contacts INT := 0;
    v_deleted_calls INT := 0;
    v_user_email TEXT;
    v_user_name TEXT;
    v_actor_id UUID;
    v_actor_email TEXT;
BEGIN
    IF COALESCE(auth.role(), '') = 'service_role' THEN
        -- trusted backend
    ELSIF auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin') THEN
        -- trusted direct SQL / migration session
    ELSE
        IF auth.uid() IS NULL OR NOT public.is_super_admin_active(auth.uid()) THEN
            RAISE EXCEPTION 'Forbidden: SuperAdmin privileges required for account erasure';
        END IF;
        IF target_user_id = auth.uid() THEN
            RAISE EXCEPTION 'Forbidden: Administrators cannot erase their own account';
        END IF;
    END IF;

    v_actor_id := COALESCE(auth.uid(), executing_admin_id);
    SELECT COALESCE(email, admin_email) INTO v_actor_email FROM public.users WHERE id = v_actor_id;
    v_actor_email := COALESCE(v_actor_email, admin_email, 'system');

    SELECT email, display_name INTO v_user_email, v_user_name
    FROM public.users WHERE id = target_user_id;

    IF v_user_email IS NULL THEN
        SELECT email INTO v_user_email FROM auth.users WHERE id = target_user_id;
    END IF;

    DELETE FROM public.calls WHERE caller_id = target_user_id OR receiver_id = target_user_id;
    GET DIAGNOSTICS v_deleted_calls = ROW_COUNT;

    DELETE FROM public.user_locations WHERE user_id = target_user_id;

    DELETE FROM public.contacts WHERE user_id = target_user_id OR contact_user_id = target_user_id;
    GET DIAGNOSTICS v_deleted_contacts = ROW_COUNT;

    DELETE FROM public.notifications WHERE user_id = target_user_id;
    DELETE FROM public.push_subscriptions WHERE user_id = target_user_id;
    DELETE FROM public.user_statuses WHERE user_id = target_user_id;

    DELETE FROM public.message_reports WHERE reporter_id = target_user_id OR reported_user_id = target_user_id;

    DELETE FROM public.conversation_participants WHERE user_id = target_user_id;

    DELETE FROM public.conversations c
    WHERE NOT EXISTS (
        SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = c.id
    );

    DELETE FROM public.messages WHERE sender_id = target_user_id;
    GET DIAGNOSTICS v_deleted_messages = ROW_COUNT;

    DELETE FROM public.users WHERE id = target_user_id;
    DELETE FROM auth.users WHERE id = target_user_id;

    INSERT INTO public.admin_audit_logs (
        admin_id, admin_email, action, target_type, target_id, details
    ) VALUES (
        v_actor_id,
        v_actor_email,
        'COMPLETE_ACCOUNT_ERASURE',
        'USER',
        target_user_id::text,
        jsonb_build_object(
            'target_email', v_user_email,
            'target_name', v_user_name,
            'deleted_messages', v_deleted_messages,
            'deleted_contacts', v_deleted_contacts,
            'deleted_calls', v_deleted_calls
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'target_user_id', target_user_id,
        'deleted_messages', v_deleted_messages,
        'deleted_contacts', v_deleted_contacts,
        'deleted_calls', v_deleted_calls,
        'erased_at', NOW()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.erase_user_account(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.erase_user_account(uuid, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bulk_erase_user_accounts(
    target_user_ids uuid[],
    executing_admin_id uuid DEFAULT NULL::uuid,
    admin_email text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, storage
AS $$
DECLARE
    v_uid UUID;
    v_success_count INT := 0;
    v_fail_count INT := 0;
    v_results JSONB := '[]'::jsonb;
    v_single_res JSONB;
    v_actor_id UUID;
    v_actor_email TEXT;
BEGIN
    IF COALESCE(auth.role(), '') = 'service_role' THEN
        -- trusted backend
    ELSIF auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin') THEN
        -- trusted direct SQL / migration session
    ELSE
        IF auth.uid() IS NULL OR NOT public.is_super_admin_active(auth.uid()) THEN
            RAISE EXCEPTION 'Forbidden: SuperAdmin privileges required for bulk erasure';
        END IF;
    END IF;

    v_actor_id := COALESCE(auth.uid(), executing_admin_id);
    SELECT COALESCE(email, admin_email) INTO v_actor_email FROM public.users WHERE id = v_actor_id;
    v_actor_email := COALESCE(v_actor_email, admin_email, 'system');

    FOREACH v_uid IN ARRAY target_user_ids
    LOOP
        BEGIN
            IF v_uid = auth.uid() THEN
                RAISE EXCEPTION 'Self-destruction blocked';
            END IF;
            v_single_res := public.erase_user_account(v_uid, v_actor_id, v_actor_email);
            v_success_count := v_success_count + 1;
            v_results := v_results || v_single_res;
        EXCEPTION WHEN OTHERS THEN
            v_fail_count := v_fail_count + 1;
            v_results := v_results || jsonb_build_object(
                'target_user_id', v_uid,
                'success', false,
                'error', SQLERRM
            );
        END;
    END LOOP;

    INSERT INTO public.admin_audit_logs (
        admin_id, admin_email, action, target_type, target_id, details
    ) VALUES (
        v_actor_id,
        v_actor_email,
        'BULK_ACCOUNT_ERASURE',
        'USER_BATCH',
        array_to_string(target_user_ids, ','),
        jsonb_build_object(
            'total', array_length(target_user_ids, 1),
            'success_count', v_success_count,
            'fail_count', v_fail_count
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'total_requested', array_length(target_user_ids, 1),
        'success_count', v_success_count,
        'fail_count', v_fail_count,
        'details', v_results
    );
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_erase_user_accounts(uuid[], uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_erase_user_accounts(uuid[], uuid, text) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Reconcile Live CHECK Constraints on public.messages
-- -----------------------------------------------------------------------------
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_message_type_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_message_type_check
    CHECK (message_type::text = ANY (ARRAY['text', 'image', 'video', 'audio', 'document', 'file', 'system']::text[]));

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_status_check;
ALTER TABLE public.messages ADD CONSTRAINT messages_status_check
    CHECK (status::text = ANY (ARRAY['pending', 'sent', 'delivered', 'read', 'deleted', 'flagged']::text[]));

-- -----------------------------------------------------------------------------
-- 5. Drop ALL Wide-Open Legacy Policies Across Public Tables
-- -----------------------------------------------------------------------------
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
              OR policyname LIKE 'Allow all on %'
              OR policyname IN (
                  'p_authenticated_select_users',
                  'p_authenticated_insert_users',
                  'p_authenticated_update_users',
                  'p_authenticated_delete_users',
                  'p_authenticated_select_user_locations',
                  'p_authenticated_insert_user_locations',
                  'p_authenticated_update_user_locations',
                  'p_authenticated_delete_user_locations',
                  'p_authenticated_select_announcements',
                  'p_authenticated_insert_announcements',
                  'p_authenticated_update_announcements',
                  'p_authenticated_delete_announcements',
                  'p_authenticated_select_calls',
                  'p_authenticated_insert_calls',
                  'p_authenticated_update_calls',
                  'p_authenticated_delete_calls',
                  'p_authenticated_select_push_subscriptions',
                  'p_authenticated_insert_push_subscriptions',
                  'p_authenticated_update_push_subscriptions',
                  'p_authenticated_delete_push_subscriptions',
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

-- -----------------------------------------------------------------------------
-- 6. Apply Scoped, Ban-Aware RLS Policies to All 13 Public Tables
-- -----------------------------------------------------------------------------

-- users (allow own row read even if banned so client detects is_banned & logs out)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_users_select_authenticated ON public.users;
CREATE POLICY p_users_select_authenticated ON public.users
    FOR SELECT TO authenticated
    USING (id = auth.uid() OR NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_users_insert_self ON public.users;
CREATE POLICY p_users_insert_self ON public.users
    FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS p_users_update_self_or_admin ON public.users;
CREATE POLICY p_users_update_self_or_admin ON public.users
    FOR UPDATE TO authenticated
    USING ((id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()))
    WITH CHECK ((id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_users_delete_superadmin ON public.users;
CREATE POLICY p_users_delete_superadmin ON public.users
    FOR DELETE TO authenticated
    USING (public.is_super_admin_active(auth.uid()));

-- user_locations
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

DROP POLICY IF EXISTS p_user_locations_delete ON public.user_locations;
CREATE POLICY p_user_locations_delete ON public.user_locations
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

-- conversations
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_authenticated_select_conversations_isolated ON public.conversations;
CREATE POLICY p_authenticated_select_conversations_isolated ON public.conversations
    FOR SELECT TO authenticated
    USING (
        (NOT public.is_user_banned(auth.uid()) AND (created_by = auth.uid() OR public.is_conversation_member(id)))
        OR public.is_admin_or_super(auth.uid())
    );

DROP POLICY IF EXISTS p_authenticated_insert_conversations ON public.conversations;
CREATE POLICY p_authenticated_insert_conversations ON public.conversations
    FOR INSERT TO authenticated
    WITH CHECK ((created_by = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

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

-- conversation_participants
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_authenticated_select_participants_isolated ON public.conversation_participants;
CREATE POLICY p_authenticated_select_participants_isolated ON public.conversation_participants
    FOR SELECT TO authenticated
    USING (
        (NOT public.is_user_banned(auth.uid()) AND (
            user_id = auth.uid()
            OR public.is_conversation_member(conversation_id)
            OR EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.created_by = auth.uid())
        ))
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
        AND (user_id = auth.uid() OR public.is_conversation_member(conversation_id) OR public.is_admin_or_super(auth.uid()))
    )
    WITH CHECK (
        NOT public.is_user_banned(auth.uid())
        AND (user_id = auth.uid() OR public.is_conversation_member(conversation_id) OR public.is_admin_or_super(auth.uid()))
    );

DROP POLICY IF EXISTS p_participants_delete_scoped ON public.conversation_participants;
CREATE POLICY p_participants_delete_scoped ON public.conversation_participants
    FOR DELETE TO authenticated
    USING (
        user_id = auth.uid()
        OR public.is_conversation_admin(conversation_id, auth.uid())
        OR public.is_admin_or_super(auth.uid())
    );

-- messages
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_authenticated_select_messages_isolated ON public.messages;
CREATE POLICY p_authenticated_select_messages_isolated ON public.messages
    FOR SELECT TO authenticated
    USING (
        (NOT public.is_user_banned(auth.uid()) AND public.is_conversation_member(conversation_id))
        OR public.is_admin_or_super(auth.uid())
    );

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

-- contacts (preserve existing scoped policies & add ban check)
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_contacts_select ON public.contacts;
CREATE POLICY p_contacts_select ON public.contacts
    FOR SELECT TO authenticated
    USING ((user_id = auth.uid() OR contact_user_id = auth.uid() OR public.is_admin_or_super(auth.uid())) AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_contacts_insert ON public.contacts;
CREATE POLICY p_contacts_insert ON public.contacts
    FOR INSERT TO authenticated
    WITH CHECK ((user_id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_contacts_update ON public.contacts;
CREATE POLICY p_contacts_update ON public.contacts
    FOR UPDATE TO authenticated
    USING ((user_id = auth.uid() OR contact_user_id = auth.uid()) AND NOT public.is_user_banned(auth.uid()) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_contacts_delete ON public.contacts;
CREATE POLICY p_contacts_delete ON public.contacts
    FOR DELETE TO authenticated
    USING ((user_id = auth.uid() OR contact_user_id = auth.uid()) AND NOT public.is_user_banned(auth.uid()) OR public.is_admin_or_super(auth.uid()));

-- calls
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_calls_select ON public.calls;
CREATE POLICY p_calls_select ON public.calls
    FOR SELECT TO authenticated
    USING ((caller_id = auth.uid() OR receiver_id = auth.uid() OR public.is_admin_or_super(auth.uid())) AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_calls_insert ON public.calls;
CREATE POLICY p_calls_insert ON public.calls
    FOR INSERT TO authenticated
    WITH CHECK (caller_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_calls_update ON public.calls;
CREATE POLICY p_calls_update ON public.calls
    FOR UPDATE TO authenticated
    USING ((caller_id = auth.uid() OR receiver_id = auth.uid() OR public.is_admin_or_super(auth.uid())) AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK ((caller_id = auth.uid() OR receiver_id = auth.uid() OR public.is_admin_or_super(auth.uid())) AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_calls_delete ON public.calls;
CREATE POLICY p_calls_delete ON public.calls
    FOR DELETE TO authenticated
    USING (public.is_admin_or_super(auth.uid()));

-- announcements
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_announcements_select ON public.announcements;
CREATE POLICY p_announcements_select ON public.announcements
    FOR SELECT TO authenticated
    USING ((is_active = true AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_announcements_admin_all ON public.announcements;
CREATE POLICY p_announcements_admin_all ON public.announcements
    FOR ALL TO authenticated
    USING (public.is_admin_or_super(auth.uid()))
    WITH CHECK (public.is_admin_or_super(auth.uid()));

-- message_reports
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_message_reports_select ON public.message_reports;
CREATE POLICY p_message_reports_select ON public.message_reports
    FOR SELECT TO authenticated
    USING (reporter_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_message_reports_insert ON public.message_reports;
CREATE POLICY p_message_reports_insert ON public.message_reports
    FOR INSERT TO authenticated
    WITH CHECK (reporter_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_message_reports_admin_modify ON public.message_reports;
CREATE POLICY p_message_reports_admin_modify ON public.message_reports
    FOR UPDATE TO authenticated
    USING (public.is_admin_or_super(auth.uid()))
    WITH CHECK (public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_message_reports_admin_delete ON public.message_reports;
CREATE POLICY p_message_reports_admin_delete ON public.message_reports
    FOR DELETE TO authenticated
    USING (public.is_admin_or_super(auth.uid()));

-- admin_audit_logs (append-only for admins; readable only by admins)
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_admin_audit_logs_select ON public.admin_audit_logs;
CREATE POLICY p_admin_audit_logs_select ON public.admin_audit_logs
    FOR SELECT TO authenticated
    USING (public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_admin_audit_logs_insert ON public.admin_audit_logs;
CREATE POLICY p_admin_audit_logs_insert ON public.admin_audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (public.is_admin_or_super(auth.uid()) AND (admin_id IS NULL OR admin_id = auth.uid()));

-- notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_notifications_select ON public.notifications;
CREATE POLICY p_notifications_select ON public.notifications
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_notifications_insert ON public.notifications;
CREATE POLICY p_notifications_insert ON public.notifications
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_notifications_update ON public.notifications;
CREATE POLICY p_notifications_update ON public.notifications
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

DROP POLICY IF EXISTS p_notifications_delete ON public.notifications;
CREATE POLICY p_notifications_delete ON public.notifications
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR public.is_admin_or_super(auth.uid()));

-- push_subscriptions
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_push_subscriptions_owner ON public.push_subscriptions;
CREATE POLICY p_push_subscriptions_owner ON public.push_subscriptions
    FOR ALL TO authenticated
    USING (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()))
    WITH CHECK (user_id = auth.uid() AND NOT public.is_user_banned(auth.uid()));

-- user_statuses (update admin check to support admin & superAdmin + ban gate)
ALTER TABLE public.user_statuses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_authenticated_select_user_statuses ON public.user_statuses;
CREATE POLICY p_authenticated_select_user_statuses ON public.user_statuses
    FOR SELECT TO authenticated
    USING (
        NOT public.is_user_banned(auth.uid())
        AND (
            user_id = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.contacts c
                WHERE ((c.user_id = auth.uid() AND c.contact_user_id = user_statuses.user_id)
                    OR (c.contact_user_id = auth.uid() AND c.user_id = user_statuses.user_id))
                  AND c.status = 'accepted'
            )
            OR public.is_admin_or_super(auth.uid())
        )
        AND expires_at > now()
    );

DROP POLICY IF EXISTS p_authenticated_insert_user_statuses ON public.user_statuses;
CREATE POLICY p_authenticated_insert_user_statuses ON public.user_statuses
    FOR INSERT TO authenticated
    WITH CHECK ((user_id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_authenticated_update_user_statuses ON public.user_statuses;
CREATE POLICY p_authenticated_update_user_statuses ON public.user_statuses
    FOR UPDATE TO authenticated
    USING ((user_id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()))
    WITH CHECK ((user_id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

DROP POLICY IF EXISTS p_authenticated_delete_user_statuses ON public.user_statuses;
CREATE POLICY p_authenticated_delete_user_statuses ON public.user_statuses
    FOR DELETE TO authenticated
    USING ((user_id = auth.uid() AND NOT public.is_user_banned(auth.uid())) OR public.is_admin_or_super(auth.uid()));

-- -----------------------------------------------------------------------------
-- 7. Storage Bucket & Storage Object Hardening
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime', 'video/x-msvideo',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/m4a', 'audio/x-m4a',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream'
]
WHERE id = 'novachat-media';

DROP POLICY IF EXISTS "Allow Upload novachat-media" ON storage.objects;
CREATE POLICY "Authenticated Upload novachat-media" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'novachat-media' AND NOT public.is_user_banned(auth.uid()));

-- -----------------------------------------------------------------------------
-- 8. Missing Performance Indexes (No Duplicate Existing Indexes)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_contacts_user_status ON public.contacts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_contacts_target_status ON public.contacts(contact_user_id, status);
CREATE INDEX IF NOT EXISTS idx_user_statuses_expires ON public.user_statuses(expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created ON public.notifications(user_id, is_read, created_at DESC);

COMMIT;
