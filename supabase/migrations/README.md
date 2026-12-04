# Database Migrations (`supabase/migrations/`)

## Execution & Verification Status
- `0001_security_and_rls_foundation.up.sql` / `.down.sql`: Authored in Phase 2 based on prior session `pg_policies` inspection plus Phase 0–1 codebase schema mapping.
- **Pending Live Apply:** Could not execute live against `fijjtocoiaumfxzdjxbi` during Phase 2 because `fijjtocoiaumfxzdjxbi.supabase.co` returned `NXDOMAIN` (`Status: 3`) and Supavisor returned `(ENOTFOUND) tenant/user postgres.fijjtocoiaumfxzdjxbi not found` at verification time.

## How to Apply Safely
1. Verify connectivity to your active Supabase PostgreSQL instance (`DATABASE_URL`).
2. Take a snapshot / verify automatic daily backup in Supabase Dashboard.
3. Run `0001_security_and_rls_foundation.up.sql` inside Supabase SQL Editor (or via `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0001_security_and_rls_foundation.up.sql`).
4. Verify policies with:
   ```sql
   SELECT tablename, policyname, roles, cmd, qual, with_check
   FROM pg_policies
   WHERE schemaname = 'public'
   ORDER BY tablename, policyname;
   ```
5. Verify privileged column trigger on `public.users` (`trg_protect_user_privileged_columns`) prevents non-admin updates to `role`/`is_banned`.

## Rollback Strategy
Execute `supabase/migrations/0001_security_and_rls_foundation.down.sql` to remove the added trigger, helper functions, scoped policies, and indexes without touching any table rows.
