import { getPool } from './_db.js'
import { parseAdvanceThrough, previewMonthlyDues } from './_monthly-dues.js'
import { applyCors, verifySession } from './_security.js'

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

function parsePayment(row, role) {
  const { memberId, name, date, amount, months, year, transactionId } = row || {}
  if (typeof memberId !== 'string' || (memberId && !UUID.test(memberId))
      || typeof name !== 'string' || name.length > 500 || (!memberId && !name.trim())
      || typeof date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
      || typeof amount !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0
      || !Array.isArray(months) || months.length > 12 || new Set(months).size !== months.length
      || months.some(month => !Number.isInteger(month) || month < 1 || month > 12)
      || (months.length && (!Number.isInteger(year) || year < 2000 || year > 2200))) return null
  if (transactionId !== undefined && (role === 'collector' || typeof transactionId !== 'string'
      || !transactionId.trim() || transactionId.length > 100)) return null
  let advanceThrough
  try {
    advanceThrough = parseAdvanceThrough(row.advanceThrough, date)
  } catch {
    return null
  }
  if (advanceThrough && months.length) return null
  const periods = [...months].sort((a, b) => a - b).map(month => `${year}-${String(month).padStart(2, '0')}-01`)
  return { memberId: memberId || null, name: name.trim(), date, amount, periods, transactionId, advanceThrough }
}

export async function getDuesPreviews(client, payments, session) {
  let collectorId = null
  if (session.role === 'collector') {
    const name = String(session.name || 'Collector').trim()
    const { rows } = await client.query(
      `SELECT id FROM profiles
        WHERE role::text = 'collector' AND status::text = 'active' AND is_deleted = false
          AND full_name IN ($1, $1 || ' (PIN collector)')
        ORDER BY (full_name = $1) DESC, created_at DESC LIMIT 1`,
      [name]
    )
    collectorId = rows[0]?.id || null
  }

  const earlier = new Map()
  const previews = []
  for (const payment of payments) {
    if (!payment) {
      previews.push(null)
      continue
    }
    const { rows } = await client.query(
      `SELECT id, collector_id, monthly_amount FROM profiles
        WHERE role::text = 'member' AND status::text = 'active' AND is_deleted = false
          AND (id = $1::uuid OR ($1::uuid IS NULL AND lower(full_name) = lower($2)))
        ORDER BY (full_name = $2) DESC, created_at DESC, id LIMIT 1`,
      [payment.memberId, payment.name]
    )
    const member = rows[0]
    if (payment.memberId && !member) {
      previews.push({ error: 'Select an active member to see the dues preview.' })
      continue
    }
    if (session.role === 'collector' && member && (!collectorId || member.collector_id !== collectorId)) {
      previews.push({ error: 'Dues previews are available for members assigned to you.' })
      continue
    }
    const key = member ? `member:${member.id}` : `name:${payment.name.toLowerCase()}`
    const previous = earlier.get(key) || []
    const plan = await previewMonthlyDues(client, {
      ...payment, memberId: member?.id || null, monthlyAmount: member?.monthly_amount,
    }, previous)
    if (!plan.waivedSelection && Number(plan.remaining) === 0) earlier.set(key, [...previous, ...plan.months])
    previews.push({ ...plan, needsMonthlyAmount: !(Number(member?.monthly_amount) > 0) })
  }
  return previews
}

export default async function handler(req, res) {
  applyCors(res, req)
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    return res.status(415).json({ error: 'Expected a JSON request' })
  }
  const session = await verifySession(req)
  if (!session) return res.status(401).json({ error: 'Unauthorized' })
  if (!['admin', 'super_admin', 'collector'].includes(session.role)) {
    return res.status(403).json({ error: 'Forbidden' })
  }
  const rows = req.body?.rows
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > (session.role === 'collector' ? 1 : 50)) {
    return res.status(400).json({ error: 'Invalid preview rows' })
  }
  const payments = rows.map(row => parsePayment(row, session.role))
  if (rows.some((row, index) => row !== null && !payments[index])) {
    return res.status(400).json({ error: 'Enter a valid member, date, amount, and month selection.' })
  }
  let client
  try {
    client = await getPool().connect()
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const previews = await getDuesPreviews(client, payments, session)
    await client.query('COMMIT')
    return res.status(200).json({ previews })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {})
    console.error('Preview monthly dues error:', error.code || error.name)
    return res.status(500).json({ error: 'Could not preview monthly dues.' })
  } finally {
    client?.release()
  }
}
