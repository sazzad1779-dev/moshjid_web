import 'dotenv/config'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { getPool } from '../api/_db.js'

const WORKBOOK = path.resolve(process.cwd(), 'xlsx', 'magrib_donation.xlsx')
const SHEET_NAME = 'magrib'
const CATEGORY_NAME = 'Magrib Donation'
const FROM_DATE = '2026-10-18'
const APPLY = process.argv.includes('--apply')

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
]

function decodeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&')
}

function readZipText(entry) {
  return execFileSync('unzip', ['-p', WORKBOOK, entry], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function sheetXmlPath() {
  const workbookXml = readZipText('xl/workbook.xml')
  const sheetTag = workbookXml.match(new RegExp(`<sheet\\b[^>]*name="${SHEET_NAME}"[^>]*/>`))
  if (!sheetTag) throw new Error(`Sheet "${SHEET_NAME}" not found in ${WORKBOOK}`)
  const relId = sheetTag[0].match(/\br:id="([^"]+)"/)?.[1]
  const relsXml = readZipText('xl/_rels/workbook.xml.rels')
  const relTag = relsXml.match(new RegExp(`<Relationship\\b[^>]*Id="${relId}"[^>]*/>`))
  const target = relTag?.[0].match(/\bTarget="([^"]+)"/)?.[1]
  if (!target) throw new Error('Sheet target not found')
  return target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
}

function serialToDate(serial) {
  const ms = Date.UTC(1899, 11, 30) + Number(serial) * 86400000
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date serial: ${serial}`)
  return date.toISOString().slice(0, 10)
}

function parseWorkbook() {
  const sharedXml = readZipText('xl/sharedStrings.xml')
  const sharedStrings = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(match =>
    decodeXml([...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(part => part[1]).join(''))
  )
  const sheetXml = readZipText(sheetXmlPath())
  const dataRows = []
  const monthlyTotals = new Map()
  const monthlyDailyTotals = new Map()
  let pendingMonth = null

  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number(rowMatch[1])
    if (rowNumber === 1) continue
    const cells = {}
    for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1]
      const body = cellMatch[2] || ''
      const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1]
      if (!ref) continue
      const type = attrs.match(/\bt="([^"]+)"/)?.[1]
      const valueMatch = body.match(/<v>([\s\S]*?)<\/v>/)
      let value = valueMatch ? decodeXml(valueMatch[1]) : ''
      if (type === 's') value = sharedStrings[Number(value)]
      else if (type === 'inlineStr') value = decodeXml([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(part => part[1]).join(''))
      cells[ref] = value
    }
    const dateCell = String(cells.A ?? '').trim()
    if (!dateCell) {
      const total = Number(cells.C)
      if (String(cells.B ?? '').trim() || !Number.isFinite(total) || total <= 0) continue
      if (!pendingMonth) throw new Error(`Monthly total row ${rowNumber} has no preceding data row`)
      if (monthlyTotals.has(pendingMonth)) throw new Error(`Duplicate monthly total for ${pendingMonth}`)
      monthlyTotals.set(pendingMonth, total)
      continue
    }
    const date = serialToDate(dateCell)
    const type = String(cells.B ?? '').trim()
    if (type.toLowerCase() !== 'magrib') throw new Error(`Unexpected type on row ${rowNumber}: ${type}`)
    const amount = Number(cells.C)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Invalid amount on row ${rowNumber}: ${cells.C}`)
    const month = date.slice(0, 7)
    dataRows.push({ row: rowNumber, date, amount, verification: String(cells.D ?? '').trim() })
    monthlyDailyTotals.set(month, (monthlyDailyTotals.get(month) || 0) + amount)
    pendingMonth = month
  }
  return { dataRows, monthlyTotals, monthlyDailyTotals }
}

function describeError(error) {
  return error?.message || String(error)
}

