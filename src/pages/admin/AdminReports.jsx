import React, { useState } from 'react'
import { Download, FileText, Printer } from 'lucide-react'
import useAdminResource from '../../hooks/useAdminResource.js'
import useMetadata from '../../hooks/useMetadata.js'
import { buildReportModel } from '../../utils/reportModel.jsx'
import { PageTitle } from './AdminShared.jsx'
import './AdminReports.css'

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const PRESETS = {
  'this-month': () => { const d = new Date(); return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1)), to: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) } },
  'last-month': () => { const d = new Date(); return { from: iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: iso(new Date(d.getFullYear(), d.getMonth(), 0)) } },
  'this-year': () => ({ from: `${new Date().getFullYear()}-01-01`, to: `${new Date().getFullYear()}-12-31` }),
  'last-year': () => ({ from: `${new Date().getFullYear() - 1}-01-01`, to: `${new Date().getFullYear() - 1}-12-31` }),
  all: () => ({ from: '', to: '' }),
}
const PRESET_LABELS = { 'this-month': 'This month', 'last-month': 'Last month', 'this-year': 'This year', 'last-year': 'Last year', all: 'All time', custom: 'Custom dates' }
const INITIAL = { preset: 'this-year', ...PRESETS['this-year'](), type: 'all', category: 'all', names: false, includeTransactions: false }

