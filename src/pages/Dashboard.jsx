import { ArrowDownLeft, ArrowUpRight, List, Tags, Wallet } from 'lucide-react'
import React, { useMemo, useState } from 'react'
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  ComposedChart, Area, Line, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis
} from 'recharts'
import Kpi from '../components/Kpi.jsx'
import ChartShell from '../components/ChartShell.jsx'
import TableShell from '../components/TableShell.jsx'
import StatusDot from '../components/StatusDot.jsx'
import ProgressBar from '../components/ProgressBar.jsx'
import FinanceFilters from '../components/FinanceFilters.jsx'
import { formatTaka, formatPercent } from '../utils/formatters.js'
import { computeSummary, filterTransactions } from '../utils/computations.js'
import { COLORS } from '../constants.js'

const PALETTE = COLORS.palette

export default function Dashboard({ rows, categories = [] }) {
  const [type, setType] = useState('all')
  const [category, setCategory] = useState('all')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')

  const filteredRows = useMemo(() =>
    filterTransactions(rows, { type, category, dateStart, dateEnd }),
    [rows, type, category, dateStart, dateEnd])

  const filteredSummary = useMemo(() => computeSummary(filteredRows), [filteredRows])
  const { totalIncome, totalExpense, balance, categoryBreakdown, monthlySummary } = filteredSummary

  // ---- derived data ----
  const expenseByCat = useMemo(() =>
    categoryBreakdown.filter(c => c.type === 'expense').sort((a, b) => b.amount - a.amount),
    [categoryBreakdown])

  const incomeByCat = useMemo(() =>
    categoryBreakdown.filter(c => c.type === 'income').sort((a, b) => b.amount - a.amount),
    [categoryBreakdown])

  const radarData = useMemo(() => {
    const cats = [...new Set(categoryBreakdown.map(c => c.category))]
    return cats.map(cat => ({
      category: cat,
      income: categoryBreakdown.find(c => c.type === 'income' && c.category === cat)?.amount || 0,
      expense: categoryBreakdown.find(c => c.type === 'expense' && c.category === cat)?.amount || 0,
    }))
  }, [categoryBreakdown])

  const monthlyTrend = useMemo(() =>
    monthlySummary.map(m => ({ ...m, balance: m.income - m.expense })),
    [monthlySummary])

  const allCats = [...new Set(filteredRows.map(r => r.category))].sort()

  // ---- helpers ----
  const pctOf = (val, total) => total > 0 ? ((val / total) * 100).toFixed(1) : '0.0'

  const tableColumns = [
    { header: 'Type', render: r => <StatusDot type={r.type} /> },
    { header: 'Category', key: 'category' },
    { header: 'Amount', key: 'amount', align: 'right',
      render: r => <strong style={{ color: r.type === 'income' ? COLORS.income : COLORS.expense }}>{formatTaka(r.amount)}</strong> },
    { header: '% of Total', align: 'right',
      render: r => {
        const t = r.type === 'income' ? totalIncome : totalExpense
        return <span style={{ color: 'var(--c-muted-2)' }}>{pctOf(r.amount, t)}%</span>
      }},
    { header: 'Share', render: r => {
      const t = r.type === 'income' ? totalIncome : totalExpense
      return <ProgressBar value={r.amount} max={t} color={r.type === 'income' ? COLORS.income : COLORS.expense} />
    }},
  ]

  const catSummary = useMemo(() => {
    const map = {}
    filteredRows.forEach(r => {
      if (!map[r.category]) map[r.category] = { category: r.category, income: 0, expense: 0, count: 0 }
      map[r.category][r.type] += r.amount
      map[r.category].count += 1
    })
    return Object.values(map).sort((a, b) => (b.income + b.expense) - (a.income + a.expense))
  }, [filteredRows])

  return (
    <div style={{ display: 'grid', gap: 20 }}>

      {/* ── Filters ── */}
      <ChartShell title="Dashboard Filters" subtitle="Filter all metrics, charts, and tables by type, category, and date">
        <FinanceFilters
          type={type} onTypeChange={setType}
          category={category} onCategoryChange={setCategory}
          categories={categories}
          dateStart={dateStart} onDateStartChange={setDateStart}
          dateEnd={dateEnd} onDateEndChange={setDateEnd}
        />
      </ChartShell>

      {/* ── KPI Row ── */}
      <div className="kpi-row">
        <Kpi label="Total Income" value={formatTaka(totalIncome)} color={COLORS.income} icon={<ArrowDownLeft size={20} aria-hidden="true" />} />
        <Kpi label="Total Expense" value={formatTaka(totalExpense)} color={COLORS.expense} icon={<ArrowUpRight size={20} aria-hidden="true" />} />
        <Kpi label="Available Balance" value={formatTaka(balance)} color={balance >= 0 ? COLORS.balance : COLORS.expense} icon={<Wallet size={20} aria-hidden="true" />} />
        <Kpi label="Active Categories" value={allCats.length} color={COLORS.accent} icon={<Tags size={20} aria-hidden="true" />} />
        <Kpi label="Transactions" value={filteredRows.length} color="var(--c-ink-2)" icon={<List size={20} aria-hidden="true" />} />
      </div>

      {/* ── Row 2: Trend + Radar ── */}
      <div className="chart-grid-2">
        <ChartShell title="Monthly Trend" subtitle="Income, expense & balance over time">
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={monthlyTrend}>
              <defs>
                <linearGradient id="balGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={COLORS.balance} stopOpacity={0.15}/>
                  <stop offset="95%" stopColor={COLORS.balance} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickFormatter={v => '৳' + (v/1000).toFixed(0) + 'k'} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid var(--c-border)', background: 'var(--tooltip-bg)', color: 'var(--c-ink)', boxShadow: 'var(--tooltip-shadow)' }} formatter={v => formatTaka(v)} />
              <Legend wrapperStyle={{ paddingTop: 8 }} />
              <Area type="monotone" dataKey="balance" fill="url(#balGrad)" stroke={COLORS.balance} strokeWidth={2} name="Balance" />
              <Bar dataKey="income" fill={COLORS.income} radius={[6, 6, 0, 0]} name="Income" barSize={28} />
              <Line type="monotone" dataKey="expense" stroke={COLORS.expense} strokeWidth={2.5} dot={{ r: 3 }} name="Expense" />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartShell>

        <ChartShell title="Category Radar" subtitle="Income vs Expense by category">
          <ResponsiveContainer width="100%" height={300}>
            <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="70%">
              <PolarGrid stroke="var(--chart-grid)" />
              <PolarAngleAxis dataKey="category" tick={{ fontSize: 10, fill: 'var(--c-muted)' }} />
              <PolarRadiusAxis tick={{ fontSize: 10, fill: 'var(--chart-tick)' }} tickFormatter={v => '৳' + (v/1000).toFixed(0) + 'k'} />
              <Radar name="Income" dataKey="income" stroke={COLORS.income} fill={COLORS.income} fillOpacity={0.25} />
              <Radar name="Expense" dataKey="expense" stroke={COLORS.expense} fill={COLORS.expense} fillOpacity={0.15} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Tooltip formatter={v => formatTaka(v)} />
            </RadarChart>
          </ResponsiveContainer>
        </ChartShell>
      </div>

      {/* ── Row 3: Dual Pie Charts ── */}
      <div className="chart-grid-2">
        <ChartShell title="Expense Breakdown" subtitle="By category">
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie data={expenseByCat} dataKey="amount" nameKey="category" outerRadius={90} innerRadius={55}
                paddingAngle={3} label={({ category, percent }) => `${category} ${(percent * 100).toFixed(0)}%`} className="pie-labels">
                {expenseByCat.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} stroke="var(--c-surface)" strokeWidth={2} />)}
              </Pie>
              <Tooltip formatter={v => formatTaka(v)} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartShell>

        <ChartShell title="Income Breakdown" subtitle="By category">
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie data={incomeByCat} dataKey="amount" nameKey="category" outerRadius={90} innerRadius={55}
                paddingAngle={3} label={({ category, percent }) => `${category} ${(percent * 100).toFixed(0)}%`} className="pie-labels">
                {incomeByCat.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} stroke="var(--c-surface)" strokeWidth={2} />)}
              </Pie>
              <Tooltip formatter={v => formatTaka(v)} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartShell>
      </div>

      <style>{`
        .pie-labels text {
          font-size: 9px;
          font-weight: 600;
        }
      `}</style>

      {/* ── Row 4: Category Summary Table (inventive) ── */}
      <ChartShell title="Category Performance" subtitle="Income, expense & net per category">
        <TableShell
          data={catSummary}
          columns={[
            { header: 'Category', key: 'category' },
            { header: 'Income', key: 'income', align: 'right',
              render: r => <strong style={{ color: COLORS.income }}>{formatTaka(r.income)}</strong> },
            { header: 'Expense', key: 'expense', align: 'right',
              render: r => <strong style={{ color: COLORS.expense }}>{formatTaka(r.expense)}</strong> },
            { header: 'Net', align: 'right',
              render: r => {
                const net = r.income - r.expense
                return <strong style={{ color: net >= 0 ? COLORS.income : COLORS.expense }}>{formatTaka(net)}</strong>
              }},
            { header: 'Margin', align: 'right',
              render: r => {
                const net = r.income - r.expense
                const max = Math.max(r.income, r.expense)
                return <span style={{ color: 'var(--c-muted-2)' }}>{pctOf(net, max)}%</span>
              }},
            { header: 'Health',
              render: r => {
                const net = r.income - r.expense
                const max = Math.max(r.income, r.expense)
                const color = net > 0 ? COLORS.income : net < 0 ? COLORS.expense : 'var(--c-muted-2)'
                return <ProgressBar value={Math.abs(net)} max={max} color={color} label={net >= 0 ? 'Surplus' : 'Deficit'} />
              }},
          ]}
        />
      </ChartShell>

      {/* ── Row 5: Full Category Breakdown ── */}
      <ChartShell title="All Categories" subtitle="Every income & expense category with share">
        <TableShell
          data={categoryBreakdown}
          columns={tableColumns}
        />
      </ChartShell>

    </div>
  )
}
