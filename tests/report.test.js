import assert from 'node:assert/strict'
import test from 'node:test'
import { SignJWT } from 'jose'

test('report resource is admin-only, applies filters and returns numeric aggregates', async t => {
  const secret = 'test-secret-for-report-generation-api'
  process.env.ADMIN_SECRET = secret
  process.env.DATABASE_URL = 'postgres://localhost/test'
  const { default: adminData } = await import('../api/admin-data.js')
  const { getPool } = await import('../api/_db.js')

  t.mock.method(getPool(), 'query', async (sql, params) => {
    if (sql.includes('AS balance')) { assert.deepEqual(params, ['2026-01-01']); return { rows: [{ balance: '1000' }] } }
    assert.ok(params.includes('2026-01-01') && params.includes('2026-12-31'))
    if (sql.includes('AS month')) return { rows: [{ month: '2026-01', income: '500', expense: '200', count: 3 }] }
    if (sql.includes('min(t.date)')) return { rows: [{ first_date: '2026-01-02', last_date: '2026-01-30', contributor_count: 2, member_count: 9 }] }
    if (sql.includes('AS category')) return { rows: [{ type: 'income', category: 'Donation', count: 2, amount: '500', largest: '300', active_months: 1 }] }
    return { rows: [] }
  })

  async function request(role) {
    const headers = {}
    if (role) headers.cookie = `mosque_session=${await new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret))}`
    const response = { setHeader() {}, status(code) { this.code = code; return this }, json(body) { this.body = body } }
    await adminData({ method: 'GET', url: '/api/admin-data?resource=report&from=2026-01-01&to=2026-12-31', headers }, response)
    return response
  }

  assert.equal((await request()).code, 401)
  assert.equal((await request('collector')).code, 403)
  const ok = await request('admin')
  assert.equal(ok.code, 200)
  assert.equal(ok.body.openingBalance, 1000)
  assert.deepEqual(ok.body.months[0], { month: '2026-01', income: 500, expense: 200, count: 3 })
  assert.equal(ok.body.categories[0].amount, 500)
  assert.equal(ok.body.categories[0].largest, 300)
  assert.equal(ok.body.memberCount, 9)
})

test('report can include every filtered transaction in chronological order', async t => {
  const secret = 'test-secret-for-report-generation-api'
  process.env.ADMIN_SECRET = secret
  process.env.DATABASE_URL = 'postgres://localhost/test'
  const { default: adminData } = await import('../api/admin-data.js')
  const { getPool } = await import('../api/_db.js')
  const transactionRows = [
    { id: 'tx-1', date: '2026-01-05', type: 'income', category: 'Donation', amount: '500', note: '', donor_name: 'Abdul Karim', payment_method: 'cash', receipt_number: 'R-1' },
    { id: 'tx-2', date: '2026-01-06', type: 'expense', category: 'Utilities', amount: '200', note: 'Electric bill', donor_name: '', payment_method: 'bkash', receipt_number: '' },
  ]
  let transactionSql = ''
  t.mock.method(getPool(), 'query', async (sql, params) => {
    if (sql.includes('ORDER BY t.date ASC, t.created_at ASC NULLS LAST, t.id ASC')) {
      transactionSql = sql
      assert.ok(params.includes('2026-01-01') && params.includes('2026-01-31'))
      assert.ok(params.includes('income'))
      return { rows: transactionRows }
    }
    if (sql.includes('AS balance')) return { rows: [{ balance: '0' }] }
    return { rows: [] }
  })

  const token = await new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret))
  const response = { setHeader() {}, status(code) { this.code = code; return this }, json(body) { this.body = body } }
  await adminData({
    method: 'GET',
    url: '/api/admin-data?resource=report&from=2026-01-01&to=2026-01-31&type=income&includeTransactions=true',
    headers: { cookie: `mosque_session=${token}` },
  }, response)

  assert.equal(response.code, 200)
  assert.match(transactionSql, /ORDER BY t\.date ASC/)
  assert.equal(response.body.transactions.length, 2)
  assert.deepEqual(response.body.transactions[0], {
    id: 'tx-1',
    date: '2026-01-05',
    type: 'income',
    category: 'Donation',
    amount: 500,
    description: 'Donation',
    donorName: 'Abdul Karim',
    paymentMethod: 'cash',
    receiptNumber: 'R-1',
  })
  assert.equal(response.body.transactions[1].description, 'Electric bill')

  const bad = { setHeader() {}, status(code) { this.code = code; return this }, json(body) { this.body = body } }
  await adminData({
    method: 'GET',
    url: '/api/admin-data?resource=report&includeTransactions=yes',
    headers: { cookie: `mosque_session=${token}` },
  }, bad)
  assert.equal(bad.code, 400)
})
