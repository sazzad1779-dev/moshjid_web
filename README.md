# Mosque Financial Dashboard

A public financial transparency dashboard for **Madhya Beparipara Mohammadia Jame Masjid**
(মধ্য বেপারীপাড়া মোহাম্মদিয়া জামে মসজিদ). It shows income/expense KPIs, monthly trends,
category breakdowns, and a full transaction history — with a PIN-protected admin area for
collector-wise reporting.

**Stack:** React 18 + Vite · Recharts · Node.js serverless API (Vercel) · PostgreSQL (Supabase)

---

## Features

- Homepage prayer schedule with a live countdown in Dhaka time, published from Admin → Settings
- Public tabs: Home, Dashboard (analytics), Monthly (finance), Transactions (records)
- KPI cards: total income, total expense, net balance, transaction count
- Charts: monthly trend, category radar, income/expense pie charts, day-by-day activity
- Transaction filtering: search, type, category, date range + pagination
- **Admin area** (`Admin` tab): PIN login via JWT-signed HttpOnly cookie
  - **Admin role** — sees all collectors, income/expense per person, quick links, notes
  - **Collector role** — sees only their own collection summary
- **Scheduled database backups** — daily cron dumps the database to gzipped SQL in
  Google Drive, keeping the newest backups (minimum 2); configure retention and the Drive
  folder in Admin → Backups

## Architecture

```
Browser (React/Vite)
   │
   ├─ /api/transactions   → GET  all transactions (public, CDN-cached 60s)
   ├─ /api/auth           → POST login / logout / verify (PIN → JWT cookie)
   ├─ /api/collectors     → GET  per-collector summary (auth required)
   ├─ /api/backup         → GET/POST database backup to Google Drive (cron/admin)
   └─ /api/admin-data     → GET  paginated admin data (admin session required)
          │
          └─ PostgreSQL (Supabase)  ← transactions, profiles, monthly_dues, categories
```

- The frontend is built with Vite and served statically; the `api/*.js` handlers run as
  Vercel serverless functions in production.
- The database schema, including `transactions`, `profiles`, and `monthly_dues`, is in
  [`schema.sql`](schema.sql).
- Locally, `server.js` (Express) serves the same API handlers, and Vite proxies `/api`
  to it during development.

## Prerequisites

- Node.js 20.x
- A Supabase project (free tier) with the `transactions` table created
- A Vercel account (free tier) for deployment

