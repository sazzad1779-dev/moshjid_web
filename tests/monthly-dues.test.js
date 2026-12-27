import assert from 'node:assert/strict'
import test from 'node:test'
import pg from 'pg'
import { SignJWT } from 'jose'
import { getPool } from '../api/_db.js'
import { syncMonthlyDueForTransaction } from '../api/_monthly-dues.js'

const connection = process.env.MONTHLY_DUES_TEST_DATABASE_URL

test('Imam Hadiya covers outstanding dues first and respects explicit months', { skip: !connection }, async t => {
  process.env.ADMIN_SECRET = 'monthly-dues-test-secret-only-for-tests'
  process.env.DATABASE_URL = connection
  const { getDuesPreviews } = await import('../api/dues-preview.js')
  const { default: adminData } = await import('../api/admin-data.js')
  const client = new pg.Client({ connectionString: connection })
  await client.connect()
  try {
    await client.query(`
      BEGIN;
      CREATE TEMP TABLE profiles (
        id uuid PRIMARY KEY, monthly_amount numeric, full_name text,
        role text DEFAULT 'member', status text DEFAULT 'active', is_deleted boolean DEFAULT false,
        collector_id uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
        approval_status text DEFAULT 'approved', member_code text, phone text, email text
      );
      SET LOCAL search_path TO pg_temp, public;
      CREATE TYPE pg_temp.due_status AS ENUM ('unpaid', 'partial', 'paid', 'waived');
      CREATE TEMP TABLE transaction_categories (id int PRIMARY KEY, name text, type text);
      CREATE TEMP TABLE monthly_dues (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid, period date, amount_due numeric,
        amount_paid numeric, status due_status, due_date date, updated_at timestamptz, waived_reason text,
        UNIQUE (member_id, period)
      );
      CREATE TEMP TABLE monthly_due_payments (
        transaction_id text, monthly_due_id uuid, amount_paid numeric, is_automatic boolean DEFAULT false,
        PRIMARY KEY (transaction_id, monthly_due_id)
      );
      CREATE TEMP TABLE transactions (
        id text PRIMARY KEY, member_id uuid, monthly_due_id uuid, date date, amount numeric, status text,
        is_deleted boolean DEFAULT false, category_id int, created_at timestamptz DEFAULT now(),
        description text, payment_method text, donor_name text, receipt_number text
      );
      INSERT INTO profiles (id, monthly_amount) VALUES ('00000000-0000-0000-0000-000000000001', 100),
                                                       ('00000000-0000-0000-0000-000000000002', NULL),
                                                       ('00000000-0000-0000-0000-000000000003', 100);
      INSERT INTO transaction_categories VALUES (1, 'Imam Hadiya', 'income'), (2, 'Friday Collection', 'income');
      INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status)
        VALUES ('00000000-0000-0000-0000-000000000001', '2026-09-01', 100, 0, 'waived'),
               ('00000000-0000-0000-0000-000000000003', '2026-08-01', 80, 0, 'unpaid');
      INSERT INTO transactions (id, member_id, date, amount, status, category_id)
        VALUES ('legacy', '00000000-0000-0000-0000-000000000001', '2026-10-05', 40, 'confirmed', 1),
               ('september', '00000000-0000-0000-0000-000000000003', '2026-09-05', 100, 'confirmed', 1);
    `)
    const add = async (id, amount, periods, category = 1, member = '00000000-0000-0000-0000-000000000001', advanceThrough, confirmMonthlyAmount = false) => {
      await client.query(
        "INSERT INTO transactions (id, member_id, date, amount, status, category_id) VALUES ($1, $2, '2026-11-12', $3, 'confirmed', $4)",
        [id, member, amount, category]
      )
      await syncMonthlyDueForTransaction(client, id, periods, advanceThrough, confirmMonthlyAmount)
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
      { ...base, amount: '185.25', advanceThrough: '2026-12-01' },
      null,
      { ...base, amount: '75', advanceThrough: '2027-01-01' },
      { ...base, amount: '100' },
    ], { role: 'admin' })
    const previewMonths = preview => preview.months.map(({ period, amount, status }) => [period, Number(amount), status])
    assert.deepEqual(previewMonths(previews[0]), [['2026-12-01', 20, 'partial']])
    assert.deepEqual(previewMonths(previews[1]), [
      ['2026-10-01', 60, 'paid'], ['2026-11-01', 100, 'paid'], ['2026-12-01', 25.25, 'partial'],
    ])
    assert.equal(previews[2], null)
    assert.deepEqual(previewMonths(previews[3]), [['2026-12-01', 54.75, 'paid'], ['2027-01-01', 20.25, 'partial']])
    assert.deepEqual(previewMonths(previews[4]), [])
    assert.equal(Number(previews[4].remaining), 100)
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
    const [remainder] = await getDuesPreviews(client, [{ ...base, amount: '185.25' }], { role: 'admin' })
    assert.deepEqual(previewMonths(remainder), [['2026-10-01', 60, 'paid'], ['2026-11-01', 100, 'paid']])
    assert.equal(Number(remainder.remaining), 25.25)
    await assert.rejects(add('unconfirmed-advance', 185.25, []), /৳25.25 is still unallocated/)
    await client.query("DELETE FROM transactions WHERE id = 'unconfirmed-advance'")
    await add('catch-up', 185.25, [], 1, base.memberId, '2026-12-01')
    const expected = [['2026-10-01', 60, true], ['2026-11-01', 100, true], ['2026-12-01', 25.25, true]]
    assert.deepEqual(await allocations('catch-up'), expected)
    const october = await client.query("SELECT status::text, amount_paid::text FROM monthly_dues WHERE period = '2026-10-01'")
    assert.deepEqual(october.rows, [{ status: 'paid', amount_paid: '100' }])
    await add('remaining', 75, [], 1, base.memberId, '2027-01-01')
    assert.deepEqual(await allocations('remaining'), [['2026-12-01', 54.75, true], ['2027-01-01', 20.25, true]])
    await syncMonthlyDueForTransaction(client, 'catch-up')
    assert.deepEqual(await allocations('catch-up'), expected)
    await add('unrelated', 100, [], 2)
    assert.deepEqual(await allocations('unrelated'), [])
    const unconfigured = '00000000-0000-0000-0000-000000000002'
    await assert.rejects(add('unconfigured-auto', 100, [], 1, unconfigured), /monthly amount/)
    await client.query("DELETE FROM transactions WHERE id = 'unconfigured-auto'")
    await add('unconfigured', 100, ['2026-11-01'], 1, unconfigured)
    assert.deepEqual(await allocations('unconfigured'), [['2026-11-01', 100, false]])

    const memberWithAugustBalance = '00000000-0000-0000-0000-000000000003'
    await add('catch-up-august', 100, [], 1, memberWithAugustBalance)
    assert.deepEqual(await allocations('catch-up-august'), [['2026-08-01', 80, true], ['2026-10-01', 20, true]])
    const august = await client.query("SELECT amount_due::text, status::text FROM monthly_dues WHERE member_id = $1 AND period = '2026-08-01'", [memberWithAugustBalance])
    assert.deepEqual(august.rows, [{ amount_due: '80', status: 'paid' }])

    // Reassign the same receipt to November and reopen the previously covered balances.
    const [edit] = await getDuesPreviews(client, [{
      ...base, memberId: memberWithAugustBalance, amount: '100', periods: ['2026-11-01'], transactionId: 'catch-up-august',
    }], { role: 'admin' })
    assert.deepEqual(previewMonths(edit), [['2026-11-01', 100, 'paid']])
    await syncMonthlyDueForTransaction(client, 'catch-up-august', ['2026-11-01'])
    assert.deepEqual(await allocations('catch-up-august'), [['2026-11-01', 100, false]])
    assert.equal((await client.query("SELECT status::text FROM monthly_dues WHERE member_id = $1 AND period = '2026-08-01'", [memberWithAugustBalance])).rows[0].status, 'unpaid')
    await assert.rejects(syncMonthlyDueForTransaction(client, 'catch-up', ['2026-09-01']), /waived/)
    assert.deepEqual(await allocations('catch-up'), expected)

    t.mock.method(getPool(), 'query', (sql, params) => client.query(sql, params))
    const token = await new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(process.env.ADMIN_SECRET))
    async function adminGet(query) {
      const response = {
        setHeader() {},
        status(code) { this.code = code; return this },
        json(body) { this.body = body },
      }
      await adminData({
        method: 'GET', url: '/api/admin-data?' + query, headers: { cookie: 'mosque_session=' + token },
      }, response)
      assert.equal(response.code, 200, JSON.stringify(response.body))
      return response.body
    }
    const history = await adminGet('resource=dues-matrix&year=2026&member=' + memberWithAugustBalance)
    assert.deepEqual(history.members.map(member => member.memberId), [memberWithAugustBalance])
    assert.equal(history.members[0].months[11].amountPaid, 100)
    const board = await adminGet('resource=dues-matrix&year=2026')
    assert.ok(board.summary.totalPaid >= history.members[0].totalPaid)
    const receipts = await adminGet('resource=transactions&dueMonth=2026-11&member=' + memberWithAugustBalance)
    assert.deepEqual(receipts.rows.map(({ id, description, allocations }) => ({ id, description, allocations })), [
      { id: 'catch-up-august', description: 'Imam Hadiya payment', allocations: [{ period: '2026-11-01', amount: '100' }] },
    ])

    const jibon = '00000000-0000-0000-0000-000000000005'
    const jibonPeriods = ['2026-10-01', '2026-11-01', '2026-12-01']
    const jibonBase = { memberId: jibon, name: '', date: '2026-10-26', amount: '60' }
    await client.query("INSERT INTO profiles (id, full_name, monthly_amount) VALUES ($1, 'Md Jibon', 50)", [jibon])
    await add('jibon-first', 50, ['2026-09-01'], 1, jibon)
    assert.deepEqual(await allocations('jibon-first'), [['2026-09-01', 50, false]])
    const [jibonOld] = await getDuesPreviews(client, [{ ...jibonBase, periods: jibonPeriods }], { role: 'admin' })
    const [jibonConfirmed] = await getDuesPreviews(client, [
      { ...jibonBase, periods: jibonPeriods, confirmMonthlyAmount: true },
    ], { role: 'admin' })
    const [jibonThirds] = await getDuesPreviews(client, [
      { ...jibonBase, amount: '100', periods: jibonPeriods, confirmMonthlyAmount: true },
    ], { role: 'admin' })
    const [jibonTooSmall] = await getDuesPreviews(client, [
      { ...jibonBase, amount: '0.02', periods: jibonPeriods, confirmMonthlyAmount: true },
    ], { role: 'admin' })
    assert.deepEqual(previewMonths(jibonOld), [['2026-10-01', 50, 'paid'], ['2026-11-01', 10, 'partial']])
    assert.deepEqual(previewMonths(jibonConfirmed), [
      ['2026-10-01', 20, 'paid'], ['2026-11-01', 20, 'paid'], ['2026-12-01', 20, 'paid'],
    ])
    assert.deepEqual(previewMonths(jibonThirds), [
      ['2026-10-01', 33.33, 'paid'], ['2026-11-01', 33.34, 'paid'], ['2026-12-01', 33.33, 'paid'],
    ])
    assert.equal(Number(jibonThirds.remaining), 0)
    assert.match(jibonTooSmall.error, /Invalid monthly amount confirmation/)
    assert.equal(jibonOld.currentMonthlyAmount, 50)
    assert.equal(Number(jibonConfirmed.remaining), 0)
    await add('jibon-confirmed', 60, jibonPeriods, 1, jibon, undefined, true)
    assert.deepEqual(await allocations('jibon-confirmed'), [
      ['2026-10-01', 20, false], ['2026-11-01', 20, false], ['2026-12-01', 20, false],
    ])
    assert.equal((await client.query('SELECT monthly_amount::text FROM profiles WHERE id = $1', [jibon])).rows[0].monthly_amount, '20')
    const jibonDues = await client.query(
      "SELECT period::text, amount_due::text, amount_paid::text, status::text FROM monthly_dues WHERE member_id = $1 ORDER BY period",
      [jibon]
    )
    assert.deepEqual(jibonDues.rows.map(row => ({
      ...row, amount_due: Number(row.amount_due), amount_paid: Number(row.amount_paid),
    })), [
      { period: '2026-09-01', amount_due: 50, amount_paid: 50, status: 'paid' },
      { period: '2026-10-01', amount_due: 20, amount_paid: 20, status: 'paid' },
      { period: '2026-11-01', amount_due: 20, amount_paid: 20, status: 'paid' },
      { period: '2026-12-01', amount_due: 20, amount_paid: 20, status: 'paid' },
    ])

    const storedMember = '00000000-0000-0000-0000-000000000006'
    const storedPeriods = ['2026-11-01', '2026-12-01', '2027-01-01']
    await client.query('INSERT INTO profiles (id, monthly_amount) VALUES ($1, 50)', [storedMember])
    await client.query(
      `INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status)
       VALUES ($1, '2026-11-01', 50, 0, 'unpaid'),
              ($1, '2026-12-01', 50, 0, 'unpaid'),
              ($1, '2027-01-01', 50, 0, 'unpaid')`,
      [storedMember]
    )
    await add('stored-confirm', 60, storedPeriods, 1, storedMember, undefined, true)
    const storedDues = await client.query(
      'SELECT period::text, amount_due::text, amount_paid::text, status::text FROM monthly_dues WHERE member_id = $1 ORDER BY period',
      [storedMember]
    )
    assert.deepEqual(storedDues.rows.map(row => ({
      ...row, amount_due: Number(row.amount_due), amount_paid: Number(row.amount_paid),
    })), [
      { period: '2026-11-01', amount_due: 20, amount_paid: 20, status: 'paid' },
      { period: '2026-12-01', amount_due: 20, amount_paid: 20, status: 'paid' },
      { period: '2027-01-01', amount_due: 20, amount_paid: 20, status: 'paid' },
    ])
    assert.equal((await client.query('SELECT monthly_amount::text FROM profiles WHERE id = $1', [storedMember])).rows[0].monthly_amount, '20')

  } finally {
    await client.end()
  }
})
