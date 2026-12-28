-- 0004_call_state_machine.down.sql
-- Safe rollback for call_events table and added call state columns.

DROP TABLE IF EXISTS public.call_events;

DROP INDEX IF EXISTS public.idx_calls_client_call_id;
DROP INDEX IF EXISTS public.idx_calls_caller_status;
DROP INDEX IF EXISTS public.idx_calls_receiver_status;
DROP INDEX IF EXISTS public.idx_calls_caller_created;
DROP INDEX IF EXISTS public.idx_calls_receiver_created;
DROP INDEX IF EXISTS public.idx_calls_status_expires;

ALTER TABLE public.calls
    DROP COLUMN IF EXISTS accepted_at,
    DROP COLUMN IF EXISTS connected_at,
    DROP COLUMN IF EXISTS ended_at,
    DROP COLUMN IF EXISTS end_reason,
    DROP COLUMN IF EXISTS caller_connection_state,
    DROP COLUMN IF EXISTS receiver_connection_state,
    DROP COLUMN IF EXISTS expires_at,
    DROP COLUMN IF EXISTS client_call_id,
    DROP COLUMN IF EXISTS version,
    DROP COLUMN IF EXISTS updated_at;
