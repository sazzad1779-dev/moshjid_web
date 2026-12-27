import 'dotenv/config'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { getPool } from '../api/_db.js'
import { resolveMemberProfile } from '../api/_members.js'
import { syncMonthlyDueForTransaction } from '../api/_monthly-dues.js'

const WORKBOOK = path.resolve(process.cwd(), 'xlsx', 'Cash_Collections_2026.xlsx')
const SHEET_NAME = 'Collections'
const CATEGORY_NAME = 'Imam Hadiya'
const FROM_NO = 34
const DESCRIPTION_FALLBACK = 'Imam Hadiya payment'
const DATE_TOLERANCE_DAYS = 7
const APPLY = process.argv.includes('--apply')

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

const ALIASES = {
  samsul: 'Md. Shamsul Bapary',
  keramot: 'Md. Keramot Ali',
  karamot: 'Md. Keramot Ali',
  mostafa: 'Md. Mostofa',
  'saidur rahman': 'Md. Saidur Rahman',
  ibrahim: 'Md. Ibrahim',
  osman: 'Md. Osman',
  sazzad: 'Md. Sazzad Hossain',
  shafiqul: 'Md. Shofiq Bepary',
  taijul: 'Md. Taijul Islam',
  shuvo: 'Md. Mustafizur Rahman Shuvo',
  sharif: 'Md. Shorif',
  shorif: 'Md. Shorif',
  liton: 'Md. Litton',
  mahmud: 'Md. Mahmud Alom',
  'mahmud alom': 'Md. Mahmud Alom',
  'mahmud alam': 'Md. Mahmud Alom',
  kamal: 'Md. Kamal',
  mintu: 'Md. Mintu',
  'kamrul hasan shimul': 'Md. Kamrul Hasan Shimul',
  'shah newaz': 'Md. Shah Newaj',
  roman: 'Md. Roman Bapary',
  harun: 'Md. Harun',
  tanjil: 'Md. Tanjil',
  takvir: 'Md Takvir',
  jibon: 'Md. Jibon',
  shahidul: 'Md. Shohidul Islam',
  joshim: 'Md. Joshim',
  'al amin': 'Md. Al Amin Bepary',
  'al amin bepary': 'Md. Al Amin Bepary',
  'shah alam': 'Md. Shah Alom',
  'shah alom': 'Md. Shah Alom',
  mustafizur: 'Md. Mustafizur Rahman Shuvo',
  'mustafizur rahman shuvo': 'Md. Mustafizur Rahman Shuvo',
  zakaria: 'Md. Zakaria',
  sobhan: 'Md. Sobhan',
  shofiul: 'Md. Shofiul Alom',
  'jamal kazi': 'Md. Jamal Kazi',
  'shofiq bepary': 'Md. Shofiq Bepary',
  amin: 'Md. Amin',
  yamin: 'Md. Yamin',
  shahed: 'Md. Sahed',
  'md. shimul (honda garage)': 'Md. Shimul (Honda Garage)',
  alamgir: 'Md. Alamgir',
  zia: 'Md. Zia',
  jasim: 'Md. Jasim',
  minhaj: 'Md. Minhaj',
}

const NEW_MEMBERS = {
  'md. shimul (honda garage)': { name: 'Md. Shimul (Honda Garage)', monthlyAmount: 100 },
  'md. alamgir': { name: 'Md. Alamgir', monthlyAmount: 500 },
  'md. zia': { name: 'Md. Zia', monthlyAmount: 50 },
  'md. jasim': { name: 'Md. Jasim', monthlyAmount: 200 },
  'md. minhaj': { name: 'Md. Minhaj', monthlyAmount: 100 },
}