## 1. Database setup (Supabase)

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the contents of [`schema.sql`](schema.sql):

   ```sql
   CREATE TABLE IF NOT EXISTS transactions (
     id          SERIAL PRIMARY KEY,
     date        DATE        NOT NULL,
     type        TEXT        NOT NULL CHECK (type IN ('income', 'expense')),
     category    TEXT        NOT NULL DEFAULT 'Uncategorized',
     amount      NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
     note        TEXT        DEFAULT '',
     entered_by  TEXT        DEFAULT '',
     created_at  TIMESTAMPTZ DEFAULT NOW()
   );

   CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions (date);
   CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions (type);
   ```

   For an existing project, rerun the schema script to apply idempotent migrations,
   including the `profiles.monthly_amount` column, monthly-dues index, and
   `settings.prayer_times` column. After migration, confirm all six times in
   **Admin → Settings** and select **Publish prayer times**.

   For database backups, apply [`migrations/004_backup_settings.sql`](migrations/004_backup_settings.sql)
   to add the `settings.backup_settings` column, then enter the Google Drive folder ID or
   link in **Admin → Backups** (see [Database backups](#database-backups-google-drive)).

   For typed member areas, apply [`migrations/005_member_areas.sql`](migrations/005_member_areas.sql)
   to create the shared area list used by **Admin → Members**.

3. In the Supabase dashboard, open **Connect** and copy the **Transaction pooler**
   connection string (port `6543`) for `DATABASE_URL`.

Insert a few rows to test (dates as `YYYY-MM-DD`):

```sql
INSERT INTO transactions (date, type, category, amount, note, entered_by) VALUES
  ('2026-07-01', 'income',  'Regular Donation', 5000,  'July collection', 'Karim'),
  ('2026-07-05', 'expense', 'Electricity Bill',  850,  'Utility bill',     'Rahim');
```

## 2. Local setup

```bash
npm install
cp .env.example .env
# fill in DATABASE_URL, ADMIN_SECRET, ADMIN_PINS, COLLECTOR_PINS in .env
npm run dev
```

This runs both the **Vite frontend** (http://localhost:3000) and the **Express API**
(http://localhost:3001) with `/api` proxied — matching production behavior.

> `npm run dev` is the equivalent of `vercel dev`: it serves the SPA and the
> `api/*.js` handlers together. No Vercel login is required for local development.

### Environment variables

See [`.env.example`](.env.example) for a template.

| Variable | Required | Used by | Description |
|---|---|---|---|
| `DATABASE_URL` | ✅ | API / server | Supabase pooled Postgres connection string |
| `ADMIN_SECRET` | ✅* | API / server | Secret for signing session JWTs (use a long random string) |
| `ADMIN_PINS` | | API / server | Comma-separated PINs with **admin** access (default `1234`) |
| `COLLECTOR_PINS` | | API / server | Comma-separated PINs with **collector** access (default `5678`) |
| `GOOGLE_DRIVE_FOLDER_ID` | Backups | API / CLI | Fallback Google Drive folder ID or folder link; Admin → Backups overrides |
| `GOOGLE_DRIVE_CLIENT_ID` | Backups | API / CLI | OAuth 2.0 client ID (used with client secret and refresh token) |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Backups | API / CLI | OAuth 2.0 client secret |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Backups | API / CLI | OAuth 2.0 refresh token with Google Drive access |
| `GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL` | Backups | API / CLI | Service account email (alternative to OAuth for Workspace Shared Drives) |
| `GOOGLE_DRIVE_PRIVATE_KEY` | Backups | API / CLI | Service account PEM private key (`\n` escapes supported) |
| `BACKUP_RETENTION_COUNT` | | API / CLI | Fallback backups kept (default `7`, minimum `2`); Admin → Backups overrides |
| `CRON_SECRET` | Backups | API | Bearer token for Vercel Cron calls to `/api/backup`; admin sessions can also run `POST` from Admin → Backups |
| `VITE_INCOME_FORM_URL` | | Frontend | Link shown on the Admin page |
| `VITE_ADMIN_CONTACT_EMAIL` | | Frontend | Contact email shown on the Admin page |

\* A default fallback secret exists, but **set `ADMIN_SECRET` in any deployed environment**.

> **Security:** keep `DATABASE_URL`, `ADMIN_SECRET`, `CRON_SECRET`, and Google Drive
> credentials server-side only. Never prefix them with `VITE_` (that would expose them to
> the browser). Google Drive credentials are read from environment variables and are never
> stored in the database or returned to the admin UI.

## 3. Deploy to Vercel

1. Push this folder to a GitHub repo.
2. Go to vercel.com → **Add New Project** → import the repo. Vercel auto-detects Vite.
3. Under **Settings → Environment Variables**, add:
   - `DATABASE_URL` — your Supabase **Transaction pooler** connection string (port `6543`)
   - `ADMIN_SECRET` — a long random string (e.g. `openssl rand -base64 32`)
   - `ADMIN_PINS` / `COLLECTOR_PINS` — the PINs you want
   - `GOOGLE_DRIVE_*`, plus `CRON_SECRET` — for scheduled backups (see [Database backups](#database-backups-google-drive))
   - Run [`migrations/004_backup_settings.sql`](migrations/004_backup_settings.sql) in Supabase to enable Admin → Backups settings
   - (optional) `VITE_INCOME_FORM_URL`, `VITE_ADMIN_CONTACT_EMAIL`
4. **Deploy.**

The `/api/*` files are picked up automatically as serverless functions; the Vite build
output is served as static files.

### Node.js version

The required version is pinned to `20.x` via `engines` in `package.json`. To change it,
edit that field (see [Vercel docs on Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)).
Note Vercel is **deprecating Node.js 20 on Oct 1, 2026** — plan to move to `22.x` or `24.x`.

## Database backups (Google Drive)

Backups run daily through the Vercel Cron entry in [`vercel.json`](vercel.json) at
`20:00 UTC` (02:00 Asia/Dhaka), calling `/api/backup`. Vercel Cron sends
`Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is set in the project environment.
Each run writes a gzipped SQL dump named `db-backup-<UTC timestamp>.sql.gz`. The dump
includes public-schema types, sequences, tables, rows, constraints, indexes, functions,
triggers, RLS settings, and policies. It uploads to the Google Drive folder configured in
**Admin → Backups** and keeps the newest backups (minimum 2).

### 1. Apply the settings migration

Run [`migrations/004_backup_settings.sql`](migrations/004_backup_settings.sql) in the
Supabase SQL Editor. It adds `settings.backup_settings`, which stores the retention count
and Google Drive folder ID. Google Drive credentials stay in environment variables.

### 2. Configure Google Drive

Choose one authentication method and set the variables in `.env` and Vercel:

- **Option A — OAuth 2.0 refresh token (recommended for personal Gmail / My Drive):**
  create an OAuth client, authorize it with Google Drive access, then set
  `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, and `GOOGLE_DRIVE_REFRESH_TOKEN`.
- **Option B — Service account (Google Workspace Shared Drives):** create a service
  account, share the target Shared Drive folder with its email as Editor, then set
  `GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_DRIVE_PRIVATE_KEY` (use `\n` escapes for
  newlines). Service accounts have no personal Drive storage quota, so use a Shared Drive
  or OAuth for My Drive.

Also set `GOOGLE_DRIVE_FOLDER_ID` or enter the folder ID/link in **Admin → Backups**. The
folder is the only place the backup app reads, writes, and deletes files.

### 3. Choose settings and trigger a backup

1. Set `CRON_SECRET` (`openssl rand -base64 32`) in `.env` and Vercel so Vercel Cron can
   authenticate.
2. After deploying, open **Admin → Backups** to set the retention count (minimum `2`) and
   Google Drive folder ID/link. The same page shows which environment variables are
   missing and can run a backup immediately.
3. You can also trigger a backup manually or wait for the cron:
   - `npm run backup` (uses local `.env` and saved admin settings; also works from an
     external cron/CI)
   - `curl -H "Authorization: Bearer $CRON_SECRET" https://<your-app>/api/backup`

Retention keeps the newest backups in the Google Drive folder and never deletes below two
backup files. The backup endpoint requires `maxDuration` configured in `vercel.json`; for a
large database, run `npm run backup` from a machine with a longer timeout instead. To
restore, download the backup from Google Drive, create a fresh PostgreSQL/Supabase
database, and run the dump:

```bash
gunzip -c db-backup-<UTC timestamp>.sql.gz | psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1
```

## API reference

All handlers return JSON. CORS is open (`*`) since the frontend and API share an origin.

### `GET /api/transactions` — public

```json
{
  "rows": [
    { "id": 1, "date": "2026-07-01", "type": "income", "category": "Regular Donation",
      "amount": 5000, "note": "July collection", "enteredBy": "Karim" }
  ],
  "count": 1,
  "updatedAt": "2026-08-03T12:00:00.000Z"
}
```

Responses are cached at the CDN for 60s (`s-maxage=60, stale-while-revalidate=300`).

### `POST /api/auth` — login / logout / verify

Body: `{ "action": "login", "pin": "1234" }` → `{ "success": true, "role": "admin" }`
(on success an `HttpOnly` JWT cookie `mosque_session` is set, valid 8h).

Body: `{ "action": "logout" }` → clears the cookie.

Body: `{ "action": "verify" }` → `{ "authenticated": true, "role": "admin" }` or 401.

### `GET /api/collectors` — auth required (admin or collector)

Per-person totals computed from `transactions` where `amount > 0`:

```json
{ "collectors": [ { "name": "Karim", "income": 5000, "expense": 0, "count": 1 } ],
  "totalRows": 1, "updatedAt": "..." }
```

### `GET /api/admin-data` — admin session required

Read-only admin data endpoint. Every request requires the `mosque_session` cookie and
supports one `resource`:

- `overview`: latest transactions, summary totals, member count, and category options.
  Supports `q`, `type`, `category`, `from`, `to`, and `page`.
- `transactions`: paginated transaction history, including receipts and dues allocations.
  Supports `page`, `pageSize`, `q`, `type`, a `member` UUID, and a `dueMonth` in `YYYY-MM` format.
- `members`: paginated `profiles` with `role = 'member'`. Supports `page`, `pageSize`,
  `q`, and `status`.
- `dues`: paginated `monthly_dues` joined to `profiles` by `member_id`. Supports
  `year`, `month` (1–12, or 0 for all months), `page`, and `pageSize`.
- `dues-matrix`: member-by-month dues for a selected `year`. Supports a `member` UUID
  for member history, plus `search`, `page`, and `pageSize` for the dues sheet.
  Existing monthly balances keep their recorded rates. Automatic Imam Hadiya payments
  cover outstanding balances through the payment month, oldest first. Staff can choose
  specific months or use `advanceThrough` in `YYYY-MM` format to extend automatic
  allocation. For a member with a monthly amount and no prior dues or payments, the
  transaction month starts the schedule. Specific-month payments keep the member's
  current monthly rate unless an admin explicitly sets `confirmMonthlyAmount: true`;
  that splits the payment evenly across the selected months (with cent rounding), sets
  each selected due to that share, and updates `profiles.monthly_amount`. The same flag
  is accepted by `/api/dues-preview`, which also returns `currentMonthlyAmount`. Apply
  `migrations/003_automatic_dues_allocations.sql` before deploying. Admins can `POST` to
  `resource=dues-refresh` to process existing confirmed Imam Hadya transactions whose
  `monthly_due_id` is null. The refresh creates or finds the due for each transaction's
  month, links the transaction, and recalculates the linked due. Transactions already
  linked or allocated are left alone.

The response shape depends on the selected resource. `GET` requests only read data;
admin transaction `PATCH` and `DELETE` requests update transactions and synchronize
their associated Imam Hadya dues. The dues refresh endpoint only handles unlinked
transactions; it does not delete transactions.

### `GET|POST /api/backup` — `Authorization: Bearer $CRON_SECRET` or admin session

Runs a synchronous database backup to the Google Drive folder saved in **Admin → Backups**.
`GET` is used by Vercel Cron and requires the Bearer token. `POST` accepts the Bearer token
or an admin/super-admin session cookie (used by the Admin → Backups **Run backup now**
button). A successful response includes `ok`, `folderId`, `fileId`, `key`, `filename`,
`createdAt`, `sizeBytes`, `uncompressedBytes`, `tableCount`, `rowCount`, `tables`,
`retentionCount`, and `deletedKeys`. Missing `CRON_SECRET` with no admin session returns
`503`, a wrong token returns `401`, a collector session returns `403`, and other failures
return `500` with `{ "ok": false, "error": "..." }`.

### `GET|PATCH /api/admin-data?resource=backup-settings` — admin session

Reads or updates the Google Drive backup settings stored in `settings.backup_settings`
(`retentionCount`, `googleDriveFolderId`). The response also lists `googleDrive` readiness
(configured/missing environment variable names, auth method, never credentials) and the
cron `schedule`. `PATCH` requires the settings schema from
[`migrations/004_backup_settings.sql`](migrations/004_backup_settings.sql).

## Project structure

```
api/             Vercel serverless functions (also served locally by server.js)
  _db.js         Postgres connection pool
  auth.js        PIN login → JWT cookie
  admin-data.js  Paginated admin data (auth)
  transactions.js  Public transactions list
  collectors.js  Per-collector summary (auth)
  backup.js      Scheduled/manual database backup endpoint (cron or admin)
  _backup.js     Backup orchestration, settings, and retention
  _google-drive.js Google Drive storage client
  _sql-dump.js   PostgreSQL schema/data SQL dump generator
scripts/         Data tools (legacy XLSX import, manual DB backup)
src/             React frontend
  pages/         Home, Dashboard, Monthly, Transactions, Admin
  components/    Charts, tables, filters, pagination, login UI
  hooks/         useTransactions, useAuth, useCollectorData
  utils/         formatting + computations
schema.sql       Database schema (run in Supabase SQL Editor)
server.js        Local Express server that mounts the api/ handlers
vite.config.js   Vite config — /api proxied to :3001 in dev
```

## Troubleshooting

- **`Function Runtimes must have a valid version` on Vercel deploy** — your
  `vercel.json` had a `functions.runtime` field, which is only for community runtimes.
  Remove it; the Node version is set via `engines` in `package.json`.
- **API returns `DATABASE_URL environment variable is not set`** — the env var is
  missing in the deployed environment. Add it in Vercel → Settings → Environment
  Variables and redeploy.
- **API logs show `EMAXCONNSESSION`** — Supabase's session pooler has run out of
  slots. Set Vercel's `DATABASE_URL` to the Transaction pooler URL from Supabase
  and redeploy to apply the environment change.
- **Login says "Invalid PIN"** — check `ADMIN_PINS` / `COLLECTOR_PINS` are set correctly
  (comma-separated, no spaces) in the environment.

## Batch transaction entry

Apply `migrations/002_transaction_batches.sql` to the database before deploying the batch feature. In **Admin → Transactions → Add multiple**, enter up to 50 transactions and save them together. The migration stores batch IDs so retrying a save cannot duplicate its transactions.

## Mobile API

The standalone **Mosque Finance Mobile** Expo project uses `/api/mobile/v1`. The existing web PIN login continues to serve the website. Mobile staff sign in with Supabase Auth and an active staff profile.

1. Compare the deployed schema with the API queries. The mobile API expects the same live tables, categories, profile IDs, soft-delete flags, and due-payment allocations used by the existing handlers.
2. Apply `migrations/001_mobile_submissions.sql` to a staging Supabase database. The table stores retry keys and committed receipts for mobile submissions.
3. Set `DATABASE_URL`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY` in the backend environment. The last value can be the Supabase anon or publishable key. Deploy the backend before building the app against it.
4. Provision Supabase email/password users whose Auth IDs match the appropriate active staff profiles. Set `profiles.collector_id` on the members each collector serves. Enabling email/password in Supabase for staff does not require making public account registration available.

Mobile API requests select an operation with the `resource` query parameter.

| Operation | Method | Access |
|---|---|---|
| `session` | POST | Email and password, or a refresh token |
| `snapshot` | GET | Public fields for guests. Staff bearer tokens add authorized private data. A matching ETag returns 304. |
| `transactions` | POST | Staff bearer token and a durable UUID submission ID |
| `admin&target=members`, `admin&target=transactions`, `admin&target=dues-refresh` | Existing admin methods | Admin bearer token |
| `admin&target=dues-matrix` | GET | Admin bearer token, with year and pagination options |
| `prayer-times` | PATCH | Admin bearer token |

Snapshot reads run in one repeatable-read PostgreSQL transaction. A fresh response replaces the downloaded copy on the phone, including records edited or removed through the web app. Uploads reuse the existing accounting write and monthly dues logic. The retry key, official receipt, and related ledger changes commit together.
