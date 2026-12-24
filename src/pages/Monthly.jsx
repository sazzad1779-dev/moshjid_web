import React, { useState, useEffect, useMemo } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  ComposedChart, Area, Line
} from 'recharts'
import ChartShell from '../components/ChartShell.jsx'
import MiniKpi from '../components/MiniKpi.jsx'
import TransactionRecords from '../components/TransactionRecords.jsx'
import StatusDot from '../components/StatusDot.jsx'
import ProgressBar from '../components/ProgressBar.jsx'
import FinanceFilters from '../components/FinanceFilters.jsx'
import { formatTaka, formatMonthLabel, formatDate, formatPercent } from '../utils/formatters.js'
import { toMonthKey, computeSummary, filterTransactions, getMonthDateRange } from '../utils/computations.js'
import { COLORS } from '../constants.js'

export default function Monthly({ rows, summary, categories = [] }) {
  const { monthlySummary } = summary
  const [selectedMonth, setSelectedMonth] = useState('')
  const [type, setType] = useState('all')
  const [category, setCategory] = useState('all')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')

  useEffect(() => {
    if (!monthlySummary.length) return
    if (!selectedMonth || !monthlySummary.some(m => m.month === selectedMonth)) {
      setSelectedMonth(monthlySummary[monthlySummary.length - 1].month)
    }
  }, [monthlySummary, selectedMonth])

  const sel = useMemo(() =>
    monthlySummary.find(m => m.month === selectedMonth) || monthlySummary[monthlySummary.length - 1] || { month: '', income: 0, expense: 0 },
    [monthlySummary, selectedMonth])

  const selTxns = useMemo(() =>
    filterTransactions(
      rows.filter(r => toMonthKey(r.date) === sel.month),
      { type, category, dateStart, dateEnd }
    ),
    [rows, sel, type, category, dateStart, dateEnd])

  const filteredSummary = useMemo(() => computeSummary(selTxns), [selTxns])
  const income = filteredSummary.totalIncome
  const expense = filteredSummary.totalExpense
  const catBreakdown = filteredSummary.categoryBreakdown
  const monthRange = useMemo(() => getMonthDateRange(sel.month), [sel.month])

  // ---- day-by-day comparison for selected month ----
  const dayByDay = useMemo(() => {
    const map = {}
    selTxns.forEach(r => {
      const dateValue = r.date
      const parsedDate = new Date(dateValue)
      const day = !Number.isNaN(parsedDate.getTime())
        ? parsedDate.getDate()
        : parseInt(String(dateValue), 10)

      const label = !Number.isNaN(parsedDate.getTime())
        ? `${parsedDate.getDate()}/${parsedDate.getMonth() + 1}`
        : `${day}/${String(dateValue) || ''}`

      if (!map[dateValue]) map[dateValue] = { date: dateValue, day, label, fullDate: formatDate(dateValue), income: 0, expense: 0 }
      map[dateValue][r.type] += r.amount
    })
    return Object.values(map).sort((a, b) => a.day - b.day)
  }, [selTxns])

  // ---- health metrics ----
  const budgetPct = income > 0 ? (expense / income) * 100 : 0
  const savingsTarget = income * 0.2
  const actualSavings = income - expense
  const savingsPct = savingsTarget > 0 ? (actualSavings / savingsTarget) * 100 : 0
  const burnRate = income > 0 ? (expense / income) : 0

  // ---- category donut-like mini bars ----
  const maxCat = Math.max(...catBreakdown.map(c => c.amount), 1)

  return (
    <div style={{ display: 'grid', gap: 20 }}>

      {/* ── Month selector + KPIs ── */}
      <ChartShell
        title="Monthly Finance Review"
        subtitle="Select a month, then filter by type, category, or date"
        action={
          <select
            className="month-select"
            value={sel.month}
            onChange={e => {
              setSelectedMonth(e.target.value)
              setDateStart('')
              setDateEnd('')
            }}
            style={{ border: '1px solid var(--c-border-strong)', borderRadius: 10, padding: '10px 14px', fontSize: 14, minWidth: 200, background: 'var(--c-surface)', color: 'var(--c-ink)', cursor: 'pointer' }}
          >
            {monthlySummary.map(m => (
              <option key={m.month} value={m.month}>{formatMonthLabel(m.month)}</option>
            ))}
          </select>
        }
      >
        <div style={{ marginBottom: 20 }}>
          <FinanceFilters
            type={type} onTypeChange={setType}
            category={category} onCategoryChange={setCategory}
            categories={categories}
            dateStart={dateStart} onDateStartChange={setDateStart}
            dateEnd={dateEnd} onDateEndChange={setDateEnd}
            minDate={monthRange?.from}
            maxDate={monthRange?.to}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
          <MiniKpi label="Income" value={formatTaka(income)} color={COLORS.income} />
          <MiniKpi label="Expense" value={formatTaka(expense)} color={COLORS.expense} />
          <MiniKpi label="Balance" value={formatTaka(income - expense)} color={income - expense >= 0 ? COLORS.balance : COLORS.expense} />
          <MiniKpi label="Transactions" value={selTxns.length} color={COLORS.accent} />
        </div>

        {/* ── Day-by-Day Comparison Chart ── */}
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-ink)', marginBottom: 10 }}>
          Day-by-Day Activity — {formatMonthLabel(sel.month)}
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={dayByDay}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} />
            <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickFormatter={v => '৳' + (v/1000).toFixed(0) + 'k'} />
            <Tooltip
              contentStyle={{ borderRadius: 12, border: '1px solid var(--c-border)', background: 'var(--tooltip-bg)', color: 'var(--c-ink)', boxShadow: 'var(--tooltip-shadow)' }}
              formatter={v => formatTaka(v)}
              labelFormatter={(label, payload) => `Date: ${payload?.[0]?.payload?.fullDate || label}`}
            />
            <Legend />
            <Bar dataKey="income" fill={COLORS.income} radius={[4, 4, 0, 0]} name="Income" barSize={16} />
            <Bar dataKey="expense" fill={COLORS.expense} radius={[4, 4, 0, 0]} name="Expense" barSize={16} />
            <Line type="monotone" dataKey="income" stroke={COLORS.income} strokeWidth={2} dot={false} name="Income Trend" />
          </ComposedChart>
        </ResponsiveContainer>

        {/* ── Category mini-bars (inventive, no table) ── */}
        <div style={{ marginTop: 24 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-ink)', marginBottom: 12 }}>
            Category Breakdown — {formatMonthLabel(sel.month)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
            {catBreakdown.map((c, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '10px 14px', background: 'var(--c-surface-2)', borderRadius: 10, border: '1px solid var(--c-border)'
              }}>
                <StatusDot type={c.type} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink-2)' }}>{c.category}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: c.type === 'income' ? COLORS.income : COLORS.expense }}>
                      {formatTaka(c.amount)}
                    </span>
                  </div>
                  <ProgressBar value={c.amount} max={maxCat} color={c.type === 'income' ? COLORS.income : COLORS.expense} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </ChartShell>

      {/* ── Row 2: Health Check (visual, no plain text) ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>

        <ChartShell title="Budget Health" subtitle="Expense vs Income ratio">
          <div style={{ display: 'grid', gap: 18 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13 }}>
                <span style={{ color: 'var(--c-muted)' }}>Budget Used</span>
                <span style={{ fontWeight: 700, color: budgetPct > 100 ? COLORS.expense : 'var(--c-ink-2)' }}>
                  {formatPercent(budgetPct)}
                </span>
              </div>
              <ProgressBar value={expense} max={income} color={budgetPct > 100 ? COLORS.expense : COLORS.income} />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13 }}>
                <span style={{ color: 'var(--c-muted)' }}>Savings Target (20%)</span>
                <span style={{ fontWeight: 700, color: savingsPct >= 100 ? COLORS.income : COLORS.warning }}>
                  {formatPercent(savingsPct)}
                </span>
              </div>
              <ProgressBar value={actualSavings} max={savingsTarget} color={actualSavings >= savingsTarget ? COLORS.income : COLORS.warning} />
            </div>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px',
              borderRadius: 10, background: burnRate <= 0.8 ? 'var(--tint-income)' : burnRate <= 1 ? 'var(--tint-warning)' : 'var(--tint-expense)'
            }}>
              <span style={{ fontSize: 22 }}>
                {burnRate <= 0.8 ? '✅' : burnRate <= 1 ? '⚠️' : '🚨'}
              </span>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-ink-2)' }}>
                  {burnRate <= 0.8 ? 'Healthy Budget' : burnRate <= 1 ? 'Tight Budget' : 'Over Budget'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--c-muted-2)', marginTop: 2 }}>
                  Burn rate: {formatPercent(burnRate * 100)}
                </div>
              </div>
            </div>
          </div>
        </ChartShell>

        <ChartShell title="Month Snapshot" subtitle="Quick numbers at a glance">
          <div style={{ display: 'grid', gap: 14 }}>
            {[
              { label: 'Income per Transaction', value: selTxns.filter(r => r.type === 'income').length ? formatTaka(income / selTxns.filter(r => r.type === 'income').length) : '৳0' },
              { label: 'Expense per Transaction', value: selTxns.filter(r => r.type === 'expense').length ? formatTaka(expense / selTxns.filter(r => r.type === 'expense').length) : '৳0' },
              { label: 'Largest Single Entry', value: formatTaka(selTxns.length ? Math.max(...selTxns.map(r => r.amount)) : 0) },
              { label: 'Active Categories', value: catBreakdown.length },
            ].map((item, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: i < 3 ? '1px solid var(--c-border)' : 'none' }}>
                <span style={{ color: 'var(--c-muted)', fontSize: 14 }}>{item.label}</span>
                <strong style={{ color: 'var(--c-ink)', fontSize: 15 }}>{item.value}</strong>
              </div>
            ))}
          </div>
        </ChartShell>

      </div>

      {/* ── Row 3: Transaction Table ── */}
      <ChartShell title={`Transactions — ${formatMonthLabel(sel.month)}`} subtitle="All entries for selected month">
        <TransactionRecords rows={selTxns} emptyText="No transactions found for this month." alwaysShowDetails className="transaction-records--compact" />
      </ChartShell>

    </div>
  )
}
