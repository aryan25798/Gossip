-- 0003_production_hardening_and_features.down.sql
-- Reverses migration 0003 cleanly without touching pre-existing data.

DROP INDEX IF EXISTS public.idx_notifications_user_dedupe;
DROP INDEX IF EXISTS public.idx_starred_messages_user_conv;
DROP INDEX IF EXISTS public.idx_conv_participants_user_archived;
DROP INDEX IF EXISTS public.idx_conv_participants_conv_user;
DROP INDEX IF EXISTS public.idx_users_searchable_trgm;
DROP INDEX IF EXISTS public.idx_messages_content_trgm;
DROP INDEX IF EXISTS public.idx_messages_sender;
DROP INDEX IF EXISTS public.idx_messages_conv_status;
DROP INDEX IF EXISTS public.idx_messages_conv_client_id;
DROP INDEX IF EXISTS public.idx_messages_conv_created;

DROP TRIGGER IF EXISTS trg_enforce_conversation_metadata_scope ON public.conversations;
DROP FUNCTION IF EXISTS public.enforce_conversation_metadata_scope();

DROP TRIGGER IF EXISTS trg_enforce_message_update_scope ON public.messages;
DROP FUNCTION IF EXISTS public.enforce_message_update_scope();

DROP TRIGGER IF EXISTS trg_enforce_participant_update_scope ON public.conversation_participants;
DROP FUNCTION IF EXISTS public.enforce_participant_update_scope();

DROP TABLE IF EXISTS public.user_preferences;
DROP TABLE IF EXISTS public.starred_messages;

ALTER TABLE public.notifications DROP COLUMN IF EXISTS dedupe_key;
ALTER TABLE public.user_statuses
    DROP COLUMN IF EXISTS privacy,
    DROP COLUMN IF EXISTS reactions,
    DROP COLUMN IF EXISTS font;
ALTER TABLE public.messages
    DROP COLUMN IF EXISTS pinned_by,
    DROP COLUMN IF EXISTS pinned_at,
    DROP COLUMN IF EXISTS is_pinned;
