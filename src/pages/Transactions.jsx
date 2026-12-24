import React, { useState, useMemo } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell
} from 'recharts'
import ChartShell from '../components/ChartShell.jsx'
import TransactionRecords from '../components/TransactionRecords.jsx'
import TransactionFilters from '../components/TransactionFilters.jsx'
import CategorySummary from '../components/CategorySummary.jsx'
import Pagination from '../components/Pagination.jsx'
import { formatTaka, formatDate } from '../utils/formatters.js'
import { filterTransactions, computeSummary, getMonthDateRange } from '../utils/computations.js'
import { COLORS } from '../constants.js'

const PAGE_SIZE = 10

export default function Transactions({ rows, summary, categories }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('all')
  const [category, setCategory] = useState('all')
  const [month, setMonth] = useState('')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')
  const [currentPage, setCurrentPage] = useState(1)

  const monthRange = useMemo(() => getMonthDateRange(month), [month])
  const effectiveDateStart = monthRange?.from || dateStart
  const effectiveDateEnd = monthRange?.to || dateEnd

  const filtered = useMemo(() =>
    filterTransactions(rows, { search, type, category, dateStart: effectiveDateStart, dateEnd: effectiveDateEnd }),
    [rows, search, type, category, effectiveDateStart, effectiveDateEnd])

  // Default: when no date filter is set, show last 30 days in charts/stats
  const defaultDateStart = useMemo(() => {
    if (effectiveDateStart || effectiveDateEnd) return ''
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return d.toISOString().split('T')[0]
  }, [effectiveDateStart, effectiveDateEnd])

  const chartDateStart = effectiveDateStart || defaultDateStart
  const chartFiltered = useMemo(() =>
    filterTransactions(rows, { search, type, category, dateStart: chartDateStart, dateEnd: effectiveDateEnd }),
    [rows, search, type, category, chartDateStart, effectiveDateEnd])

  const paginated = useMemo(() =>
    filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage])

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)

  const chartSummary = useMemo(() => computeSummary(chartFiltered), [chartFiltered])
  const { stats, dailyData } = chartSummary
  const hasDailyData = Array.isArray(dailyData) && dailyData.length > 0

  const handleClear = () => {
    setSearch(''); setType('all'); setCategory('all'); setMonth(''); setDateStart(''); setDateEnd(''); setCurrentPage(1)
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <ChartShell title="Transaction Filters" subtitle="Search, filter, and browse complete financial records">
        <TransactionFilters
          search={search} onSearchChange={v => { setSearch(v); setCurrentPage(1) }}
          type={type} onTypeChange={v => { setType(v); setCurrentPage(1) }}
          category={category} onCategoryChange={v => { setCategory(v); setCurrentPage(1) }}
          categories={categories}
          month={month} onMonthChange={v => { setMonth(v); setDateStart(''); setDateEnd(''); setCurrentPage(1) }}
          dateStart={dateStart} onDateStartChange={v => { setDateStart(v); setCurrentPage(1) }}
          dateEnd={dateEnd} onDateEndChange={v => { setDateEnd(v); setCurrentPage(1) }}
        />
      </ChartShell>

      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
        <ChartShell title="Daily Activity Pattern" subtitle="Net flow per day">
          <ResponsiveContainer width="100%" height={250}>
            {hasDailyData ? (
              <BarChart data={dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--chart-tick)' }} tickFormatter={v => '৳' + (Math.abs(v) / 1000).toFixed(0) + 'k'} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid var(--c-border)', background: 'var(--tooltip-bg)', color: 'var(--c-ink)', boxShadow: 'var(--tooltip-shadow)' }} formatter={v => formatTaka(v)} cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }} />
                <Bar dataKey="net" radius={[6, 6, 0, 0]}>
                  {dailyData.map((entry, index) => (
                    <Cell key={`${entry.date}-${index}`} fill={entry.net >= 0 ? COLORS.income : COLORS.expense} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted-2)', fontSize: 14 }}>
                No activity has been recorded yet.
              </div>
            )}
          </ResponsiveContainer>
        </ChartShell>

        <ChartShell title="Summary Statistics" subtitle="Aggregated insights">
          <div style={{ display: 'grid', gap: 12 }}>
            {[
              { label: 'Highest Income', value: formatTaka(stats.highestIncome), color: COLORS.income },
              { label: 'Highest Expense', value: formatTaka(stats.highestExpense), color: COLORS.expense },
              { label: 'Average Transaction', value: formatTaka(stats.avgTransaction), color: COLORS.balance },
              { label: 'Date Range', value: stats.dateRange ? `${formatDate(stats.dateRange.start)} — ${formatDate(stats.dateRange.end)}` : 'N/A', color: COLORS.accent },
            ].map((s, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: i < 3 ? '1px solid var(--c-border)' : 'none' }}>
                <span style={{ color: 'var(--c-muted)', fontSize: 14 }}>{s.label}</span>
                <strong style={{ color: s.color, fontSize: 15 }}>{s.value}</strong>
              </div>
            ))}
          </div>
        </ChartShell>
      </div>

      <CategorySummary rows={filtered} selectedType={type} dateStart={effectiveDateStart} dateEnd={effectiveDateEnd} />

      <ChartShell title="Transaction Records" subtitle="Browse all transactions with pagination">
        <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--c-muted-2)', fontSize: 14 }}>Showing {filtered.length} records</span>
          <button onClick={handleClear} style={{ border: '1px solid var(--c-border-strong)', background: 'var(--c-surface)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', color: 'var(--c-muted)', fontWeight: 600, fontSize: 13 }}>
            Clear Filters
          </button>
        </div>

        <TransactionRecords rows={paginated} emptyText="No transactions match these filters." alwaysShowDetails className="transaction-records--compact" />

        <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
      </ChartShell>
    </div>
  )
}
