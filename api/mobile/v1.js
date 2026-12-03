import { transactionDescription } from '../_transaction-description.js'
import { SignJWT, jwtVerify } from 'jose'
import { pinIdentity } from '../auth.js'
import { getSecret, rateLimitLogin, resetLoginRateLimit } from '../_security.js'
import { resolveProfile } from '../add-transaction.js'
import { createHash } from 'node:crypto'
import { getPool } from '../_db.js'
import { getEnumValues } from '../_enum-values.js'
import { mobileSession } from '../_security.js'
import { submitTransaction } from '../add-transaction.js'
import adminData from '../admin-data.js'
import prayerTimes from '../prayer-times.js'

const STAFF = ['collector', 'admin', 'super_admin']
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

async function profile(id, db = getPool()) {
  if (!UUID.test(id || '')) return null
  const { rows: [row] } = await db.query(
    `SELECT id, full_name AS name, role::text AS role FROM profiles
       WHERE id = $1 AND status::text = 'active' AND is_deleted = false`, [id]
  )
  return STAFF.includes(row?.role) ? row : null
}

async function session(req, res) {
  const secret = getSecret()
  if (!secret) throw new Error('ADMIN_SECRET is required')
  const pin = req.body?.pin
  const ip = process.env.VERCEL === '1'
    ? String(req.headers['x-vercel-forwarded-for'] || '').split(',')[0].trim()
    : req.socket?.remoteAddress || 'unknown'
  const limit = rateLimitLogin(ip)
  if (!limit.allowed) return res.status(429).json({ error: 'Too many attempts. Try again later.' })
  const identity = typeof pin === 'string' ? pinIdentity(pin) : null
  if (!identity) return res.status(401).json({ error: 'Invalid PIN' })
  const pool = getPool()
  const { rows: [existing] } = await pool.query(
    `SELECT id FROM profiles
      WHERE status::text = 'active' AND is_deleted = false
        AND (($2 = 'admin' AND role::text IN ('admin', 'super_admin'))
          OR ($2 = 'collector' AND role::text = 'collector' AND full_name = $1))
      ORDER BY (full_name = $1) DESC, created_at, id LIMIT 1`,
    [identity.name, identity.role]
  )
  const id = existing?.id || await resolveProfile(pool, identity.name, identity.role)
  const account = await profile(id)
  if (!account || (identity.role === 'admin'
    ? !['admin', 'super_admin'].includes(account.role)
    : account.role !== 'collector')) {
    return res.status(403).json({ error: 'No active profile matches this PIN. Check the staff profile and PIN name mapping.' })
  }
  const accessToken = await new SignJWT({ role: account.role, name: account.name })
    .setSubject(id).setAudience('mosque-mobile').setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt().setExpirationTime('8h').sign(new TextEncoder().encode(secret))
  resetLoginRateLimit(ip)
  return res.status(200).json({ account, accessToken })
}

async function authenticate(req, res) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1]
  let id
  try {
    const secret = getSecret()
    if (!secret || !token) throw new Error('Missing session')
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { audience: 'mosque-mobile', algorithms: ['HS256'] })
    id = payload.sub
  } catch {
    res.status(401).json({ error: 'Enter your PIN again to resume syncing.' })
    return null
  }
  const account = await profile(id)
  if (!account) {
    res.status(403).json({ error: 'Your staff access has changed.' })
    return null
  }
  return account
}

