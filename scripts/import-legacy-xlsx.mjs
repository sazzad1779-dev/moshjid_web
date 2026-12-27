import 'dotenv/config'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import pg from 'pg'

const WORKBOOK = path.resolve(process.cwd(), 'xlsx', '_মধ্য বেপারীপাড়া মোহাম্মদিয়া  জামে মসজিদ.xlsx')
const APPLY = process.argv.includes('--apply')

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
  'জানু': 1, 'জানুয়ারি': 1, 'জানুয়ারী': 1,
  'ফেব': 2, 'ফেব্রুয়ারি': 2, 'ফেব্রুয়ারী': 2,
  'মার্চ': 3, 'এপ্রিল': 4, 'মে': 5, 'জুন': 6, 'জুলাই': 7,
  'আগ': 8, 'আগষ্ট': 8, 'আগস্ট': 8,
  'সেপ্ট': 9, 'সেপ্টেম্বর': 9, 'অক্টো': 10, 'অক্টোবর': 10, 'অক্ট': 10,
  'নভে': 11, 'নভেম্বর': 11, 'ডিসে': 12, 'ডিসেম্বর': 12,
}

const MEMBER_ALIASES = {
  'al amin bhai': 'Md. Al Amin',
  'jibon bhai': 'Md. Jibon',
  'juwel bhai': 'Md. Juwel',
  'kamal kaka': 'Md. Kamal',
  'keramot bhai': 'Md. Keramot Ali',
  'kobir bhai 10 month': 'Md. Kobir',
  'litton bhai july': 'Md. Litton',
  'mahdud alom bhai': 'Md. Mahmud Alom',
  'mahmud alom bhai': 'Md. Mahmud Alom',
  'md ahsan habib': 'Md. Ahsan Habib',
  'md alamin': 'Md. Al Amin',
  'md amin': 'Md. Amin',
  'md billal mia': 'Md. Billal Mia',
  'md ibrahim': 'Md. Ibrahim',
  'md jamal kazi': 'Md. Jamal Kazi',
  'md joshim': 'Md. Joshim',
  'md juwel bhai': 'Md. Juwel',
  'md kamal': 'Md. Kamal',
  'md kamrul hasan shimul': 'Md. Kamrul Hasan Shimul',
  'md keramot ali': 'Md. Keramot Ali',
  'md litton': 'Md. Litton',
  'md mahmud': 'Md. Mahmud Alom',
  'md mintu': 'Md. Mintu',
  'md mostofa vai': 'Md. Mostofa',
  'md mustafizur rahman shuvo': 'Md. Mustafizur Rahman Shuvo',
  'md osman': 'Md. Osman',
  'md roman bapary': 'Md. Roman Bapary',
  'md roxi': 'Md. Roxi',
  'md saidur rahman': 'Md. Saidur Rahman',
  'md sazzad': 'Md. Sazzad Hossain',
  'md sha-newaj': 'Md. Shah Newaj',
  'md shah alom': 'Md. Shah Alom',
  'md shamsul bapary': 'Md. Shamsul Bapary',
  'md shimul vai': 'Md. Kamrul Hasan Shimul',
  'md shofiul alom': 'Md. Shofiul Alom',
  'md shohidul': 'Md. Shohidul Islam',
  'md shohidul islam': 'Md. Shohidul Islam',
  'md shorif vai': 'Md. Shorif',
  'md sobhan': 'Md. Sobhan',
  'md sofiq bepary': 'Md. Shofiq Bepary',
  'md sohidul islam bhai': 'Md. Shohidul Islam',
  'md sukkur ali': 'Md. Sukkur Ali',
  'md sukkur bhai july': 'Md. Sukkur Ali',
  'md taijul islam': 'Md. Taijul Islam',
  'md yamin': 'Md. Yamin',
  'md yamin june': 'Md. Yamin',
  'md zakaria': 'Md. Zakaria',
  'monir khan june': 'Md. Monir Khan',
  'mostofa bhai': 'Md. Mostofa',
  'mustafizur rahman shuvo': 'Md. Mustafizur Rahman Shuvo',
  'omit': 'Md. Omit',
  'osman bhai': 'Md. Osman',
  'sazz..': 'Md. Sazzad Hossain',
  'shah newaj bhai': 'Md. Shah Newaj',
  'shah-alam': 'Md. Shah Alom',
  'shah-alom kaka': 'Md. Shah Alom',
  'shimul bhai': 'Md. Kamrul Hasan Shimul',
  'shofiq bhai': 'Md. Shofiq Bepary',
  'shorif bhai': 'Md. Shorif',
  'yamin bhai': 'Md. Yamin',
  'মো তানজিল ভাই': 'Md. Tanjil',
  'মো হারুন': 'Md. Harun',
  'মো: জসিম ভাই': 'Md. Joshim',
  'মো: তাইজুল ইসলাম': 'Md. Taijul Islam',
  'মো: সাজ্জাদ হোসেন': 'Md. Sazzad Hossain',
  'মো: সাহেদ ভাই': 'Md. Sahed',
  'মো: সোবাহান': 'Md. Sobhan',
  'শফিক বেপারী': 'Md. Shofiq Bepary',
}

