import React from 'react'

const pad = n => String(n).padStart(2, '0')
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const pct = (part, whole) => whole > 0 ? Math.round(part / whole * 100) : 0
const CATEGORY_KEY = name => String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/hadiya$/, 'hadya').trim()
const noteLine = text => String(text || '').split('\n')[0].replace(/https?:\/\/\S+/g, '').trim()
const shortNote = text => { const line = noteLine(text); return line.length > 60 ? `${line.slice(0, 57)}…` : line }

export const REPORT_TEXT = {
  en: {
    locale: 'en-GB', numLocale: 'en-IN',
    mosque: 'Madhya Beparipara Jame Masjid', mosqueAlt: 'মধ্য বেপারীপাড়া মোহাম্মদিয়া জামে মসজিদ',
    title: 'Financial Report', generated: 'Generated', beginning: 'Beginning', today: 'Today', allRecords: 'All records',
    incomeOnly: 'income only', expenseOnly: 'expense only', categoryScope: 'category',
    empty: 'No transactions match this period and filter.',
    opening: 'Opening balance', income: 'Total income', expense: 'Total expense', surplus: 'Surplus', deficit: 'Deficit', closing: 'Closing balance',
    incomeByCat: 'Income by category', expenseByCat: 'Expense by category', byCategory: 'Income & expense by category',
    category: 'Category', entries: 'Entries', amount: 'Amount', total: 'Total', surplusDeficit: 'Surplus / Deficit',
    monthly: 'Monthly income & expense', yearly: 'Yearly income & expense', month: 'Month', year: 'Year', inc: 'Income', exp: 'Expense', net: 'Net', balance: 'Balance',
    keyFacts: 'Key facts', largestExpenses: 'Largest expenses', topContributors: 'Top contributors',
    preparedBy: 'Prepared by', checkedBy: 'Checked by', currency: 'All amounts in Bangladeshi Taka (৳).',
    txTitle: 'Full transaction list', txCount: n => `${n} transactions`, txDate: 'Date', txDescription: 'Description', txCategory: 'Category', txType: 'Type', txAmount: 'Amount',
    txReceipt: 'Receipt', txIncome: 'Income', txExpense: 'Expense', txOther: 'Other',
    kpi: { entries: n => `${n} entries`, categories: n => `${n} categories`, avg: v => `avg ${v} per entry`, highest: v => `highest ${v}` },
    summary: ({ inc, exp, used, net, topIn, topInPct, topOut, topOutPct, from, to, incEntries, incCats, expEntries, expCats }) => <>
      In this period the mosque received <b>{inc}</b> and spent <b>{exp}</b>{used && <>, so <b>{used}</b> of income was used</>}.
      {' '}There were <b>{incEntries}</b> income entries across <b>{incCats}</b> categories and <b>{expEntries}</b> expense entries across <b>{expCats}</b> categories.
      {' '}{net.positive ? <>Income was higher than spending by <b>{net.value}</b>.</> : <>Spending was higher than income by <b>{net.value}</b>.</>}
      {topIn && <> The largest source of income was <b>{topIn}</b> ({topInPct}).</>}
      {topOut && <> The largest expense was <b>{topOut}</b> ({topOutPct}).</>}
      {from && <> The balance moved from <b>{from}</b> to <b>{to}</b>.</>}
    </>,
    incomeSummary: ({ inc, entries, cats, avg, topIn, topInPct }) => <>
      In this period the mosque received <b>{inc}</b> from <b>{entries}</b> entries across <b>{cats}</b> categories, averaging <b>{avg}</b> per entry.
      {topIn && <> The largest source of income was <b>{topIn}</b> ({topInPct}).</>}
    </>,
    expenseSummary: ({ exp, entries, cats, avg, topOut, topOutPct }) => <>
      In this period the mosque spent <b>{exp}</b> across <b>{entries}</b> entries and <b>{cats}</b> categories, averaging <b>{avg}</b> per entry.
      {topOut && <> The largest expense was <b>{topOut}</b> ({topOutPct}).</>}
    </>,
    facts: {
      average: (unit, i, e) => <>Average per {unit}: income <b>{i}</b>, expense <b>{e}</b>.</>,
      averageIncome: (unit, i) => <>Average income per {unit}: <b>{i}</b>.</>,
      averageExpense: (unit, e) => <>Average expense per {unit}: <b>{e}</b>.</>,
      bestIncome: (unit, p, v) => <>Highest income {unit}: <b>{p}</b> ({v}).</>,
      bestExpense: (unit, p, v) => <>Highest expense {unit}: <b>{p}</b> ({v}).</>,
      deficit: (unit, d, n) => d ? <>Spending exceeded income in <b>{d}</b> of {n} {unit}s.</> : <>Income covered spending in every {unit}.</>,
      people: c => <><b>{c}</b> named contributors gave during this period.</>,
    },
    fullSummary: ({ collected, spent, remaining, netPositive, incEntries, incCats, expEntries, expCats, avgInc, avgExp, unit, bestIncPeriod, bestInc, bestExpPeriod, bestExp, periodCount, deficitCount, hasDeficits, deficitList, imamDeficit, maintDeficit }) => <>
      Alhamdulillah, with your support <b>{collected}</b> was collected during this period. After spending <b>{spent}</b> on mosque operations, {netPositive ? <><b>{remaining}</b> remains</> : <>there is a deficit of <b>{remaining}</b></>}. There were <b>{incEntries}</b> income entries (<b>{incCats}</b> categories) and <b>{expEntries}</b> expense entries (<b>{expCats}</b> categories).
      {' '}The average {unit}ly income was <b>{avgInc}</b> and average expense <b>{avgExp}</b>. The highest income was {bestIncPeriod} (<b>{bestInc}</b>) and the highest expense {bestExpPeriod} (<b>{bestExp}</b>). {hasDeficits ? <>Of the {periodCount} {unit}s, spending exceeded income in {deficitCount} {unit}s ({deficitList}).</> : <>Income covered spending in every {unit}.</>}
      {' '}{(imamDeficit || maintDeficit) && <>{imamDeficit && <>The <b>{imamDeficit}</b> deficit in the Imam Hadiya category was covered from Magrib donation</>}{imamDeficit && maintDeficit && <> and </>}{maintDeficit && <>{imamDeficit ? 'the' : 'The'} <b>{maintDeficit}</b> deficit in the Maintenance category was covered from Friday collection and the outside donation box</>}.</>}
    </>,
    unit: { month: 'month', year: 'year' },
  },
  bn: {
    locale: 'bn-BD', numLocale: 'bn-BD',
    mosque: 'মধ্য বেপারীপাড়া মোহাম্মদিয়া জামে মসজিদ', mosqueAlt: 'Madhya Beparipara Jame Masjid',
    title: 'আর্থিক প্রতিবেদন', generated: 'প্রস্তুতের তারিখ', beginning: 'শুরু', today: 'আজ', allRecords: 'সকল হিসাব',
    incomeOnly: 'শুধু আয়', expenseOnly: 'শুধু ব্যয়', categoryScope: 'খাত',
    empty: 'এই সময় ও ফিল্টারে কোনো লেনদেন পাওয়া যায়নি।',
    opening: 'প্রারম্ভিক জের', income: 'মোট আয়', expense: 'মোট ব্যয়', surplus: 'উদ্বৃত্ত', deficit: 'ঘাটতি', closing: 'সমাপনী জের',
    incomeByCat: 'খাতভিত্তিক আয়', expenseByCat: 'খাতভিত্তিক ব্যয়', byCategory: 'খাতভিত্তিক আয় ও ব্যয়',
    category: 'খাত', entries: 'লেনদেন', amount: 'পরিমাণ', total: 'মোট', surplusDeficit: 'উদ্বৃত্ত/ঘাটতি',
    monthly: 'মাসিক আয়-ব্যয়', yearly: 'বার্ষিক আয়-ব্যয়', month: 'মাস', year: 'বছর', inc: 'আয়', exp: 'ব্যয়', net: 'নিট', balance: 'জের',
    keyFacts: 'মূল তথ্য', largestExpenses: 'সবচেয়ে বড় ব্যয়', topContributors: 'শীর্ষ দাতা',
    preparedBy: 'প্রস্তুতকারী', checkedBy: 'যাচাইকারী', currency: 'সকল অংক বাংলাদেশি টাকায় (৳)।',
    txTitle: 'সকল লেনদেনের তালিকা', txCount: n => `${n}টি লেনদেন`, txDate: 'তারিখ', txDescription: 'বিবরণ', txCategory: 'খাত', txType: 'ধরন', txAmount: 'পরিমাণ',
    txReceipt: 'রশিদ', txIncome: 'আয়', txExpense: 'ব্যয়', txOther: 'অন্যান্য',
    kpi: { entries: n => `${n}টি লেনদেন`, categories: n => `${n}টি খাত`, avg: v => `লেনদেনপ্রতি গড় ${v}`, highest: v => `সবচেয়ে বেশি ${v}` },
    summary: ({ inc, exp, used, net, topIn, topInPct, topOut, topOutPct, from, to, incEntries, incCats, expEntries, expCats }) => <>
      এই সময়ে মসজিদের মোট আয় <b>{inc}</b> এবং মোট ব্যয় <b>{exp}</b>{used && <>, অর্থাৎ আয়ের <b>{used}</b> ব্যয় হয়েছে</>}।
      {' '}এর মধ্যে <b>{incEntries}</b>টি আয়ের লেনদেন (<b>{incCats}</b>টি খাত) ও <b>{expEntries}</b>টি ব্যয়ের লেনদেন (<b>{expCats}</b>টি খাত) হয়েছে।
      {' '}{net.positive ? <>আয় ব্যয়ের চেয়ে <b>{net.value}</b> বেশি।</> : <>ব্যয় আয়ের চেয়ে <b>{net.value}</b> বেশি।</>}
      {topIn && <> আয়ের সবচেয়ে বড় খাত <b>{topIn}</b> ({topInPct})।</>}
      {topOut && <> ব্যয়ের সবচেয়ে বড় খাত <b>{topOut}</b> ({topOutPct})।</>}
      {from && <> তহবিলের জের <b>{from}</b> থেকে <b>{to}</b> হয়েছে।</>}
    </>,
    incomeSummary: ({ inc, entries, cats, avg, topIn, topInPct }) => <>
      এই সময়ে মসজিদে মোট <b>{inc}</b> আয় হয়েছে, <b>{entries}</b>টি লেনদেন ও <b>{cats}</b>টি খাত থেকে; লেনদেনপ্রতি গড় <b>{avg}</b>।
      {topIn && <> সবচেয়ে বেশি আয়ের খাত <b>{topIn}</b> ({topInPct})।</>}
    </>,
    expenseSummary: ({ exp, entries, cats, avg, topOut, topOutPct }) => <>
      এই সময়ে মসজিদে মোট <b>{exp}</b> ব্যয় হয়েছে, <b>{entries}</b>টি লেনদেন ও <b>{cats}</b>টি খাত মিলিয়ে; লেনদেনপ্রতি গড় <b>{avg}</b>।
      {topOut && <> সবচেয়ে বেশি ব্যয়ের খাত <b>{topOut}</b> ({topOutPct})।</>}
    </>,
    facts: {
      average: (unit, i, e) => <>প্রতি {unit} গড় আয় <b>{i}</b>, গড় ব্যয় <b>{e}</b>।</>,
      averageIncome: (unit, i) => <>প্রতি {unit} গড় আয় <b>{i}</b>।</>,
      averageExpense: (unit, e) => <>প্রতি {unit} গড় ব্যয় <b>{e}</b>।</>,
      bestIncome: (unit, p, v) => <>সবচেয়ে বেশি আয়ের {unit}: <b>{p}</b> ({v})।</>,
      bestExpense: (unit, p, v) => <>সবচেয়ে বেশি ব্যয়ের {unit}: <b>{p}</b> ({v})।</>,
      deficit: (unit, d, n) => d ? <>{n} {unit}ের মধ্যে <b>{d}</b> {unit}ে ব্যয় আয়ের চেয়ে বেশি ছিল।</> : <>প্রতি {unit}ে আয় দিয়ে ব্যয় মেটানো গেছে।</>,
      people: c => <>এই সময়ে <b>{c}</b> জন দাতা দান করেছেন।</>,
    },
    fullSummary: ({ collected, spent, remaining, netPositive, incEntries, incCats, expEntries, expCats, avgInc, avgExp, unit, bestIncPeriod, bestInc, bestExpPeriod, bestExp, periodCount, deficitCount, hasDeficits, deficitList, imamDeficit, maintDeficit }) => <>
      আলহামদুলিল্লাহ, আপনাদের সহযোগিতায় এই সময়ে <b>{collected}</b> সংগ্রহ হয়েছে। মসজিদ পরিচালনায় <b>{spent}</b> ব্যয়ের পর {netPositive ? <>হাতে আছে <b>{remaining}</b></> : <>ঘাটতি <b>{remaining}</b></>}। এর মধ্যে <b>{incEntries}</b>টি আয়ের লেনদেন (<b>{incCats}</b>টি খাত) ও <b>{expEntries}</b>টি ব্যয়ের লেনদেন (<b>{expCats}</b>টি খাত) হয়েছে।
      {' '}প্রতি {unit}ে গড় আয় <b>{avgInc}</b> এবং গড় ব্যয় <b>{avgExp}</b>। সর্বোচ্চ আয় {bestIncPeriod} (<b>{bestInc}</b>) এবং সর্বোচ্চ ব্যয় {bestExpPeriod} (<b>{bestExp}</b>)। {hasDeficits ? <>{periodCount} {unit}ের মধ্যে {deficitCount} {unit}ে ({deficitList}) ব্যয় আয়ের চেয়ে বেশি ছিল।</> : <>প্রতি {unit}ে আয় দিয়ে ব্যয় মেটানো গেছে।</>}
      {' '}{(imamDeficit || maintDeficit) && <>{imamDeficit && <>ইমাম হাদিয়া খাতের <b>{imamDeficit}</b> ঘাটতি মাগরিবের দান থেকে</>}{imamDeficit && maintDeficit && <> এবং </>}{maintDeficit && <>রক্ষণাবেক্ষণ খাতের <b>{maintDeficit}</b> ঘাটতি জুমার কালেকশন ও বাইরের দানবাক্সের অর্থ থেকে</>}{' '}পূরণ করা হয়েছে।</>}
    </>,
    unit: { month: 'মাস', year: 'বছর' },
  },
}