async function snapshot(req, res, account) {
  const client = await getPool().connect()
  let copy
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    if (account) {
      const current = await profile(account.id, client)
      if (!current) {
        await client.query('ROLLBACK')
        return res.status(403).json({ error: 'Your staff access has changed. Sign in again.' })
      }
      account = current
    }
    const { rows: publicTransactions } = await client.query(
      `SELECT t.id::text, t.date::text, tc.type::text, tc.name AS category, t.amount::text
         FROM transactions t LEFT JOIN transaction_categories tc ON tc.id = t.category_id
        WHERE t.is_deleted = false AND t.amount > 0
        ORDER BY t.date DESC, t.id`
    )
    const { rows: [settings] } = await client.query(
      "SELECT to_jsonb(settings)->'prayer_times' AS prayers FROM settings ORDER BY id LIMIT 1"
    )
    copy = { publicTransactions, prayers: settings?.prayers ?? null }
    if (account) {
      const collector = account.role === 'collector' ? account.id : null
      const { rows: transactions } = await client.query(
        `SELECT t.id::text, t.date::text, tc.type::text, tc.name AS category, t.amount::text,
                t.receipt_number AS "receiptNumber", t.description AS note, t.status::text,
                t.payment_method::text AS "paymentMethod", t.member_id::text AS "memberId",
                t.donor_name AS "donorName", actor.full_name AS "collectorName", allocation.months AS "dueMonths", allocation.year AS "dueYear"
           FROM transactions t LEFT JOIN transaction_categories tc ON tc.id = t.category_id
           LEFT JOIN profiles actor ON actor.id = COALESCE(t.collector_id, t.entered_by)
           LEFT JOIN LATERAL (
             SELECT array_agg(EXTRACT(MONTH FROM d.period)::int ORDER BY d.period) AS months,
                    EXTRACT(YEAR FROM min(d.period))::int AS year
               FROM monthly_due_payments p JOIN monthly_dues d ON d.id = p.monthly_due_id
              WHERE p.transaction_id = t.id::text AND NOT p.is_automatic
           ) allocation ON true
          WHERE t.is_deleted = false AND ($1::uuid IS NULL OR t.collector_id = $1 OR t.entered_by = $1)
          ORDER BY t.date DESC, t.id`, [collector]
      )
      const { rows: members } = await client.query(
        `SELECT id::text, full_name AS "fullName", member_code AS "memberCode", status::text,
                monthly_amount::text AS "monthlyAmount",
                CASE WHEN $1::uuid IS NULL THEN phone END AS phone,
                CASE WHEN $1::uuid IS NULL THEN email END AS email,
                CASE WHEN $1::uuid IS NULL THEN address END AS address,
                CASE WHEN $1::uuid IS NULL THEN area_id::text END AS "areaId"
           FROM profiles WHERE role::text = 'member' AND is_deleted = false
            AND ($1::uuid IS NULL OR (collector_id = $1 AND status::text = 'active'))
          ORDER BY full_name, id`, [collector]
      )
      const { rows: dues } = await client.query(
        `SELECT d.id::text, d.member_id::text AS "memberId", d.period::text, d.status::text,
                d.amount_due::text AS "amountDue", d.amount_paid::text AS "amountPaid"
           FROM monthly_dues d JOIN profiles p ON p.id = d.member_id
          WHERE p.role::text = 'member' AND p.is_deleted = false
            AND ($1::uuid IS NULL OR (p.collector_id = $1 AND p.status::text = 'active'))
          ORDER BY d.period DESC, d.id`, [collector]
      )
      const { rows: categories } = await client.query(
        'SELECT name, type::text FROM transaction_categories WHERE is_active = true ORDER BY type, name'
      )
      const enums = await getEnumValues(client, ['payment_method'])
      Object.assign(copy, {
        account, members, dues, categories, paymentMethods: enums.payment_method,
        transactions: transactions.map(row => ({ ...row, note: transactionDescription(row.note, row.category, row.type) })),
      })
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  const body = JSON.stringify(copy)
  const tag = '"' + createHash('sha256').update(body).digest('hex') + '"'
  res.setHeader('ETag', tag)
  if (req.headers['if-none-match'] === tag) return res.status(304).end()
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  return res.status(200).send(body)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  const resource = new URL(req.url, 'http://localhost').searchParams.get('resource')
  try {
    if (resource === 'session' && req.method === 'POST') return await session(req, res)
    if (resource === 'snapshot' && req.method === 'GET' && !req.headers.authorization) {
      return await snapshot(req, res, null)
    }
    const account = await authenticate(req, res)
    if (!account) return
    if (resource === 'snapshot' && req.method === 'GET') return await snapshot(req, res, account)
    if (resource === 'transactions' && req.method === 'POST') {
      const { submissionId, ...body } = req.body || {}
      const value = body.date
      const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00Z') : null
      if (!UUID.test(submissionId || '') || typeof body.amount !== 'string'
        || !/^\d{1,10}(\.\d{1,2})?$/.test(body.amount) || Number(body.amount) <= 0
        || !date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        return res.status(400).json({ error: 'Enter a valid submission ID, date and amount.' })
      }
      if (typeof body.type !== 'string' || body.type.length > 100
        || typeof body.category !== 'string' || body.category.length > 100
        || (body.donorName !== undefined && (typeof body.donorName !== 'string' || body.donorName.length > 200))
        || (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 5000))
        || body.notes !== undefined
        || (body.dueMonths?.length && !(body.type === 'income' && /^imam hadi?ya$/i.test(body.category)))) {
        return res.status(400).json({ error: 'Invalid category, description, member name or due months.' })
      }
      return await submitTransaction({ ...body, enteredBy: account.name }, res, account, submissionId)
    }
    if (account.role === 'collector') return res.status(403).json({ error: 'Admin access required.' })
    req[mobileSession] = account
    if (resource === 'prayer-times') return await prayerTimes(req, res)
    if (resource === 'admin') {
      const url = new URL(req.url, 'http://localhost')
      const target = url.searchParams.get('target')
      url.searchParams.set('resource', target || '')
      req.url = url.pathname + url.search
      return await adminData(req, res)
    }
    return res.status(405).json({ error: 'Unsupported mobile API operation.' })
  } catch (error) {
    console.error('Mobile API error:', error.code || error.name, error.message)
    return res.status(503).json({ error: 'The sync service is temporarily unavailable.' })
  }
}