const PERIOD_OVERRIDES = {
  45: ['2026-09', '2026-10'],
}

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
  const rows = []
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
    const noRaw = String(cells.A ?? '').trim()
    const dateSerial = String(cells.B ?? '').trim()
    const monthRaw = String(cells.C ?? '').trim()
    const nameRaw = String(cells.D ?? '').trim().replace(/\s+/g, ' ')
    const amountRaw = String(cells.E ?? '').trim()
    const verification = String(cells.F ?? '').trim()
    if (!dateSerial && !monthRaw && !nameRaw && !amountRaw) {
      if (noRaw) console.log(`Blank payment row ${rowNumber}: NO=${noRaw} skipped`)
      continue
    }
    const no = Number(noRaw)
    const amount = Number(amountRaw)
    if (!Number.isInteger(no) || no < 1) throw new Error(`Invalid NO on row ${rowNumber}: ${noRaw}`)
    if (!dateSerial || !nameRaw) throw new Error(`Incomplete data row ${rowNumber}`)
    if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Invalid amount on row ${rowNumber}: ${amountRaw}`)
    rows.push({
      row: rowNumber,
      no,
      date: serialToDate(dateSerial),
      monthRaw,
      nameRaw,
      amount,
      verification,
    })
  }
  return rows
}

function firstMonthToken(value) {
  const key = value.trim().toLowerCase().replace(/[^a-z]/g, '')
  if (MONTHS[key]) return MONTHS[key]
  if (key.length >= 3 && MONTHS[key.slice(0, 3)]) return MONTHS[key.slice(0, 3)]
  return null
}

function periodKeysFor(row) {
  if (PERIOD_OVERRIDES[row.row]) return PERIOD_OVERRIDES[row.row]
  const raw = row.monthRaw.trim().toLowerCase()
  const year = row.date.slice(0, 4)
  const rangeMatch = raw.match(/^([a-z]+)\s*[-–]\s*([a-z]+)$/)
  if (rangeMatch) {
    const start = firstMonthToken(rangeMatch[1])
    const end = firstMonthToken(rangeMatch[2])
    if (!start || !end || end < start) throw new Error(`Cannot parse month range row ${row.row}: ${row.monthRaw}`)
    const periods = []
    for (let month = start; month <= end; month += 1) periods.push(`${year}-${String(month).padStart(2, '0')}`)
    return periods
  }
  const single = firstMonthToken(raw)
  if (!single) throw new Error(`Cannot parse month row ${row.row}: ${row.monthRaw}`)
  return [`${year}-${String(single).padStart(2, '0')}`]
}

function splitAmount(amount, count) {
  const totalCents = Math.round(amount * 100)
  return Array.from({ length: count }, (_, index) =>
    (Math.round(totalCents * (index + 1) / count) - Math.round(totalCents * index / count)) / 100
  )
}

function normalizeRawName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function daysBetween(left, right) {
  return Math.abs((Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86400000)
}

function describeError(error) {
  return error?.message || String(error)
}

function addMonthTotal(map, key, amount) {
  if (!map.has(key)) map.set(key, { count: 0, total: 0 })
  const item = map.get(key)
  item.count += 1
  item.total += amount
}

async function verifyPlanned(client, category, planned, planByDateMonth, before, insertedRows) {
  const plannedIds = planned.map(row => row.id)
  const txResult = await client.query(
    `SELECT id, category_id::text AS category_id, to_char(date, 'YYYY-MM-DD') AS date,
            amount::text AS amount, member_id::text AS member_id,
            description, status::text AS status, is_deleted
       FROM transactions
      WHERE id = ANY($1::text[])`,
    [plannedIds]
  )
  const txById = new Map(txResult.rows.map(row => [row.id, row]))
  if (txById.size !== planned.length) throw new Error(`Expected ${planned.length} imported transactions, found ${txById.size}`)
  for (const row of planned) {
    const tx = txById.get(row.id)
    if (!tx || tx.is_deleted || tx.category_id !== category.id || tx.status !== 'confirmed') {
      throw new Error(`Invalid transaction state for ${row.id}`)
    }
    if (tx.date !== row.date || Number(tx.amount) !== row.amount || tx.member_id !== row.memberId) {
      throw new Error(`Imported transaction mismatch for ${row.id}: ${JSON.stringify(tx)}`)
    }
  }

  const allocationResult = await client.query(
    `SELECT mdp.transaction_id, to_char(md.period, 'YYYY-MM') AS period,
            mdp.amount_paid::text AS amount, md.amount_due::text AS due,
            md.amount_paid::text AS due_paid, md.status::text AS due_status
       FROM monthly_due_payments mdp
       JOIN monthly_dues md ON md.id = mdp.monthly_due_id
      WHERE mdp.transaction_id = ANY($1::text[])
      ORDER BY mdp.transaction_id, md.period`,
    [plannedIds]
  )
  const allocationsByTx = new Map()
  for (const allocation of allocationResult.rows) {
    if (!allocationsByTx.has(allocation.transaction_id)) allocationsByTx.set(allocation.transaction_id, [])
    allocationsByTx.get(allocation.transaction_id).push(allocation)
  }
  for (const row of planned) {
    const allocations = allocationsByTx.get(row.id) || []
    if (allocations.length !== row.periods.length) {
      throw new Error(`Allocation count mismatch for ${row.id}: ${allocations.length} vs ${row.periods.length}`)
    }
    const allocatedTotal = allocations.reduce((sum, item) => sum + Number(item.amount), 0)
    if (allocatedTotal !== row.amount) {
      throw new Error(`Allocated total mismatch for ${row.id}: ${allocatedTotal} vs ${row.amount}`)
    }
    for (const [index, period] of row.periods.entries()) {
      const allocation = allocations.find(item => item.period === period)
      if (!allocation || Number(allocation.amount) !== row.shares[index]) {
        throw new Error(`Allocation mismatch for ${row.id} ${period}: expected ${row.shares[index]}`)
      }
      if (allocation.due_status === 'waived' || Number(allocation.due_paid) < Number(allocation.due)) {
        throw new Error(`Due not paid for ${row.id} ${period}: ${allocation.due_paid}/${allocation.due} status=${allocation.due_status}`)
      }
    }
  }

  const monthResult = await client.query(
    `SELECT to_char(date, 'YYYY-MM') AS month, count(*)::int AS count, sum(amount)::text AS total
       FROM transactions
      WHERE id = ANY($1::text[]) AND is_deleted = false
      GROUP BY 1
      ORDER BY 1`,
    [plannedIds]
  )
  const dbByMonth = new Map(monthResult.rows.map(row => [row.month, { count: row.count, total: Number(row.total) }]))
  for (const [month, expected] of [...planByDateMonth.entries()].sort()) {
    const actual = dbByMonth.get(month) || { count: 0, total: 0 }
    if (actual.count !== expected.count || actual.total !== expected.total) {
      throw new Error(`Payment month mismatch ${month}: ${actual.count} rows/${actual.total} vs ${expected.count} rows/${expected.total}`)
    }
  }

  const afterResult = await client.query(
    `SELECT count(*)::int AS count, COALESCE(sum(amount), 0)::text AS total
       FROM transactions
      WHERE category_id = $1 AND is_deleted = false`,
    [category.id]
  )
  const after = { count: afterResult.rows[0].count, total: Number(afterResult.rows[0].total) }
  const expectedAfter = { count: before.count + insertedRows.length, total: before.total + insertedRows.reduce((sum, row) => sum + row.amount, 0) }
  if (after.count !== expectedAfter.count || after.total !== expectedAfter.total) {
    throw new Error(`Category total mismatch: before ${before.count}/${before.total}, after ${after.count}/${after.total}, expected ${expectedAfter.count}/${expectedAfter.total}`)
  }
  console.log('Verification: transactions, allocations, payment months, category totals all OK')
  console.log(`Payment months: ${[...planByDateMonth.entries()].sort().map(([month, value]) => `${month} ${value.count} rows/${value.total}`).join(', ')}`)
  console.log(`Category totals: ${before.count} rows/${before.total} -> ${after.count} rows/${after.total} (+${insertedRows.length} rows/+${insertedRows.reduce((sum, row) => sum + row.amount, 0)})`)
}

async function main() {
  const workbookRows = parseWorkbook()
  const workbookTotal = workbookRows.reduce((sum, row) => sum + row.amount, 0)
  console.log(`Workbook payment rows: ${workbookRows.length}, total: ${workbookTotal}`)
  const targetRows = workbookRows.filter(row => row.no >= FROM_NO)
  if (!targetRows.length) throw new Error(`No payment rows found from NO:${FROM_NO}`)
  const firstRow = targetRows[0]
  console.log(`Import starting NO:${firstRow.no} (row ${firstRow.row}): ${firstRow.date} ${firstRow.nameRaw} ${firstRow.amount}; ${targetRows.length} rows totaling ${targetRows.reduce((sum, row) => sum + row.amount, 0)}`)

  const pool = getPool()
  const client = await pool.connect()
  try {
    const categoryResult = await client.query(
      `SELECT id, name, type::text AS type, is_active
         FROM transaction_categories
        WHERE lower(name) = lower($1) AND type = 'income'`,
      [CATEGORY_NAME]
    )
    if (categoryResult.rows.length !== 1) throw new Error(`Expected one income category "${CATEGORY_NAME}", found ${categoryResult.rows.length}`)
    const category = categoryResult.rows[0]
    if (!category.is_active) throw new Error(`Category "${CATEGORY_NAME}" is inactive`)
    console.log(`Category: ${category.name} (${category.id})`)

    const previousResult = await client.query(
      `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date, t.amount::text AS amount,
              t.description, t.payment_method::text AS payment_method, t.status::text AS status,
              t.receipt_number, t.entered_by, t.collector_id,
              p.full_name AS entered_by_name, cp.full_name AS collector_name
         FROM transactions t
         LEFT JOIN profiles p ON p.id = t.entered_by
         LEFT JOIN profiles cp ON cp.id = t.collector_id
        WHERE t.category_id = $1 AND t.is_deleted = false
        ORDER BY t.date DESC, t.created_at DESC
        LIMIT 1`,
      [category.id]
    )
    const previous = previousResult.rows[0]
    if (!previous) throw new Error(`No previous ${CATEGORY_NAME} transaction found`)
    if (!previous.entered_by) throw new Error('Previous transaction has no entered_by value')
    if (previous.status !== 'confirmed') throw new Error(`Previous transaction status is ${previous.status}`)
    console.log(`Previous transaction: ${previous.date} amount=${previous.amount} description="${previous.description}" method=${previous.payment_method} status=${previous.status} entered_by=${previous.entered_by_name} collector=${previous.collector_name ?? 'null'} receipt=${previous.receipt_number}`)

    const beforeResult = await client.query(
      `SELECT count(*)::int AS count, COALESCE(sum(amount), 0)::text AS total
         FROM transactions
        WHERE category_id = $1 AND is_deleted = false`,
      [category.id]
    )
    const before = { count: beforeResult.rows[0].count, total: Number(beforeResult.rows[0].total) }
    console.log(`Active ${CATEGORY_NAME} before import: ${before.count} rows/${before.total}`)

    const profileResult = await client.query(
      `SELECT id, full_name, monthly_amount::text AS monthly_amount
         FROM profiles
        WHERE role::text = 'member' AND status::text = 'active' AND is_deleted = false`
    )
    const activeByName = new Map()
    for (const profile of profileResult.rows) {
      const key = profile.full_name.toLowerCase()
      if (activeByName.has(key)) throw new Error(`Duplicate active member profile name: ${profile.full_name}`)
      activeByName.set(key, profile)
    }

    const planned = targetRows.map(row => {
      const canonical = ALIASES[normalizeRawName(row.nameRaw)]
      if (!canonical) throw new Error(`No member mapping for row ${row.row} (NO:${row.no}) name "${row.nameRaw}"`)
      const profile = activeByName.get(canonical.toLowerCase()) || null
      const newMember = NEW_MEMBERS[canonical.toLowerCase()]
      const expectedRate = profile ? Number(profile.monthly_amount) : newMember?.monthlyAmount
      if (!profile && !newMember) throw new Error(`No active member profile or new-member config for "${canonical}" (row ${row.row})`)
      if (!(expectedRate > 0)) throw new Error(`Missing monthly amount for "${canonical}"`)
      const periods = periodKeysFor(row)
      const shares = splitAmount(row.amount, periods.length)
      if (shares.some(share => share !== expectedRate)) {
        throw new Error(`Row ${row.row} (NO:${row.no}) ${row.nameRaw}: ${row.amount} over ${periods.length} month(s) gives ${shares.join('+')}, expected ${expectedRate} each for ${canonical}`)
      }
      const idSuffix = String(row.row).padStart(4, '0')
      return {
        ...row,
        canonical,
        memberId: profile?.id || null,
        isNew: !profile,
        rate: expectedRate,
        periods,
        shares,
        id: `imam-hadiya-row-${idSuffix}`,
        receiptNumber: `IMAM-HADIYA-ROW-${idSuffix}`,
      }
    })

    const plannedIds = planned.map(row => row.id)
    const existingResult = await client.query(
      `SELECT id, category_id::text AS category_id, to_char(date, 'YYYY-MM-DD') AS date,
              amount::text AS amount, member_id::text AS member_id, is_deleted
         FROM transactions
        WHERE id = ANY($1::text[])`,
      [plannedIds]
    )
    const existingById = new Map(existingResult.rows.map(row => [row.id, row]))
    for (const row of planned) {
      const existing = existingById.get(row.id)
      if (!existing) continue
      if (existing.is_deleted || existing.category_id !== category.id || existing.date !== row.date
          || Number(existing.amount) !== row.amount || !row.memberId || existing.member_id !== row.memberId) {
        throw new Error(`Existing planned transaction ${row.id} does not match workbook/member: ${JSON.stringify(existing)}`)
      }
    }
    const toInsert = planned.filter(row => !existingById.has(row.id))

    const newMemberNames = [...new Set(planned.filter(row => row.isNew).map(row => row.canonical))]
    for (const name of newMemberNames) {
      const anyProfile = await client.query(
        `SELECT id, full_name, role::text AS role, status::text AS status, is_deleted
           FROM profiles
          WHERE lower(full_name) = lower($1)`,
        [name]
      )
      if (anyProfile.rows.length) {
        throw new Error(`Profile "${name}" already exists but is not an active member: ${JSON.stringify(anyProfile.rows)}`)
      }
    }

    const existingTxResult = await client.query(
      `SELECT id, member_id::text AS member_id, to_char(date, 'YYYY-MM-DD') AS date, amount::text AS amount
         FROM transactions
        WHERE category_id = $1 AND is_deleted = false`,
      [category.id]
    )
    for (const row of toInsert) {
      if (!row.memberId) continue
      const conflict = existingTxResult.rows.find(tx =>
        tx.member_id === row.memberId && Number(tx.amount) === row.amount
        && daysBetween(tx.date, row.date) <= DATE_TOLERANCE_DAYS
      )
      if (conflict) throw new Error(`Existing transaction ${conflict.id} on ${conflict.date} for ${row.canonical} conflicts with row ${row.row} (${row.date}, ${row.amount})`)
    }

    const existingMemberIds = [...new Set(toInsert.map(row => row.memberId).filter(Boolean))]
    const duesResult = existingMemberIds.length
      ? await client.query(
        `SELECT member_id::text AS member_id, to_char(period, 'YYYY-MM') AS period,
                amount_due::text AS due, amount_paid::text AS paid, status::text AS status
           FROM monthly_dues
          WHERE member_id = ANY($1::uuid[])`,
        [existingMemberIds]
      )
      : { rows: [] }
    const dueByKey = new Map(duesResult.rows.map(row => [`${row.member_id}|${row.period}`, row]))
    for (const row of toInsert) {
      if (!row.memberId) continue
      for (const [index, period] of row.periods.entries()) {
        const due = dueByKey.get(`${row.memberId}|${period}`)
        if (!due) continue
        if (due.status === 'waived') throw new Error(`Row ${row.row} ${row.canonical} selects waived period ${period}`)
        const balance = Number(due.due) - Number(due.paid)
        if (balance <= 0) throw new Error(`Row ${row.row} ${row.canonical} period ${period} is already paid`)
        if (balance < row.shares[index]) throw new Error(`Row ${row.row} ${row.canonical} period ${period} balance ${balance} is less than share ${row.shares[index]}`)
      }
    }

    const planByDateMonth = new Map()
    for (const row of planned) addMonthTotal(planByDateMonth, row.date.slice(0, 7), row.amount)
    const allocationsByDueMonth = new Map()
    for (const row of planned) {
      for (const [index, period] of row.periods.entries()) {
        addMonthTotal(allocationsByDueMonth, period, row.shares[index])
      }
    }
    console.log(`Rows by payment month: ${[...planByDateMonth.entries()].sort().map(([month, value]) => `${month}=${value.count}/${value.total}`).join(', ')}`)
    console.log(`Allocations by due month: ${[...allocationsByDueMonth.entries()].sort().map(([month, value]) => `${month}=${value.count}/${value.total}`).join(', ')}`)
    console.log(`Existing planned: ${planned.length - toInsert.length}; to insert: ${toInsert.length} rows totaling ${toInsert.reduce((sum, row) => sum + row.amount, 0)}`)
    const newMemberInfo = new Map()
    for (const row of planned) {
      const configured = NEW_MEMBERS[row.canonical.toLowerCase()]
      if (!configured) continue
      if (!newMemberInfo.has(row.canonical)) newMemberInfo.set(row.canonical, { ...configured, periods: new Set() })
      for (const period of row.periods) newMemberInfo.get(row.canonical).periods.add(period)
    }
    console.log(`New members to create: ${newMemberNames.length ? newMemberNames.map(name => `${name} (${newMemberInfo.get(name).monthlyAmount}/mo; start ${[...newMemberInfo.get(name).periods].sort()[0]})`).join(', ') : 'none'}`)

    if (!APPLY) {
      console.log('Dry run only. Re-run with --apply to insert.')
      return
    }

    await client.query('BEGIN')
    try {
      for (const name of newMemberNames) {
        const resolved = await resolveMemberProfile(client, name)
        if (resolved.isNew) {
          const info = newMemberInfo.get(name)
          const firstPeriod = [...info.periods].sort()[0]
          await client.query(
            `UPDATE profiles
                SET monthly_amount = $1::numeric, joined_at = $2::date, updated_at = NOW()
              WHERE id = $3::uuid`,
            [info.monthlyAmount, `${firstPeriod}-01`, resolved.id]
          )
          console.log(`Created member: ${name} (${resolved.id}) monthly_amount=${info.monthlyAmount} joined_at=${firstPeriod}-01`)
        }
        for (const row of planned) {
          if (row.canonical === name) row.memberId = resolved.id
        }
      }
      for (const row of planned) {
        if (row.memberId) continue
        const profile = activeByName.get(row.canonical.toLowerCase())
        if (!profile) throw new Error(`No member id for ${row.canonical} (row ${row.row})`)
        row.memberId = profile.id
      }

      let inserted = 0
      let lastInserted = null
      for (const row of toInsert) {
        await client.query(
          `INSERT INTO transactions
             (id, date, category_id, amount, description, payment_method, status,
              entered_by, collector_id, receipt_number, donor_name, member_id, is_deleted)
           VALUES ($1, $2::date, $3::uuid, $4::numeric, $5, $6::payment_method, $7::transaction_status,
                   $8::uuid, $9::uuid, $10, NULL, $11::uuid, false)`,
          [
            row.id,
            row.date,
            category.id,
            row.amount,
            previous.description || DESCRIPTION_FALLBACK,
            previous.payment_method,
            previous.status,
            previous.entered_by,
            previous.collector_id,
            row.receiptNumber,
            row.memberId,
          ]
        )
        inserted += 1
        lastInserted = row
        await syncMonthlyDueForTransaction(client, row.id, row.periods.map(period => `${period}-01`), null, false)
      }
      console.log(`Inserted ${inserted} transactions and synced monthly dues allocations.${lastInserted ? ` Last: ${lastInserted.id} ${lastInserted.date} ${lastInserted.canonical} ${lastInserted.amount}` : ''}`)
      await verifyPlanned(client, category, planned, planByDateMonth, before, toInsert)
      await client.query('COMMIT')
      console.log('Committed.')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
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
