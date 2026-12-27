import { transactionDescription } from './_transaction-description.js'
import { createHash, randomInt } from 'node:crypto'
import { getPool } from './_db.js'
import { getEnumValues } from './_enum-values.js'
import { resolveMemberProfile } from './_members.js'
import { parseAdvanceThrough, syncMonthlyDueForTransaction } from './_monthly-dues.js'
import { applyCors, verifySession } from './_security.js'
import { resolveProfile } from './add-transaction.js'

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const isUuid = value => typeof value === 'string' && UUID.test(value)

class BatchError extends Error {
  constructor(message, row, status = 400) {
    super(message)
    this.row = row
    this.status = status
  }
}

function validateRow(input, index) {
  const row = index + 1
  const { date, type, category, amount, paymentMethod, donorName = '', memberId = '', description = '', dueMonths = [], dueYear, confirmMonthlyAmount = false } = input || {}
  const dateValue = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN
  if (!Number.isFinite(dateValue) || date.startsWith('0000') || new Date(dateValue).toISOString().slice(0, 10) !== date) {
    throw new BatchError('Enter a valid transaction date.', row)
  }
  if (typeof type !== 'string' || !type || type.length > 100 || typeof category !== 'string' || !category || category.length > 500) {
    throw new BatchError('Choose a transaction type and category.', row)
  }
  if (typeof amount !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    throw new BatchError('Enter a positive amount with up to two decimal places.', row)
  }
  if (typeof paymentMethod !== 'string' || !paymentMethod || paymentMethod.length > 100) {
    throw new BatchError('Choose a payment method.', row)
  }
  if (typeof donorName !== 'string' || donorName.length > 500 || (memberId !== '' && !isUuid(memberId))) {
    throw new BatchError('Choose an active member or enter a name of up to 500 characters.', row)
  }
  if (typeof description !== 'string' || description.length > 5000) {
    throw new BatchError('Enter a description of up to 5,000 characters.', row)
  }
  if (typeof confirmMonthlyAmount !== 'boolean') {
    throw new BatchError('Invalid monthly amount confirmation.', row)
  }
  const isMonthlyDue = type === 'income' && /^imam hadi?ya$/i.test(category.trim())
  const donor = donorName.trim()
  if (!Array.isArray(dueMonths) || dueMonths.length > 12 || new Set(dueMonths).size !== dueMonths.length
      || dueMonths.some(month => !Number.isInteger(month) || month < 1 || month > 12)) {
    throw new BatchError('Select valid dues months.', row)
  }
  const year = typeof dueYear === 'string' && /^\d{4}$/.test(dueYear) ? Number(dueYear) : NaN
  if (dueMonths.length && (!isMonthlyDue || (!memberId && !donor) || !Number.isInteger(year) || year < 2000 || year > 2200)) {
    throw new BatchError('Dues months require an Imam Hadiya income payment, a member name, and a year from 2000 to 2200.', row)
  }
  const periods = [...dueMonths].sort((a, b) => a - b).map(month => `${year}-${String(month).padStart(2, '0')}-01`)
  let advanceThrough
  try {
    advanceThrough = parseAdvanceThrough(input.advanceThrough, date)
  } catch (error) {
    throw new BatchError(error.message, row)
  }
  if (advanceThrough && (periods.length || !isMonthlyDue || (!memberId && !donor))) {
    throw new BatchError('Use automatic dues allocation with a member to select an advance month.', row)
  }
  if (confirmMonthlyAmount && (!periods.length || !isMonthlyDue || (!memberId && !donor))) {
    throw new BatchError('Invalid monthly amount confirmation. Select a member and dues months for an Imam Hadiya income payment.', row)
  }
  return { date, type, category, amount, paymentMethod, donor, memberId, description: description.trim(), isMonthlyDue, periods,
    ...(advanceThrough && { advanceThrough }),
    ...(confirmMonthlyAmount && { confirmMonthlyAmount }),
  }
}

