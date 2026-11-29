ALTER TABLE public.monthly_due_payments
  ADD COLUMN IF NOT EXISTS is_automatic boolean NOT NULL DEFAULT false;