const STAFF = {
  sazzad: { full_name: 'Sazzad', role: 'admin', email: 'sazzad1779@gmail.com' },
  sa: { full_name: 'Sazzad', role: 'admin', email: 'sazzad1779@gmail.com' },
  sazz: { full_name: 'Sazzad', role: 'admin', email: 'sazzad1779@gmail.com' },
  s: { full_name: 'Sazzad', role: 'admin', email: 'sazzad1779@gmail.com' },
  kamal: { full_name: 'Kamal', role: 'collector', email: null },
  shimul: { full_name: 'Shimul', role: 'collector', email: 'kamrulshimul88@gmail.com' },
  shofiq: { full_name: 'Shofiq', role: 'collector', email: null },
}

const CATEGORY_MAP = {
  'Imam Salary (ইমামের বেতন)': { income: 'Imam Hadiya', expense: 'Imam Salary' },
  'Friday Collection (জুমার দান)': { income: 'Friday Collection' },
  'Regular Donation (নিয়মিত দান)': { income: 'Regular Donation' },
  'Regular Donation (বাহিরের দানবাক্স)': { income: 'Regular Donation' },
  'Electricity Bill (বিদ্যুৎ বিল)': { income: 'Electricity Bill', expense: 'Electricity Bill' },
  'Maintenance (রক্ষণাবেক্ষণ)': { income: 'Maintenance', expense: 'Maintenance' },
}

const PAYMENT_METHODS = {
  'Cash (নগদ)': 'cash',
  'bKash (বিকাশ)': 'bkash',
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

function readTransactions() {
  const sharedXml = readZipText('xl/sharedStrings.xml')
  const sharedStrings = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(match =>
    decodeXml([...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(part => part[1]).join(''))
  )
  const workbookXml = readZipText('xl/workbook.xml')
  const sheetTag = workbookXml.match(/<sheet\b[^>]*name="transactions"[^>]*\/>/)
  if (!sheetTag) throw new Error('transactions sheet not found')
  const relId = sheetTag[0].match(/\br:id="([^"]+)"/)?.[1]
  if (!relId) throw new Error('transactions sheet relation not found')
  const relsXml = readZipText('xl/_rels/workbook.xml.rels')
  const relTag = relsXml.match(new RegExp(`<Relationship\\b[^>]*Id="${relId}"[^>]*/>`))
  if (!relTag) throw new Error('transactions sheet target not found')
  const target = relTag[0].match(/\bTarget="([^"]+)"/)?.[1]
  if (!target) throw new Error('transactions sheet target missing')
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  const sheetXml = readZipText(sheetPath)

  const rows = []
  for (const rowMatch of sheetXml.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number(rowMatch[1])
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
    if (rowNumber === 1 || !String(cells.A || '').trim()) continue
    rows.push({
      row: rowNumber,
      timestamp: cells.A || '',
      email: (cells.B || '').trim(),
      dateSerial: Number(cells.C),
      typeRaw: cells.D || '',
      categoryRaw: cells.E || '',
      descriptionRaw: cells.F || '',
      amount: Number(cells.G),
      methodRaw: cells.H || '',
      enteredByRaw: cells.I || '',
      notesRaw: cells.J || '',
      receiptPhotoRaw: cells.K || '',
    })
  }
  return rows
}

function serialToDate(serial) {
  const ms = Date.UTC(1899, 11, 30) + serial * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}

function serialToTimestamp(serial) {
  if (!Number.isFinite(serial)) return null
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial * 86400000)
  const date = new Date(ms)
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2100) return null
  return date.toISOString()
}