export async function saveTransactionBatch(pool, session, id, inputs) {
  if (!isUuid(id) || !Array.isArray(inputs) || inputs.length < 1 || inputs.length > 50) {
    throw new BatchError('Enter between 1 and 50 transactions.')
  }
  const rows = inputs.map(validateRow)
  const actorId = session.id || await resolveProfile(pool, 'Admin', 'admin')
  const hash = createHash('sha256').update(JSON.stringify([actorId, rows])).digest('hex')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const claim = await client.query(
      'INSERT INTO transaction_batches (id, payload_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id',
      [id, hash]
    )
    if (!claim.rowCount) {
      const { rows: [previous] } = await client.query('SELECT payload_hash FROM transaction_batches WHERE id = $1', [id])
      if (previous.payload_hash !== hash) throw new BatchError('This batch ID has already been used.', undefined, 409)
      await client.query('COMMIT')
      return { count: rows.length, replayed: true }
    }

    const { payment_method: methods } = await getEnumValues(client, ['payment_method'])
    const { rows: categories } = await client.query('SELECT id, name, type::text AS type FROM transaction_categories WHERE is_active = true')
    const { rows: settings } = await client.query("SELECT to_jsonb(settings)->>'receipt_prefix' AS receipt_prefix FROM settings LIMIT 1")
    const prefix = settings[0]?.receipt_prefix || 'RCPT'
    const receiptDate = new Date().toISOString().slice(0, 10).replaceAll('-', '')
    for (const [index, row] of rows.entries()) {
      const category = categories.find(item => item.name === row.category && item.type === row.type)
      if (!category) throw new BatchError('Choose an active category for this transaction type.', index + 1)
      if (!methods.includes(row.paymentMethod)) throw new BatchError('Choose an available payment method.', index + 1)

      let memberId = row.memberId || null
      if (memberId) {
        const member = await client.query(
          "SELECT id FROM profiles WHERE id = $1 AND role::text = 'member' AND status::text = 'active' AND is_deleted = false FOR SHARE",
          [memberId]
        )
        if (!member.rowCount) throw new BatchError('Choose an active member from the search results.', index + 1)
      } else if (row.isMonthlyDue && row.donor) {
        memberId = (await resolveMemberProfile(client, row.donor)).id
      }

      let inserted
      for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
        const suffix = randomInt(36 ** 4).toString(36).toUpperCase().padStart(4, '0')
        const receipt = `${prefix}-${receiptDate}-${suffix}`
        const result = await client.query(
          `INSERT INTO transactions
             (date, category_id, amount, description, payment_method, status, entered_by, receipt_number, donor_name, member_id)
           VALUES ($1::date, $2::uuid, $3::numeric, $4, $5::payment_method, 'confirmed'::transaction_status, $6::uuid, $7, $8, $9::uuid)
           ON CONFLICT (receipt_number) DO NOTHING RETURNING id`,
          [row.date, category.id, row.amount, transactionDescription(row.description, row.category, row.type), row.paymentMethod, actorId, receipt, memberId ? null : row.donor, memberId]
        )
        inserted = result.rows[0]
      }
      if (!inserted) throw new Error('Could not allocate a unique receipt number')
      if (row.isMonthlyDue && memberId) {
        try {
          await syncMonthlyDueForTransaction(client, inserted.id, row.periods, row.advanceThrough, row.confirmMonthlyAmount)
        } catch (error) {
          if (error.message.startsWith('Invalid ')) throw new BatchError(error.message, index + 1)
          throw error
        }
      }
    }
    await client.query('COMMIT')
    return { count: rows.length, replayed: false }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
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
  if (!['admin', 'super_admin'].includes(session.role)) return res.status(403).json({ error: 'Forbidden' })

  try {
    const { id, rows } = req.body || {}
    const pool = getPool()
    const result = await saveTransactionBatch(pool, session, id, rows)
    return res.status(result.replayed ? 200 : 201).json(result)
  } catch (error) {
    if (error instanceof BatchError) return res.status(error.status).json({ error: error.message, row: error.row })
    console.error('Add transaction batch error:', error.code || error.name)
    return res.status(500).json({ error: 'We couldn’t confirm the batch. Retry this batch to check its status.' })
  }
}
