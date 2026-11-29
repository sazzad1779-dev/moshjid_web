import assert from 'node:assert/strict'
import test from 'node:test'
import pg from 'pg'
import { syncMonthlyDueForTransaction } from '../api/_monthly-dues.js'
import { getDuesPreviews } from '../api/dues-preview.js'

const connection = process.env.MONTHLY_DUES_TEST_DATABASE_URL

test('Imam Hadiya covers outstanding dues first and respects explicit months', { skip: !connection }, async () => {
  const client = new pg.Client({ connectionString: connection })
  await client.connect()
  try {
    await client.query(`
      BEGIN;
      CREATE TEMP TABLE profiles (
        id uuid PRIMARY KEY, monthly_amount numeric, full_name text,
        role text DEFAULT 'member', status text DEFAULT 'active', is_deleted boolean DEFAULT false,
        collector_id uuid, created_at timestamptz DEFAULT now()
      );
      SET LOCAL search_path TO pg_temp, public;
      CREATE TYPE pg_temp.due_status AS ENUM ('unpaid', 'partial', 'paid', 'waived');
      CREATE TEMP TABLE transaction_categories (id int PRIMARY KEY, name text, type text);
      CREATE TEMP TABLE monthly_dues (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid, period date, amount_due numeric,
        amount_paid numeric, status due_status, due_date date, updated_at timestamptz, UNIQUE (member_id, period)
      );
      CREATE TEMP TABLE monthly_due_payments (
        transaction_id text, monthly_due_id uuid, amount_paid numeric, is_automatic boolean DEFAULT false,
        PRIMARY KEY (transaction_id, monthly_due_id)
      );
      CREATE TEMP TABLE transactions (
        id text PRIMARY KEY, member_id uuid, monthly_due_id uuid, date date, amount numeric, status text,
        is_deleted boolean DEFAULT false, category_id int
      );
      INSERT INTO profiles (id, monthly_amount) VALUES ('00000000-0000-0000-0000-000000000001', 100),
                                                       ('00000000-0000-0000-0000-000000000002', NULL),
                                                       ('00000000-0000-0000-0000-000000000003', 100);
      INSERT INTO transaction_categories VALUES (1, 'Imam Hadiya', 'income'), (2, 'Friday Collection', 'income');
      INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status)
        VALUES ('00000000-0000-0000-0000-000000000001', '2026-09-01', 100, 0, 'waived');
      INSERT INTO transactions (id, member_id, date, amount, status, category_id)
        VALUES ('legacy', '00000000-0000-0000-0000-000000000001', '2026-10-05', 40, 'confirmed', 1),
               ('september', '00000000-0000-0000-0000-000000000003', '2026-09-05', 100, 'confirmed', 1);
    `)
    const add = async (id, amount, periods, category = 1, member = '00000000-0000-0000-0000-000000000001') => {
      await client.query(
        "INSERT INTO transactions (id, member_id, date, amount, status, category_id) VALUES ($1, $2, '2026-11-12', $3, 'confirmed', $4)",
        [id, member, amount, category]
      )
      await syncMonthlyDueForTransaction(client, id, periods)
    }
    const allocations = async id => {
      const { rows } = await client.query(
        `SELECT d.period::text, p.amount_paid::text AS amount, p.is_automatic
           FROM monthly_due_payments p JOIN monthly_dues d ON d.id = p.monthly_due_id
          WHERE p.transaction_id = $1 ORDER BY d.period`, [id]
      )
      return rows.map(row => [row.period, Number(row.amount), row.is_automatic])
    }
    const base = { memberId: '00000000-0000-0000-0000-000000000001', name: '', date: '2026-11-12', periods: [] }
    const previews = await getDuesPreviews(client, [
      { ...base, amount: '20', periods: ['2026-12-01'] },
      { ...base, amount: '185.25' },
      null,
      { ...base, amount: '75' },
    ], { role: 'admin' })
    const previewMonths = preview => preview.months.map(({ period, amount, status }) => [period, Number(amount), status])
    assert.deepEqual(previewMonths(previews[0]), [['2026-12-01', 20, 'partial']])
    assert.deepEqual(previewMonths(previews[1]), [
      ['2026-10-01', 60, 'paid'], ['2026-11-01', 100, 'paid'], ['2026-12-01', 25.25, 'partial'],
    ])
    assert.equal(previews[2], null)
    assert.deepEqual(previewMonths(previews[3]), [['2026-12-01', 54.75, 'paid'], ['2027-01-01', 20.25, 'partial']])
    assert.equal((await client.query('SELECT * FROM monthly_due_payments')).rowCount, 0)
    const collector = '00000000-0000-0000-0000-000000000004'
    await client.query("INSERT INTO profiles (id, role, full_name) VALUES ($1, 'collector', 'Collector')", [collector])
    const [unassigned] = await getDuesPreviews(client, [{ ...base, amount: '60' }], { role: 'collector' })
    assert.match(unassigned.error, /assigned to you/)
    await client.query('UPDATE profiles SET collector_id = $1 WHERE id = $2', [collector, base.memberId])
    const [assigned] = await getDuesPreviews(client, [{ ...base, amount: '60' }], { role: 'collector' })
    assert.deepEqual(previewMonths(assigned), [['2026-10-01', 60, 'paid']])
    await add('advance', 20, ['2026-12-01'])
    assert.deepEqual(await allocations('advance'), [['2026-12-01', 20, false]])
    await add('catch-up', 185.25, [])
    const expected = [['2026-10-01', 60, true], ['2026-11-01', 100, true], ['2026-12-01', 25.25, true]]
    assert.deepEqual(await allocations('catch-up'), expected)
    const october = await client.query("SELECT status::text, amount_paid::text FROM monthly_dues WHERE period = '2026-10-01'")
    assert.deepEqual(october.rows, [{ status: 'paid', amount_paid: '100' }])
    await add('remaining', 75, [])
    assert.deepEqual(await allocations('remaining'), [['2026-12-01', 54.75, true], ['2027-01-01', 20.25, true]])
    await syncMonthlyDueForTransaction(client, 'catch-up')
    assert.deepEqual(await allocations('catch-up'), expected)
    await add('unrelated', 100, [], 2)
    assert.deepEqual(await allocations('unrelated'), [])
    await add('unconfigured', 100, [], 1, '00000000-0000-0000-0000-000000000002')
    assert.deepEqual(await allocations('unconfigured'), [['2026-11-01', 100, true]])
    await add('missed-october', 100, [], 1, '00000000-0000-0000-0000-000000000003')
    assert.deepEqual(await allocations('missed-october'), [['2026-10-01', 100, true]])
  } finally {
    await client.end()
  }
})