export function buildCategoryRows(income, expense, grouped) {
  const sections = [
    { key: 'imam', category: 'Imam Hadiya' },
    { key: 'maintenance', category: 'Maintenance' },
  ]
  const groupOf = name => {
    if (!grouped) return null
    const key = CATEGORY_KEY(name)
    if (key === 'imam hadya' || key === 'imam salary') return 'imam'
    if (key === 'maintenance') return 'maintenance'
    return null
  }
  const groupedRows = new Map(sections.map(section => [section.key, { ...section, income: 0, expense: 0, sources: new Map() }]))
  const otherRows = new Map()
  const add = (row, type) => {
    const group = groupOf(row.category)
    const key = CATEGORY_KEY(row.category) || row.category
    if (group) {
      const target = groupedRows.get(group)
      target[type] += row.amount
      if (!target.sources.has(key)) target.sources.set(key, { key, category: row.category, income: 0, expense: 0 })
      target.sources.get(key)[type] += row.amount
      return
    }
    const rowKey = grouped ? key : `${type}:${key}`
    if (!otherRows.has(rowKey)) otherRows.set(rowKey, { key: rowKey, category: row.category, income: 0, expense: 0 })
    otherRows.get(rowKey)[type] += row.amount
  }
  income.forEach(row => add(row, 'income'))
  expense.forEach(row => add(row, 'expense'))
  const rows = []
  if (grouped) {
    for (const section of sections) {
      const group = groupedRows.get(section.key)
      if (!group.income && !group.expense) continue
      rows.push({ key: `group:${group.key}`, category: group.category, income: group.income, expense: group.expense })
      const children = [...group.sources.values()]
        .sort((a, b) => (b.income + b.expense) - (a.income + a.expense))
        .filter(child => !(group.sources.size === 1 && child.category.trim().toLowerCase() === group.category.trim().toLowerCase()))
      for (const child of children) rows.push({ ...child, key: `child:${group.key}:${child.key}`, subrow: true })
    }
  }
  const others = [...otherRows.values()].sort((a, b) => (b.income + b.expense) - (a.income + a.expense))
  return [...rows, ...others]
}