async function monthlyCheck(client, categoryId, workbook, pendingRows, applied) {
  const { rows } = await client.query(
    `SELECT to_char(date, 'YYYY-MM') AS month, count(*)::int AS count, sum(amount)::numeric AS total
       FROM transactions
      WHERE category_id = $1 AND is_deleted = false
      GROUP BY 1
      ORDER BY 1`,
    [categoryId]
  )
  const dbByMonth = new Map(rows.map(row => [row.month, { count: row.count, total: Number(row.total) }]))
  const pendingByMonth = new Map()
  for (const row of pendingRows) {
    const month = row.date.slice(0, 7)
    pendingByMonth.set(month, (pendingByMonth.get(month) || 0) + row.amount)
  }
  const months = [...new Set([
    ...workbook.monthlyDailyTotals.keys(),
    ...workbook.monthlyTotals.keys(),
    ...dbByMonth.keys(),
  ])].sort()
  const failures = []
  console.log(applied ? 'Monthly check (database):' : 'Monthly check (projected):')
  for (const month of months) {
    const daily = workbook.monthlyDailyTotals.get(month)
    const recorded = workbook.monthlyTotals.get(month)
    const expected = recorded ?? daily
    if (expected === undefined) continue
    const db = dbByMonth.get(month)?.total ?? 0
    const actual = applied ? db : db + (pendingByMonth.get(month) || 0)
    const ok = actual === expected
    const source = recorded !== undefined ? 'workbook total' : 'sum of daily rows'
    const extra = recorded !== undefined && daily !== undefined && recorded !== daily ? `; daily sum ${daily}` : ''
    const prefix = applied ? 'db' : 'projected'
    console.log(`  ${month}: ${ok ? 'OK' : 'MISMATCH'} - ${prefix} ${actual}, expected ${expected} (${source}${extra})`)
    if (!ok) failures.push(month)
  }
  return failures
}