export default function AdminReports() {
  const [form, setForm] = useState(INITIAL)
  const [filters, setFilters] = useState(INITIAL)
  const [lang, setLang] = useState('en')
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const { data: metadata } = useMetadata()
  const { data, status, error, refetch } = useAdminResource('report', {
    from: filters.from,
    to: filters.to,
    type: filters.type,
    category: filters.category,
    ...(filters.includeTransactions ? { includeTransactions: 'true' } : {}),
  })
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const choosePreset = preset => setForm(current => ({ ...current, preset, ...(PRESETS[preset]?.() || {}) }))
  const categoryOptions = (metadata?.transactionCategories || []).filter(c => form.type === 'all' || c.type === form.type)
  const toggleIncludeTransactions = checked => {
    setForm(current => ({ ...current, includeTransactions: checked }))
    setFilters(current => ({ ...current, includeTransactions: checked }))
  }
  const downloadDocx = async () => {
    if (!data) return
    setDownloading(true)
    setDownloadError('')
    try {
      const { buildReportDocxBlob, reportDocxFileName } = await import('../../utils/reportDocx.js')
      const blob = await buildReportDocxBlob({ data, filters, lang })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = reportDocxFileName(filters)
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (downloadFailure) {
      console.error('Report DOCX generation failed:', downloadFailure)
      setDownloadError('We couldn’t generate the Word report. Try again.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <>
      <PageTitle title="Reports" description="Build a printable 1–2 page financial report to share with the committee and community." />
      <section className="admin-panel report-controls">
        <form className="admin-overview-filters" onSubmit={event => { event.preventDefault(); setFilters({ ...form }) }}>
          <select aria-label="Report period" value={form.preset} onChange={event => choosePreset(event.target.value)}>
            {Object.entries(PRESET_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label className="admin-date-filter"><span>From</span><input type="date" value={form.from} onChange={event => setForm(c => ({ ...c, preset: 'custom', from: event.target.value }))} /></label>
          <label className="admin-date-filter"><span>To</span><input type="date" value={form.to} onChange={event => setForm(c => ({ ...c, preset: 'custom', to: event.target.value }))} /></label>
          <select aria-label="Transaction type" value={form.type} onChange={event => setForm(c => ({ ...c, type: event.target.value, category: 'all' }))}>
            <option value="all">Income &amp; expense</option><option value="income">Income only</option><option value="expense">Expense only</option>
          </select>
          <select aria-label="Category" value={form.category} onChange={event => update('category', event.target.value)}>
            <option value="all">All categories</option>
            {categoryOptions.map(c => <option key={`${c.type}:${c.name}`} value={c.name}>{c.name}</option>)}
          </select>
          <select aria-label="Report language" value={lang} onChange={event => setLang(event.target.value)}>
            <option value="en">English</option><option value="bn">বাংলা</option>
          </select>
          <label className="report-check"><input type="checkbox" checked={form.names} onChange={event => update('names', event.target.checked)} /> Show top contributor names</label>
          <label className="report-check"><input type="checkbox" checked={form.includeTransactions} onChange={event => toggleIncludeTransactions(event.target.checked)} /> Include full transaction list</label>
          <button type="submit" className="admin-button admin-button--primary"><FileText size={16} /> Generate report</button>
          <button type="button" className="admin-button" disabled={status !== 'ready' || downloading} onClick={downloadDocx}><Download size={16} /> {downloading ? 'Preparing DOCX…' : 'Download DOCX'}</button>
          <button type="button" className="admin-button" disabled={status !== 'ready'} onClick={() => window.print()}><Printer size={16} /> Print / Save PDF</button>
        </form>
        {downloadError && <div className="admin-data-status admin-data-status--error" role="alert">{downloadError}</div>}
      </section>
      {status === 'loading' && <div className="admin-data-status" role="status">Building report…</div>}
      {status === 'error' && <div className="admin-data-status admin-data-status--error" role="alert"><span>We couldn’t build the report. {error}</span><button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button></div>}
      {status === 'ready' && data && <ReportSheet data={data} filters={filters} lang={lang} />}
    </>
  )
}

function ReportSheet({ data, filters, lang }) {
  const m = buildReportModel(data, filters, lang)
  const { t, num, money } = m

  if (!data.categories.length) {
    return <div className="report-sheet" lang={lang}><p className="report-empty">{t.empty}</p></div>
  }

  return (
    <article className="report-sheet" lang={lang}>
      <header className="report-header">
        <img src="/mosque-logo.svg" alt="" />
        <div>
          <h1>{t.mosque}</h1>
          <p className="report-bn">{t.mosqueAlt}</p>
          <p><strong>{t.title}</strong> — {m.rangeText}{m.scope && ` · ${m.scope}`}</p>
        </div>
        <small>{t.generated} {m.generatedDate}</small>
      </header>

      <div className={`report-kpis ${m.both ? '' : 'report-kpis--single'}`}>
        {m.kpis.map(kpi => <Kpi key={kpi.key} label={kpi.label} value={kpi.value} tone={kpi.tone} note={kpi.note} />)}
      </div>

      <div className="report-summary">
        <p>{m.summaryNode}</p>
      </div>

      {m.categoryRows.length > 0 && <CategoryTable title={t.byCategory} rows={m.categoryRows} t={t} num={num} money={money} showIncome={m.showIncome} showExpense={m.showExpense} showDiff={m.both} totalIncome={m.totalIncome} totalExpense={m.totalExpense} net={m.net} />}

      <section className="report-block">
        <h2>{m.byYear ? t.yearly : t.monthly}</h2>
        <table className="report-table">
          <thead><tr>
            <th>{m.byYear ? t.year : t.month}</th>
            {m.showIncome && <th className="num">{t.inc}</th>}
            {m.showExpense && <th className="num">{t.exp}</th>}
            {m.both && <th className="num">{t.net}</th>}
            {m.showBalance && <th className="num">{t.balance}</th>}
            <th className="report-bar-col">{m.showIncome && <><span className="dot in" />{t.inc}</>}{m.showIncome && m.showExpense && ' '}{m.showExpense && <><span className="dot out" />{t.exp}</>}</th>
          </tr></thead>
          <tbody>
            {m.periodRows.map(p => (
              <tr key={p.month}>
                <td>{p.label}</td>
                {m.showIncome && <td className="num">{money(p.income)}</td>}
                {m.showExpense && <td className="num">{money(p.expense)}</td>}
                {m.both && <td className={`num ${p.net < 0 ? 'neg' : ''}`}>{money(p.net)}</td>}
                {m.showBalance && <td className="num">{money(p.balance)}</td>}
                <td className="report-bar-col">
                  {m.showIncome && <div className="bar in" style={{ width: `${p.income / m.maxPeriod * 100}%` }} />}
                  {m.showExpense && <div className="bar out" style={{ width: `${p.expense / m.maxPeriod * 100}%` }} />}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr>
            <td>{t.total}</td>
            {m.showIncome && <td className="num">{money(m.totalIncome)}</td>}
            {m.showExpense && <td className="num">{money(m.totalExpense)}</td>}
            {m.both && <td className={`num ${m.net < 0 ? 'neg' : ''}`}>{money(m.net)}</td>}
            {m.showBalance && <td className="num">{money(m.closing)}</td>}
            <td />
          </tr></tfoot>
        </table>
      </section>

      <section className="report-block report-insights">
        <h2>{t.keyFacts}</h2>
        <ul>
          {m.facts.map((fact, index) => <li key={index}>{fact}</li>)}
        </ul>
        <div className="report-cols">
          {data.largestExpenses.length > 0 && (
            <div>
              <h3>{t.largestExpenses}</h3>
              <table className="report-table compact"><tbody>
                {data.largestExpenses.map((e, i) => <tr key={i}><td>{m.date(e.date)}</td><td>{e.category}{m.shortNote(e.description) && ` — ${m.shortNote(e.description)}`}</td><td className="num">{money(e.amount)}</td></tr>)}
              </tbody></table>
            </div>
          )}
          {filters.names && data.contributors.length > 0 && (
            <div>
              <h3>{t.topContributors}</h3>
              <table className="report-table compact"><tbody>
                {data.contributors.map(c => <tr key={c.name}><td>{c.name}</td><td className="num">{num(c.count)}×</td><td className="num">{money(c.amount)}</td></tr>)}
              </tbody></table>
            </div>
          )}
        </div>
      </section>

      <footer className="report-footer">
        <span>{t.preparedBy}: ____________________</span>
        <span>{t.checkedBy}: ____________________</span>
        <span>{t.currency}</span>
      </footer>

      {m.transactions.length > 0 && (
        <section className="report-block report-transactions">
          <h2>{t.txTitle}</h2>
          <p className="report-transactions-meta">{t.txCount(num(m.transactions.length))}</p>
          <table className="report-table report-transactions-table">
            <thead><tr>
              <th>{t.txDate}</th>
              <th>{t.txDescription}</th>
              <th>{t.txCategory}</th>
              <th>{t.txType}</th>
              <th className="num">{t.txAmount}</th>
            </tr></thead>
            <tbody>
              {m.transactions.map((tx, index) => (
                <tr key={tx.id || `${tx.date}-${index}`}>
                  <td>{tx.dateLabel}</td>
                  <td>
                    <div>{tx.description || '—'}</div>
                    {(tx.donorName || tx.receiptNumber) && (
                      <small>{[tx.donorName, tx.receiptNumber && `${t.txReceipt} ${tx.receiptNumber}`].filter(Boolean).join(' · ')}</small>
                    )}
                  </td>
                  <td>{tx.category}</td>
                  <td>{tx.typeLabel}</td>
                  <td className="num">{money(tx.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </article>
  )
}

function Kpi({ label, value, tone = '', note = '' }) {
  return <div className={`report-kpi ${tone}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>
}

function CategoryTable({ title, rows, t, num, money, showIncome, showExpense, showDiff, totalIncome, totalExpense, net }) {
  const signed = n => n > 0 ? `+${money(n)}` : money(n)
  return (
    <section className="report-block">
      <h2>{title}</h2>
      <table className="report-table">
        <thead><tr>
          <th>{t.category}</th>
          {showIncome && <th className="num">{t.inc}</th>}
          {showExpense && <th className="num">{t.exp}</th>}
          {showDiff && <th className="num">{t.surplusDeficit}</th>}
        </tr></thead>
        <tbody>
          {rows.map(r => {
            const diff = r.income - r.expense
            return (
              <tr key={r.key || r.category} className={r.subrow ? 'report-subrow' : ''}>
                <td>{r.category}</td>
                {showIncome && <td className="num">{money(r.income)}</td>}
                {showExpense && <td className="num">{money(r.expense)}</td>}
                {showDiff && <td className={`num ${diff < 0 ? 'neg' : ''}`}>{signed(diff)}</td>}
              </tr>
            )
          })}
        </tbody>
        <tfoot><tr>
          <td>{t.total}</td>
          {showIncome && <td className="num">{money(totalIncome)}</td>}
          {showExpense && <td className="num">{money(totalExpense)}</td>}
          {showDiff && <td className={`num ${net < 0 ? 'neg' : ''}`}>{signed(net)}</td>}
        </tr></tfoot>
      </table>
    </section>
  )
}