function normalizeType(raw) {
  if (/^income\b/i.test(raw)) return 'income'
  if (/^expense\b/i.test(raw)) return 'expense'
  throw new Error(`Unknown transaction type: ${raw}`)
}

function normalizeStaff(raw) {
  const key = raw.trim().toLowerCase()
  const staff = STAFF[key]
  if (!staff) throw new Error(`Unknown staff: ${raw}`)
  return staff
}

function mapCategory(type, raw) {
  const mapped = CATEGORY_MAP[raw]?.[type]
  if (!mapped) throw new Error(`Unknown category/type: ${type} / ${raw}`)
  return mapped
}

function normalizeMemberName(description, rowNumber) {
  const raw = description.split(/[\(（]/)[0].trim().replace(/\s+/g, ' ').toLowerCase()
  if (rowNumber === 142 && raw === 'md alamin') return 'Md. Alamin'
  if (rowNumber === 157 && raw === 'md alamin') return 'Md. Al Amin'
  const member = MEMBER_ALIASES[raw]
  if (!member) throw new Error(`Unknown member name on row ${rowNumber}: ${raw}`)
  return member
}

function normalizeDigits(value) {
  return value.replace(/[০-৯]/g, ch => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)))
}

function tokenToMonth(token) {
  const key = token.toLowerCase().replace(/[^a-z\u0980-\u09FF]/g, '')
  if (MONTHS[key]) return MONTHS[key]
  for (const [name, month] of Object.entries(MONTHS)) {
    if (key.startsWith(name) && key.length <= name.length + 1) return month
  }
  return null
}

function parsePeriodHint(description, txnDate) {
  const text = normalizeDigits(description.replace(/\bjseptember\b/gi, 'september').replace(/\s+/g, ' ').trim())
  if (/10\s*month/i.test(text)) return { kind: 'ambiguous', periods: [] }
  const paren = text.match(/[\(（]([^\)）]*)[\)）]/)
  const haystack = paren ? paren[1] : text
  const monthPattern = /(?:\b(?:september|sept|sep|october|oct|november|nov|december|dec|january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug)\b|জানুয়ারী|জানুয়ারি|জানু|ফেব্রুয়ারী|ফেব্রুয়ারি|ফেব্রু|মার্চ|এপ্রিল|জুলাই|আগষ্ট|আগস্ট|আগ|সেপ্টেম্বর|সেপ্ট|অক্টোবর|অক্টো|অক্ট|নভেম্বর|নভে|ডিসেম্বর|ডিসে|মে|জুন)/gi
  const matches = [...haystack.matchAll(monthPattern)]
    .map(match => ({ month: tokenToMonth(match[0]), index: match.index, length: match[0].length }))
    .filter(match => match.month)
  if (!matches.length) return { kind: 'none', periods: [] }
  const year = Number(txnDate.slice(0, 4))
  const months = []
  const first = matches[0]
  const last = matches[matches.length - 1]
  if (matches.length === 2) {
    const between = haystack.slice(first.index + first.length, matches[1].index)
      .replace(/\d+/g, '')
      .replace(/\s+/g, '')
      .toLowerCase()
    if (/^(?:-|–|—|~|to)$/.test(between)) {
      for (let month = first.month; month <= last.month; month += 1) months.push(month)
      if (months.length) return { kind: 'explicit', periods: months.map(month => monthKey(year, month)) }
    }
  }
  const unique = [...new Set(matches.map(match => match.month))].sort((a, b) => a - b)
  return { kind: 'explicit', periods: unique.map(month => monthKey(year, month)) }
}

