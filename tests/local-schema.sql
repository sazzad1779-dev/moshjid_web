-- ============================================================
-- Mosque Finance Dashboard — Local Postgres schema
-- Matches the schema expected by the current API handlers
-- (including migrations 001–003) and has no Supabase-only
-- dependencies (auth schema, anon/authenticated roles).
-- Load into an empty local database with:
--   docker exec -i mosque-postgres psql -U postgres -d mosque < local-schema.sql
-- ============================================================

-- ── Enums ──────────────────────────────────────────────────
DO $$ BEGIN CREATE TYPE transaction_type AS ENUM ('income', 'expense', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE payment_method AS ENUM ('cash', 'bkash', 'nagad', 'bank', 'card', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE transaction_status AS ENUM ('pending', 'confirmed', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE user_role AS ENUM ('super_admin', 'admin', 'collector', 'member');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE user_status AS ENUM ('active', 'inactive', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE due_status AS ENUM ('unpaid', 'partial', 'paid', 'waived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN CREATE TYPE approval_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Areas ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS areas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

-- ── Profiles (members, collectors, admins) ─────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_code     text,
  full_name       text NOT NULL,
  phone           text,
  email           text,
  role            user_role       NOT NULL DEFAULT 'member',
  status          user_status     NOT NULL DEFAULT 'active',
  approval_status approval_status NOT NULL DEFAULT 'approved',
  area_id         uuid REFERENCES areas (id),
  collector_id    uuid REFERENCES profiles (id),
  address         text,
  avatar_url      text,
  joined_at       date            NOT NULL DEFAULT CURRENT_DATE,
  monthly_amount  numeric(12,2),
  is_deleted      boolean         NOT NULL DEFAULT false,
  created_at      timestamptz     NOT NULL DEFAULT NOW(),
  updated_at      timestamptz     NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles (role);

-- ── Transaction categories ─────────────────────────────────
CREATE TABLE IF NOT EXISTS transaction_categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text             NOT NULL,
  type       transaction_type NOT NULL,
  is_active  boolean          NOT NULL DEFAULT true,
  created_at timestamptz      NOT NULL DEFAULT NOW(),
  UNIQUE (name, type)
);

-- ── Monthly dues ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS monthly_dues (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     uuid        NOT NULL REFERENCES profiles (id),
  period        date        NOT NULL,
  amount_due    numeric     NOT NULL DEFAULT 0,
  amount_paid   numeric     NOT NULL DEFAULT 0,
  status        due_status  NOT NULL DEFAULT 'unpaid',
  due_date      date        NOT NULL,
  waived_reason text,
  created_at    timestamptz NOT NULL DEFAULT NOW(),
  updated_at    timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (member_id, period)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_dues_member_period
  ON monthly_dues (member_id, period);

-- ── Transactions ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS transactions (
  id                text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  date              date               NOT NULL DEFAULT CURRENT_DATE,
  category_id       uuid REFERENCES transaction_categories (id),
  amount            numeric            NOT NULL CHECK (amount > 0),
  description       text,
  payment_method    payment_method     NOT NULL DEFAULT 'cash',
  status            transaction_status NOT NULL DEFAULT 'confirmed',
  entered_by        uuid REFERENCES profiles (id),
  collector_id      uuid REFERENCES profiles (id),
  receipt_number    text UNIQUE,
  donor_name        text,
  donor_phone       text,
  member_id         uuid REFERENCES profiles (id),
  monthly_due_id    uuid REFERENCES monthly_dues (id),
  gateway_reference text,
  approved_by       uuid REFERENCES profiles (id),
  is_deleted        boolean            NOT NULL DEFAULT false,
  created_at        timestamptz        NOT NULL DEFAULT NOW(),
  updated_at        timestamptz        NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_date      ON transactions (date);
CREATE INDEX IF NOT EXISTS idx_transactions_status    ON transactions (status);
CREATE INDEX IF NOT EXISTS idx_transactions_member    ON transactions (member_id);
CREATE INDEX IF NOT EXISTS idx_transactions_collector ON transactions (collector_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category  ON transactions (category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_receipt   ON transactions (receipt_number);

-- ── Due payment allocations ────────────────────────────────
CREATE TABLE IF NOT EXISTS monthly_due_payments (
  transaction_id text    NOT NULL,
  monthly_due_id uuid    NOT NULL REFERENCES monthly_dues (id) ON DELETE CASCADE,
  amount_paid    numeric NOT NULL CHECK (amount_paid >= 0),
  is_automatic   boolean NOT NULL DEFAULT false,
  PRIMARY KEY (transaction_id, monthly_due_id)
);

CREATE INDEX IF NOT EXISTS idx_monthly_due_payments_due
  ON monthly_due_payments (monthly_due_id);

-- ── Batch idempotency ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS transaction_batches (
  id           uuid PRIMARY KEY,
  payload_hash text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT NOW()
);

-- ── Mobile submission idempotency ──────────────────────────
CREATE TABLE IF NOT EXISTS mobile_submissions (
  actor_id      uuid        NOT NULL REFERENCES profiles (id),
  submission_id uuid        NOT NULL,
  payload_hash  text        NOT NULL,
  result        jsonb,
  created_at    timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (actor_id, submission_id)
);

-- ── Settings ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  id                      boolean PRIMARY KEY DEFAULT true CHECK (id),
  mosque_name             text     NOT NULL DEFAULT 'My Masjid',
  address                 text,
  logo_url                text,
  currency                text     NOT NULL DEFAULT 'BDT',
  default_monthly_due     numeric  NOT NULL DEFAULT 0,
  receipt_prefix          text     NOT NULL DEFAULT 'RCPT',
  fiscal_year_start_month integer  NOT NULL DEFAULT 1,
  payment_methods         text[]   NOT NULL DEFAULT ARRAY['cash','bkash','nagad','bank'],
  contact_phone           text,
  contact_email           text,
  prayer_times            jsonb,
  backup_settings         jsonb,
  updated_at              timestamptz NOT NULL DEFAULT NOW()
);

-- ── Seed data ─────────────────────────────────────────────
INSERT INTO settings (id, mosque_name, receipt_prefix)
VALUES (true, 'মধ্য বেপারীপাড়া মোহাম্মদিয়া জামে মসজিদ', 'RCPT')
ON CONFLICT (id) DO NOTHING;

-- PIN login resolves staff profiles by these names. Keep them present so
-- adding a transaction never tries to call Supabase Auth to create a user.
INSERT INTO profiles (full_name, role, status, approval_status)
SELECT 'Admin', 'admin'::user_role, 'active'::user_status, 'approved'::approval_status
WHERE NOT EXISTS (
  SELECT 1 FROM profiles WHERE full_name = 'Admin' AND role::text = 'admin' AND is_deleted = false
);

INSERT INTO profiles (full_name, role, status, approval_status)
SELECT 'Collector', 'collector'::user_role, 'active'::user_status, 'approved'::approval_status
WHERE NOT EXISTS (
  SELECT 1 FROM profiles WHERE full_name = 'Collector' AND role::text = 'collector' AND is_deleted = false
);

INSERT INTO transaction_categories (name, type) VALUES
  ('Imam Hadiya',       'income'),
  ('Friday Collection', 'income'),
  ('Regular Donation',  'income'),
  ('General Donation',  'income'),
  ('Electricity Bill',  'expense'),
  ('Maintenance',       'expense'),
  ('Imam Salary',       'expense'),
  ('Other Expense',     'expense')
ON CONFLICT (name, type) DO NOTHING;
