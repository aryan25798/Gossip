-- Additive migration: track per-status viewers in JSONB for WhatsApp-style "Viewed by" lists.
ALTER TABLE public.user_statuses
    ADD COLUMN IF NOT EXISTS viewed_by jsonb NOT NULL DEFAULT '[]'::jsonb;