async function main() {
  const workbook = parseWorkbook()
  const rows = workbook.dataRows.filter(row => row.date >= FROM_DATE)
  if (rows.length === 0) throw new Error(`No workbook rows found from ${FROM_DATE}`)
  if (rows[0].date !== FROM_DATE) throw new Error(`Expected first row on ${FROM_DATE}, found ${rows[0].date}`)
  const verificationCounts = {}
  for (const row of rows) verificationCounts[row.verification || '(blank)'] = (verificationCounts[row.verification || '(blank)'] || 0) + 1
  console.log(`Workbook: ${rows.length} rows from ${rows[0].date} to ${rows.at(-1).date}`)
  console.log(`Verification: ${JSON.stringify(verificationCounts)}`)

  const pool = getPool()
  const client = await pool.connect()
  try {
    const categories = await client.query(
      `SELECT id, name, type::text AS type, is_active
         FROM transaction_categories
        WHERE lower(name) = lower($1)
        ORDER BY type, name`,
      [CATEGORY_NAME]
    )
    const category = categories.rows.find(row => row.name === CATEGORY_NAME && row.type === 'income')
      || categories.rows.find(row => row.name === CATEGORY_NAME)
    if (!category) {
      const available = await client.query("SELECT name, type::text AS type, is_active FROM transaction_categories ORDER BY name")
      throw new Error(`Category "${CATEGORY_NAME}" not found. Available: ${JSON.stringify(available.rows)}`)
    }
    if (category.type !== 'income' || !category.is_active) {
      throw new Error(`Category "${category.name}" is not an active income category`)
    }
    console.log(`Category: ${category.name} (${category.id}) type=${category.type} active=${category.is_active}`)

    const previousResult = await client.query(
      `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date, t.amount::text AS amount,
              t.description, t.payment_method::text AS payment_method, t.status::text AS status,
              t.receipt_number, t.entered_by, t.collector_id,
              p.full_name AS entered_by_name, cp.full_name AS collector_name,
              t.donor_name, t.member_id
         FROM transactions t
         LEFT JOIN profiles p ON p.id = t.entered_by
         LEFT JOIN profiles cp ON cp.id = t.collector_id
        WHERE t.category_id = $1 AND t.is_deleted = false AND t.date < $2::date
        ORDER BY t.date DESC, t.created_at DESC
        LIMIT 1`,
      [category.id, FROM_DATE]
    )
    const previous = previousResult.rows[0]
    if (!previous) throw new Error(`No previous ${CATEGORY_NAME} transaction found`)
    if (!previous.entered_by) throw new Error('Previous transaction has no entered_by value')
    if (previous.status !== 'confirmed') throw new Error(`Previous transaction status is ${previous.status}`)
    console.log(`Previous transaction: ${previous.date} amount=${previous.amount} description="${previous.description}" method=${previous.payment_method} status=${previous.status} entered_by=${previous.entered_by_name} collector=${previous.collector_name ?? 'null'} receipt=${previous.receipt_number}`)
    const previousWorkbookRow = workbook.dataRows.find(row => row.date === previous.date)
    if (previousWorkbookRow) {
      const matches = Number(previous.amount) === previousWorkbookRow.amount
      console.log(`Previous transaction vs workbook row ${previousWorkbookRow.row}: amount ${previous.amount} ${matches ? 'matches' : `differs from ${previousWorkbookRow.amount}`}`)
      if (!matches) throw new Error(`Previous transaction amount does not match workbook row ${previousWorkbookRow.row}`)
    }

    const planned = rows.map(row => {
      const idSuffix = String(row.row).padStart(4, '0')
      const day = Number(row.date.slice(8, 10))
      const monthName = MONTH_NAMES[Number(row.date.slice(5, 7)) - 1]
      return {
        id: `magrib-row-${idSuffix}`,
        receiptNumber: `MAGRIB-ROW-${idSuffix}`,
        description: `Magrib ${day} ${monthName}`,
        ...row,
      }
    })
    const plannedIds = planned.map(row => row.id)
    const existingResult = await client.query(
      `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, amount::text AS amount
         FROM transactions
        WHERE id = ANY($1::text[])`,
      [plannedIds]
    )
    const existingById = new Map(existingResult.rows.map(row => [row.id, row]))
    const conflicts = await client.query(
      `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, amount::text AS amount, receipt_number
         FROM transactions
        WHERE category_id = $1 AND date >= $2::date AND is_deleted = false
          AND NOT (id = ANY($3::text[]))`,
      [category.id, FROM_DATE, plannedIds]
    )
    if (conflicts.rowCount) {
      throw new Error(`Found ${conflicts.rowCount} existing ${CATEGORY_NAME} transactions in range that were not created by this script: ${JSON.stringify(conflicts.rows.slice(0, 5))}`)
    }
    const toInsert = []
    for (const row of planned) {
      const existing = existingById.get(row.id)
      if (!existing) {
        toInsert.push(row)
        continue
      }
      if (existing.date !== row.date || Number(existing.amount) !== row.amount) {
        throw new Error(`Existing row ${row.id} does not match workbook (${existing.date} ${existing.amount} vs ${row.date} ${row.amount})`)
      }
    }
    const byMonth = new Map()
    for (const row of rows) {
      const month = row.date.slice(0, 7)
      if (!byMonth.has(month)) byMonth.set(month, { count: 0, sum: 0 })
      const item = byMonth.get(month)
      item.count += 1
      item.sum += row.amount
    }
    console.log(`Rows by month: ${[...byMonth.entries()].map(([month, value]) => `${month}=${value.count} rows/${value.sum}`).join(', ')}`)
    console.log(`To insert: ${toInsert.length}; already imported: ${planned.length - toInsert.length}`)
    if (toInsert.length) {
      console.log(`Sample: ${toInsert[0].date} ${toInsert[0].amount} "${toInsert[0].description}" (${toInsert[0].verification || 'no verification'})`)
    }

    if (!APPLY) {
      console.log('Dry run only. Re-run with --apply to insert.')
    } else if (toInsert.length) {
      await client.query('BEGIN')
      try {
        let inserted = 0
        for (const row of toInsert) {
          const result = await client.query(
            `INSERT INTO transactions
               (id, date, category_id, amount, description, payment_method, status,
                entered_by, collector_id, receipt_number, donor_name, member_id, is_deleted)
             VALUES ($1, $2::date, $3::uuid, $4::numeric, $5, $6::payment_method, $7::transaction_status,
                     $8::uuid, $9::uuid, $10, NULL, NULL, false)
             ON CONFLICT (id) DO NOTHING
             RETURNING id`,
            [row.id, row.date, category.id, row.amount, row.description,
              previous.payment_method, previous.status, previous.entered_by, previous.collector_id,
              row.receiptNumber]
          )
          inserted += result.rowCount
        }
        await client.query('COMMIT')
        console.log(`Inserted ${inserted} transactions.`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    } else {
      console.log('Nothing to insert.')
    }

    const failures = await monthlyCheck(client, category.id, workbook, APPLY ? [] : toInsert, APPLY)
    if (failures.length) {
      console.log(`Monthly mismatch: ${failures.join(', ')}`)
      process.exitCode = 1
    }
  } finally {
    client.release()
    await pool.end().catch(() => {})
  }
}

main().catch(error => {
  console.error(describeError(error))
  process.exitCode = 1
})
