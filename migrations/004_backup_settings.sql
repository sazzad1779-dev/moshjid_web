BEGIN;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS backup_settings jsonb;

COMMIT;
