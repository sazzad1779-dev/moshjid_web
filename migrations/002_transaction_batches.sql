BEGIN;

CREATE TABLE IF NOT EXISTS public.transaction_batches (
  id uuid PRIMARY KEY,
  payload_hash text NOT NULL
);

ALTER TABLE public.transaction_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transaction_batches FROM anon, authenticated;

COMMIT;
