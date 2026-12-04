# Database Migrations (`supabase/migrations/`)

## Execution & Verification Status
- `0001_security_and_rls_foundation.up.sql` / `.down.sql`: Reconciled against live database `fijjtocoiaumfxzdjxbi` (PostgreSQL 17.11), validated via dry-run security/regression + rollback tests, and **applied cleanly** in Phase 2.

## Applied Changes (`0001_security_and_rls_foundation`)
1. Added `SECURITY DEFINER` role/ban/membership helpers (`is_user_banned`, `is_admin_or_super`, `is_super_admin_active`, `is_conversation_admin`) and hardened `is_super_admin` / `is_conversation_member` with explicit `search_path`.
2. Added `trg_protect_user_privileged_columns` on `public.users` blocking client `role`/`is_banned`/`is_active` tampering and removed email-based `superAdmin` escalation from `handle_new_user()`.
3. Hardened `get_or_create_direct_chat`, `erase_user_account`, and `bulk_erase_user_accounts` (`REVOKE ALL FROM PUBLIC, anon` + `auth.uid()`/`is_super_admin_active()` enforcement).
4. Reconciled `messages_message_type_check` (added `'file'`) and `messages_status_check` (added `'flagged'`).
5. Replaced all permissive `p_anon_*`, `Allow all on *`, and `qual = true` policies across all 13 `public` tables with ban-aware, scoped RLS policies.
6. Restricted `storage.buckets` (`novachat-media`) `allowed_mime_types` (excluding `image/svg+xml` / `text/html`) and required authenticated non-banned uploads on `storage.objects`.
7. Added indexes: `idx_contacts_user_status`, `idx_contacts_target_status`, `idx_user_statuses_expires`, `idx_notifications_user_read_created`.

## Rollback Strategy
Execute `supabase/migrations/0001_security_and_rls_foundation.down.sql` to remove the added trigger, helper functions, scoped policies, and indexes without deleting any user rows.