function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`
}

function addMonths(key, delta) {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 + delta, 1))
  return monthKey(date.getUTCFullYear(), date.getUTCMonth() + 1)
}

function nextMonthKeys(fromKey, toKey) {
  const keys = []
  for (let key = fromKey; key <= toKey; key = addMonths(key, 1)) keys.push(key)
  return keys
}

function splitAmount(amount, count) {
  const totalCents = Math.round(amount * 100)
  return Array.from({ length: count }, (_, index) =>
    (Math.round(totalCents * (index + 1) / count) - Math.round(totalCents * index / count)) / 100
  )
}

function prepareTransactions(rawRows) {
  const rows = rawRows.map(raw => {
    const type = normalizeType(raw.typeRaw)
    const category = mapCategory(type, raw.categoryRaw)
    const staff = normalizeStaff(raw.enteredByRaw)
    const method = PAYMENT_METHODS[raw.methodRaw]
    if (!method) throw new Error(`Unknown payment method on row ${raw.row}: ${raw.methodRaw}`)
    if (!Number.isFinite(raw.amount) || raw.amount <= 0) throw new Error(`Invalid amount on row ${raw.row}`)
    if (!Number.isFinite(raw.dateSerial)) throw new Error(`Invalid date on row ${raw.row}`)
    const date = serialToDate(raw.dateSerial)
    if (raw.row === 191) {
      console.log(`Row 191 timestamp fallback: ${raw.timestamp}`)
    }
    const createdAt = serialToTimestamp(Number(raw.timestamp)) || `${date}T00:00:00.000Z`
    const parts = []
    const description = raw.descriptionRaw.trim()
    if (description) parts.push(description)
    const notes = raw.notesRaw.trim()
    if (notes) parts.push(`Note: ${notes}`)
    const receiptPhoto = raw.receiptPhotoRaw.trim()
    if (receiptPhoto) parts.push(`Receipt: ${receiptPhoto}`)
    return {
      id: `legacy-row-${String(raw.row).padStart(4, '0')}`,
      row: raw.row,
      date,
      createdAt,
      type,
      category,
      staff,
      method,
      amount: raw.amount,
      description: parts.length ? parts.join('\n') : null,
      receiptNumber: `LEGACY-ROW-${String(raw.row).padStart(4, '0')}`,
      memberName: type === 'income' && category === 'Imam Hadiya'
        ? normalizeMemberName(raw.descriptionRaw, raw.row)
        : null,
      periodHint: type === 'income' && category === 'Imam Hadiya'
        ? parsePeriodHint(raw.descriptionRaw, date)
        : null,
    }
  })
  return rows
}

function allocateDues(transactions) {
  const imamRows = transactions
    .filter(txn => txn.category === 'Imam Hadiya' && txn.type === 'income')
    .sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row)
  const members = new Map()
  const ensureMember = name => {
    if (!members.has(name)) members.set(name, { name, start: null, allocations: new Map(), records: [] })
    return members.get(name)
  }
  for (const txn of imamRows) {
    const member = ensureMember(txn.memberName)
    if (txn.periodHint.kind === 'explicit') {
      const start = txn.periodHint.periods[0]
      if (!member.start || start < member.start) member.start = start
    } else if (txn.periodHint.kind === 'none') {
      const prev = addMonths(txn.date.slice(0, 7), -1)
      if (!member.start || prev < member.start) member.start = prev
    }
  }
  for (const txn of imamRows) {
    const member = members.get(txn.memberName)
    const hint = txn.periodHint
    if (hint.kind === 'ambiguous') {
      txn.allocations = []
      txn.unresolved = true
      continue
    }
    if (hint.kind === 'explicit') {
      const shares = splitAmount(txn.amount, hint.periods.length)
      txn.allocations = hint.periods.map((period, index) => ({
        period,
        amount: shares[index],
        isAutomatic: false,
      }))
    } else {
      const prev = addMonths(txn.date.slice(0, 7), -1)
      const due = nextMonthKeys(member.start, prev).find(period => !(member.allocations.get(period) > 0))
      const period = due || prev
      txn.allocations = [{ period, amount: txn.amount, isAutomatic: true }]
      txn.adjustedToDue = due && due !== prev ? due : null
    }
    for (const allocation of txn.allocations) {
      member.allocations.set(allocation.period, (member.allocations.get(allocation.period) || 0) + allocation.amount)
      member.records.push({ ...allocation, txn })
    }
  }
  for (const member of members.values()) {
    member.periods = [...member.allocations.keys()].sort()
    const amounts = [...new Set(member.periods.map(period => member.allocations.get(period)))]
    member.monthlyAmount = amounts.length === 1 ? amounts[0] : null
    if (!member.monthlyAmount && amounts.length > 1) {
      throw new Error(`Inconsistent monthly allocation for ${member.name}: ${amounts.join(', ')}`)
    }
  }
  return { imamRows, members }
}

function validate(transactions, allocation) {
  const totalIncome = transactions.filter(txn => txn.type === 'income').reduce((sum, txn) => sum + txn.amount, 0)
  const totalExpense = transactions.filter(txn => txn.type === 'expense').reduce((sum, txn) => sum + txn.amount, 0)
  const imamTotal = transactions.filter(txn => txn.category === 'Imam Hadiya').reduce((sum, txn) => sum + txn.amount, 0)
  const allocated = transactions.reduce((sum, txn) => sum + (txn.allocations || []).reduce((sub, item) => sub + item.amount, 0), 0)
  const records = allocation.imamRows.reduce((sum, txn) => sum + (txn.allocations || []).length, 0)
  const unresolved = allocation.imamRows.filter(txn => txn.unresolved)
  const explicitRows = allocation.imamRows.filter(txn => txn.periodHint.kind === 'explicit').length
  const noHintRows = allocation.imamRows.filter(txn => txn.periodHint.kind === 'none').length
  const summary = {
    transactions: transactions.length,
    incomeRows: transactions.filter(txn => txn.type === 'income').length,
    expenseRows: transactions.filter(txn => txn.type === 'expense').length,
    totalIncome,
    totalExpense,
    imamRows: allocation.imamRows.length,
    imamTotal,
    explicitRows,
    noHintRows,
    ambiguousRows: unresolved.length,
    members: allocation.members.size,
    allocationRecords: records,
    allocated,
    unallocated: imamTotal - allocated,
  }
  console.log(JSON.stringify(summary, null, 2))
  for (const txn of unresolved) console.log(`Unresolved: ${txn.memberName} row ${txn.row} ${txn.amount}`)
  for (const txn of allocation.imamRows.filter(txn => txn.adjustedToDue)) {
    console.log(`Due-month adjustment: ${txn.memberName} row ${txn.row} -> ${txn.adjustedToDue} (previous month ${addMonths(txn.date.slice(0, 7), -1)})`)
  }
  const expected = { transactions: 222, totalIncome: 93564, totalExpense: 88271, imamRows: 81, imamTotal: 27850, explicitRows: 49, noHintRows: 31, ambiguousRows: 1, members: 41, allocationRecords: 111, allocated: 26850, unallocated: 1000 }
  for (const [key, value] of Object.entries(expected)) {
    if (summary[key] !== value) throw new Error(`Validation mismatch for ${key}: expected ${value}, got ${summary[key]}`)
  }
  return summary
}

function initialsForMemberCode(index) {
  return `LEGACY-M${String(index + 1).padStart(3, '0')}`
}

async function ensureCategory(client, name, type) {
  const existing = await client.query('SELECT id FROM transaction_categories WHERE name = $1 AND type = $2::transaction_type', [name, type])
  if (existing.rows[0]) return existing.rows[0].id
  const inserted = await client.query(
    'INSERT INTO transaction_categories (name, type, is_active) VALUES ($1, $2::transaction_type, true) RETURNING id',
    [name, type]
  )
  return inserted.rows[0].id
}

async function ensureStaff(client, staff) {
  const existing = await client.query(
    `SELECT id FROM profiles
      WHERE full_name = $1 AND role = $2::user_role AND COALESCE(is_deleted, false) = false
      ORDER BY created_at LIMIT 1`,
    [staff.full_name, staff.role]
  )
  if (existing.rows[0]) {
    if (staff.email) await client.query('UPDATE profiles SET email = COALESCE(email, $1), updated_at = NOW() WHERE id = $2', [staff.email, existing.rows[0].id])
    return existing.rows[0].id
  }
  const inserted = await client.query(
    `INSERT INTO profiles (full_name, email, role, status, approval_status)
     VALUES ($1, $2, $3::user_role, 'active', 'approved')
     RETURNING id`,
    [staff.full_name, staff.email, staff.role]
  )
  return inserted.rows[0].id
}

async function applyImport(client, transactions, allocation) {
  const usedStaff = new Map()
  for (const txn of transactions) {
    usedStaff.set(`${txn.staff.full_name}|${txn.staff.role}`, txn.staff)
  }
  const staffIds = new Map()
  for (const [key, staff] of usedStaff) {
    staffIds.set(key, await ensureStaff(client, staff))
  }

  const neededCategories = new Map()
  for (const txn of transactions) neededCategories.set(`${txn.category}|${txn.type}`, { name: txn.category, type: txn.type })
  const categoryIds = new Map()
  for (const [key, category] of neededCategories) {
    categoryIds.set(key, await ensureCategory(client, category.name, category.type))
  }

  const memberIds = new Map()
  const memberNames = [...allocation.members.keys()].sort((a, b) => a.localeCompare(b))
  for (let index = 0; index < memberNames.length; index += 1) {
    const name = memberNames[index]
    const member = allocation.members.get(name)
    const inserted = await client.query(
      `INSERT INTO profiles (member_code, full_name, role, status, approval_status, monthly_amount, joined_at)
       VALUES ($1, $2, 'member', 'active', 'approved', $3, $4)
       RETURNING id`,
      [initialsForMemberCode(index), name, member.monthlyAmount, `${member.periods[0] || '2026-08'}-01`]
    )
    member.id = inserted.rows[0].id
    member.memberCode = initialsForMemberCode(index)
    memberIds.set(name, member.id)
  }

  const dueIds = new Map()
  for (const member of allocation.members.values()) {
    for (const period of member.periods) {
      const amount = member.allocations.get(period)
      const due = member.monthlyAmount ?? amount
      const [year, month] = period.split('-').map(Number)
      const dueDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
      const status = amount >= due ? 'paid' : amount > 0 ? 'partial' : 'unpaid'
      const inserted = await client.query(
        `INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status, due_date)
         VALUES ($1, $2::date, $3, $4, $5::due_status, $6::date)
         RETURNING id`,
        [member.id, `${period}-01`, due, amount, status, dueDate]
      )
      dueIds.set(`${member.name}|${period}`, inserted.rows[0].id)
    }
  }

  for (const txn of transactions) {
    const staffKey = `${txn.staff.full_name}|${txn.staff.role}`
    const staffId = staffIds.get(staffKey)
    const categoryId = categoryIds.get(`${txn.category}|${txn.type}`)
    const memberId = txn.memberName ? memberIds.get(txn.memberName) : null
    const collectorId = txn.staff.role === 'collector' ? staffId : null
    await client.query(
      `INSERT INTO transactions
         (id, date, category_id, amount, description, payment_method, status,
          entered_by, collector_id, receipt_number, donor_name, member_id,
          monthly_due_id, approved_by, is_deleted, created_at, updated_at)
       VALUES ($1, $2::date, $3::uuid, $4, $5, $6::payment_method, 'confirmed'::transaction_status,
               $7::uuid, $8::uuid, $9, NULL, $10::uuid, NULL, NULL, false, $11::timestamptz, $11::timestamptz)`,
      [txn.id, txn.date, categoryId, txn.amount, txn.description, txn.method,
        staffId, collectorId, txn.receiptNumber, memberId, txn.createdAt]
    )
    for (const allocationItem of txn.allocations || []) {
      const dueId = dueIds.get(`${txn.memberName}|${allocationItem.period}`)
      await client.query(
        `INSERT INTO monthly_due_payments (transaction_id, monthly_due_id, amount_paid, is_automatic)
         VALUES ($1, $2::uuid, $3, $4)`,
        [txn.id, dueId, allocationItem.amount, allocationItem.isAutomatic]
      )
    }
  }
}

async function main() {
  const rawRows = readTransactions()
  console.log(`Read ${rawRows.length} source rows from workbook`)
  const transactions = prepareTransactions(rawRows)
  const allocation = allocateDues(transactions)
  const summary = validate(transactions, allocation)
  if (!APPLY) {
    console.log('Dry run only. Re-run with --apply to write to the database.')
    return
  }
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('BEGIN')
    await client.query("DELETE FROM monthly_due_payments WHERE transaction_id LIKE 'legacy-row-%'")
    await client.query("DELETE FROM transactions WHERE id LIKE 'legacy-row-%'")
    await client.query("DELETE FROM monthly_dues WHERE member_id IN (SELECT id FROM profiles WHERE member_code LIKE 'LEGACY-M%')")
    await client.query("DELETE FROM profiles WHERE member_code LIKE 'LEGACY-M%'")
    await applyImport(client, transactions, allocation)
    await client.query('COMMIT')
    console.log(`Imported ${summary.transactions} transactions, ${summary.members} members, ${summary.allocationRecords} due allocations.`)
    console.log(`Allocated dues: ${summary.allocated}; unallocated: ${summary.unallocated}`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