export function buildReportModel(data, filters, lang) {
  const t = REPORT_TEXT[lang] || REPORT_TEXT.en
  const num = n => Math.round(n).toLocaleString(t.numLocale)
  const money = n => `${n < 0 ? '-' : ''}৳${num(Math.abs(n))}`
  const percent = n => `${num(n)}%`
  const date = value => { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(t.locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) }
  const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString(t.locale, { month: 'long', year: 'numeric' }) }
  const monthName = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString(t.locale, { month: 'long' }) }

  const income = data.categories.filter(c => c.type === 'income')
  const expense = data.categories.filter(c => c.type === 'expense')
  const totalIncome = income.reduce((s, c) => s + c.amount, 0)
  const totalExpense = expense.reduce((s, c) => s + c.amount, 0)
  const net = totalIncome - totalExpense
  const incomeEntries = income.reduce((s, c) => s + c.count, 0)
  const expenseEntries = expense.reduce((s, c) => s + c.count, 0)
  const incomeAvg = incomeEntries ? totalIncome / incomeEntries : 0
  const expenseAvg = expenseEntries ? totalExpense / expenseEntries : 0
  const incomeLargest = Math.max(0, ...income.map(c => c.largest || 0))
  const expenseLargest = Math.max(0, ...expense.map(c => c.largest || 0))
  const both = filters.type === 'all'
  const showIncome = filters.type !== 'expense'
  const showExpense = filters.type !== 'income'
  const unfiltered = both && filters.category === 'all'
  const showBalance = unfiltered && !!filters.from
  const closing = data.openingBalance + net
  const normalized = name => name.trim().toLowerCase().replace(/hadiya$/, 'hadya')
  const sumCategory = (rows, matcher) => rows.filter(c => matcher(c.category)).reduce((s, c) => s + c.amount, 0)
  const imamIncome = sumCategory(income, name => normalized(name) === 'imam hadya')
  const imamExpense = sumCategory(expense, name => normalized(name) === 'imam hadya' || name.trim().toLowerCase() === 'imam salary')
  const maintenanceIncome = sumCategory(income, name => name.trim().toLowerCase() === 'maintenance')
  const maintenanceExpense = sumCategory(expense, name => name.trim().toLowerCase() === 'maintenance')
  const imamShortfall = Math.max(0, imamExpense - imamIncome)
  const maintenanceShortfall = Math.max(0, maintenanceExpense - maintenanceIncome)

  const byYear = data.months.length > 24
  const periods = byYear
    ? Object.values(data.months.reduce((acc, m) => {
      const y = m.month.slice(0, 4)
      acc[y] ||= { month: y, income: 0, expense: 0, count: 0 }
      acc[y].income += m.income; acc[y].expense += m.expense; acc[y].count += m.count
      return acc
    }, {}))
    : data.months
  const periodLabel = p => byYear ? Number(p.month).toLocaleString(t.numLocale, { useGrouping: false }) : monthLabel(p.month)
  const periodName = p => byYear ? Number(p.month).toLocaleString(t.numLocale, { useGrouping: false }) : monthName(p.month)
  const periodLocative = p => {
    if (byYear) return lang === 'bn' ? `${periodName(p)} সালে` : `in ${periodName(p)}`
    const [, m] = p.month.split('-').map(Number)
    if (lang === 'bn') {
      const name = monthName(p.month)
      if (m === 5) return `${name} মাসে`
      if (m === 7) return `${name}য়ে`
      if (m === 1 || m === 2) return `${name}তে`
      return `${name}ে`
    }
    return `in ${monthName(p.month)}`
  }
  const maxPeriod = Math.max(1, ...periods.map(p => Math.max(p.income, p.expense)))
  const bestIncome = periods.reduce((a, b) => (b.income > (a?.income ?? -1) ? b : a), null)
  const bestExpense = periods.reduce((a, b) => (b.expense > (a?.expense ?? -1) ? b : a), null)
  const deficitPeriodList = periods.filter(p => p.expense > p.income)
  const joinList = items => items.length > 1
    ? `${items.slice(0, -1).join(', ')} ${lang === 'bn' ? 'ও' : 'and'} ${items[items.length - 1]}`
    : items[0] || ''
  const unit = t.unit[byYear ? 'year' : 'month']

  const rangeText = filters.from || filters.to
    ? `${filters.from ? date(filters.from) : t.beginning} – ${filters.to ? date(filters.to) : t.today}`
    : `${t.allRecords}${data.firstDate ? ` (${date(data.firstDate)} – ${date(data.lastDate)})` : ''}`
  const scope = [filters.type === 'income' && t.incomeOnly, filters.type === 'expense' && t.expenseOnly, filters.category !== 'all' && `${t.categoryScope}: ${filters.category}`].filter(Boolean).join(' · ')

  const details = rows => [
    t.kpi.entries(num(rows.entries)),
    t.kpi.categories(num(rows.categories)),
    t.kpi.avg(money(rows.avg)),
    t.kpi.highest(money(rows.largest)),
  ].join(' · ')
  const incomeNote = both
    ? t.kpi.entries(num(incomeEntries))
    : details({ entries: incomeEntries, categories: income.length, avg: incomeAvg, largest: incomeLargest })
  const expenseNote = both
    ? t.kpi.entries(num(expenseEntries))
    : details({ entries: expenseEntries, categories: expense.length, avg: expenseAvg, largest: expenseLargest })
  const topIn = income[0]
  const topOut = expense[0]

  const summaryNode = unfiltered
    ? t.fullSummary({
      collected: money(totalIncome),
      spent: money(totalExpense),
      remaining: money(Math.abs(net)),
      netPositive: net >= 0,
      incEntries: num(incomeEntries),
      incCats: num(income.length),
      expEntries: num(expenseEntries),
      expCats: num(expense.length),
      avgInc: money(periods.length ? totalIncome / periods.length : 0),
      avgExp: money(periods.length ? totalExpense / periods.length : 0),
      unit,
      bestIncPeriod: bestIncome ? periodLocative(bestIncome) : '',
      bestInc: money(bestIncome?.income || 0),
      bestExpPeriod: bestExpense ? periodLocative(bestExpense) : '',
      bestExp: money(bestExpense?.expense || 0),
      periodCount: num(periods.length),
      deficitCount: num(deficitPeriodList.length),
      hasDeficits: deficitPeriodList.length > 0,
      deficitList: joinList(deficitPeriodList.map(periodName)),
      imamDeficit: imamShortfall > 0 ? money(imamShortfall) : null,
      maintDeficit: maintenanceShortfall > 0 ? money(maintenanceShortfall) : null,
    })
    : filters.type === 'income'
      ? t.incomeSummary({
        inc: money(totalIncome),
        entries: num(incomeEntries),
        cats: num(income.length),
        avg: money(incomeAvg),
        topIn: topIn?.category, topInPct: topIn && percent(pct(topIn.amount, totalIncome)),
      })
      : filters.type === 'expense'
        ? t.expenseSummary({
          exp: money(totalExpense),
          entries: num(expenseEntries),
          cats: num(expense.length),
          avg: money(expenseAvg),
          topOut: topOut?.category, topOutPct: topOut && percent(pct(topOut.amount, totalExpense)),
        })
        : t.summary({
          inc: money(totalIncome),
          exp: money(totalExpense),
          used: totalIncome > 0 && totalExpense > 0 ? percent(pct(totalExpense, totalIncome)) : null,
          net: { positive: net >= 0, value: money(Math.abs(net)) },
          topIn: topIn?.category, topInPct: topIn && percent(pct(topIn.amount, totalIncome)),
          topOut: topOut?.category, topOutPct: topOut && percent(pct(topOut.amount, totalExpense)),
          from: showBalance ? money(data.openingBalance) : null, to: money(closing),
          incEntries: num(incomeEntries), incCats: num(income.length),
          expEntries: num(expenseEntries), expCats: num(expense.length),
        })

  const kpis = []
  if (showBalance) kpis.push({ key: 'opening', label: t.opening, value: money(data.openingBalance), tone: '' })
  if (showIncome) kpis.push({ key: 'income', label: t.income, value: money(totalIncome), tone: 'in', note: incomeNote })
  if (showExpense) kpis.push({ key: 'expense', label: t.expense, value: money(totalExpense), tone: 'out', note: expenseNote })
  if (both) kpis.push({ key: 'net', label: net >= 0 ? t.surplus : t.deficit, value: money(net), tone: net >= 0 ? 'in' : 'out' })
  if (showBalance) kpis.push({ key: 'closing', label: t.closing, value: money(closing), tone: '' })

  const facts = []
  if (periods.length > 0) {
    facts.push(both
      ? t.facts.average(unit, money(totalIncome / periods.length), money(totalExpense / periods.length))
      : showIncome
        ? t.facts.averageIncome(unit, money(totalIncome / periods.length))
        : t.facts.averageExpense(unit, money(totalExpense / periods.length)))
  }
  if (showIncome && bestIncome?.income > 0) facts.push(t.facts.bestIncome(unit, periodLabel(bestIncome), money(bestIncome.income)))
  if (showExpense && bestExpense?.expense > 0) facts.push(t.facts.bestExpense(unit, periodLabel(bestExpense), money(bestExpense.expense)))
  if (unfiltered && periods.length > 1) facts.push(t.facts.deficit(unit, deficitPeriodList.length && num(deficitPeriodList.length), num(periods.length)))
  if (showIncome) facts.push(t.facts.people(num(data.contributorCount)))

  let running = data.openingBalance
  const periodRows = periods.map(p => {
    running += p.income - p.expense
    return { month: p.month, label: periodLabel(p), income: p.income, expense: p.expense, count: p.count, net: p.income - p.expense, balance: running }
  })

  const transactions = Array.isArray(data.transactions)
    ? data.transactions.map(tx => ({
      ...tx,
      dateLabel: date(tx.date),
      description: noteLine(tx.description) || tx.description || '',
      typeLabel: tx.type === 'income' ? t.txIncome : tx.type === 'expense' ? t.txExpense : t.txOther,
    }))
    : []

  return {
    t, num, money, percent, date, shortNote,
    income, expense, totalIncome, totalExpense, net,
    incomeEntries, expenseEntries, incomeAvg, expenseAvg, incomeLargest, expenseLargest,
    both, showIncome, showExpense, unfiltered, showBalance, closing,
    byYear, periods, periodRows, periodLabel, periodName, periodLocative, maxPeriod, bestIncome, bestExpense, deficitPeriodList, unit,
    rangeText, scope, summaryNode, kpis, facts,
    categoryRows: buildCategoryRows(income, expense, filters.category === 'all'),
    generatedDate: date(isoDate(new Date())),
    transactions,
  }
}
