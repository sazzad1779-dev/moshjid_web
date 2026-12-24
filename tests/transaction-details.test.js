import assert from 'node:assert/strict'
import test from 'node:test'
import { SignJWT } from 'jose'

test('transaction details require admin access and return only the selected record', async t => {
  const secret = 'test-secret-for-transaction-details'
  process.env.ADMIN_SECRET = secret
  process.env.DATABASE_URL = 'postgres://localhost/test'
  const { default: adminData } = await import('../api/admin-data.js')
  const { default: publicTransactions } = await import('../api/transactions.js')
  const { getPool } = await import('../api/_db.js')

  const row = { id: 'entry-1', date: '2026-12-01', type: 'income', category: 'Donations', amount: '500', member_name: 'Example Member', note: 'Example description', receipt_number: 'R1' }
  const query = t.mock.method(getPool(), 'query', async (sql, params) => {
    if (sql.includes('JOIN profiles')) {
      assert.match(sql, /AND t\.id::text = \$1/)
      assert.equal(params[0], row.id)
    }
    return { rows: sql.includes('count(*)') ? [{ total: 1 }] : [row] }
  })

  async function request(handler, url, role) {
    const headers = {}
    if (role) {
      const token = await new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret))
      headers.cookie = `mosque_session=${token}`
    }
    const response = {
      headers: {},
      setHeader(key, value) { this.headers[key] = value },
      status(code) { this.code = code; return this },
      json(body) { this.body = body },
    }
    await handler({ method: 'GET', url, headers }, response)
    return response
  }

  const url = '/api/admin-data?resource=transactions&id=entry-1&pageSize=1'
  assert.equal((await request(adminData, url)).code, 401)
  assert.equal((await request(adminData, url, 'collector')).code, 403)
  assert.equal((await request(adminData, '/api/admin-data?resource=transactions&id=', 'admin')).code, 400)
  assert.equal(query.mock.callCount(), 0)

  const response = await request(adminData, url, 'admin')
  assert.equal(response.code, 200)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.body.rows[0].memberName, row.member_name)
  assert.equal(response.body.rows[0].note, row.note)
  assert.equal(response.body.rows[0].receiptNumber, row.receipt_number)

  const publicResponse = await request(publicTransactions, '/api/transactions')
  assert.equal(publicResponse.code, 200)
  assert.deepEqual(Object.keys(publicResponse.body.rows[0]).sort(), ['amount', 'category', 'date', 'id', 'type'])
})

test('transaction details can be fetched in batches by ids', async t => {
  const secret = 'test-secret-for-transaction-details'
  process.env.ADMIN_SECRET = secret
  process.env.DATABASE_URL = 'postgres://localhost/test'
  const { default: adminData } = await import('../api/admin-data.js')
  const { getPool } = await import('../api/_db.js')

  const rows = [
    { id: 'entry-1', date: '2026-12-01', type: 'income', category: 'Donations', amount: '500', member_name: 'Example Member', note: 'Example description', receipt_number: 'R1' },
    { id: 'entry-2', date: '2026-12-02', type: 'expense', category: 'Utilities', amount: '200', donor_name: 'Example Donor', note: 'Example expense', receipt_number: 'R2' },
  ]
  const query = t.mock.method(getPool(), 'query', async (sql, params) => {
    if (sql.includes('count(*)')) return { rows: [{ total: rows.length }] }
    assert.match(sql, /AND t\.id::text = ANY\(\$1::text\[\]\)/)
    assert.deepEqual(params[0], ['entry-1', 'entry-2'])
    assert.equal(params[1], 2)
    assert.equal(params[2], 0)
    return { rows }
  })

  const headers = {}
  const token = await new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret))
  headers.cookie = `mosque_session=${token}`
  async function request(url) {
    const response = {
      headers: {},
      setHeader(key, value) { this.headers[key] = value },
      status(code) { this.code = code; return this },
      json(body) { this.body = body },
    }
    await adminData({ method: 'GET', url, headers }, response)
    return response
  }

  assert.equal((await request('/api/admin-data?resource=transactions&ids=')).code, 400)
  assert.equal(query.mock.callCount(), 0)

  const response = await request('/api/admin-data?resource=transactions&ids=entry-1,entry-2')
  assert.equal(response.code, 200)
  assert.equal(response.body.rows.length, 2)
  assert.equal(response.body.rows[0].memberName, 'Example Member')
  assert.equal(response.body.rows[1].donorName, 'Example Donor')
  assert.equal(response.body.pageSize, 2)
})
