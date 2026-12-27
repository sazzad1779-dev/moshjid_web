import React, { Fragment, useEffect, useRef, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { DuesAllocationPreview, duesPreviewPayment, useDuesPreviews } from '../../components/DuesPaymentPreview.jsx'
import { getRequestErrorMessage, readJsonResponse } from '../../utils/requestErrors.js'
import { MONTHS } from './AdminShared.jsx'

const taka = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const isDuesRow = row => row.type === 'income' && /^imam hadi?ya$/i.test(row.category.trim())

function newRow(previous = {}, key = 1) {
  return {
    key,
    date: previous.date || new Intl.DateTimeFormat('sv-SE').format(),
    type: previous.type || '',
    category: previous.category || '',
    paymentMethod: 'cash',
    donorName: '',
    memberId: '',
    editingName: false,
    amount: '',
    description: '',
    dueMonths: [],
    dueYear: '',
    confirmMonthlyAmount: false,
  }
}

function MemberName({ row, number, onChange }) {
  const [search, setSearch] = useState(false)
  const [results, setResults] = useState([])
  const [status, setStatus] = useState('')
  const query = row.donorName.trim()

  useEffect(() => {
    if (!search || row.memberId || query.length < 2 || query.length > 100) return
    const controller = new AbortController()
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch(`/api/member-search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        const data = await readJsonResponse(response)
        if (!controller.signal.aborted) {
          setResults(data.rows)
          setStatus(data.rows.length ? '' : 'No matching members.')
        }
      } catch (error) {
        if (!controller.signal.aborted) setStatus(getRequestErrorMessage(error))
      }
    }, 250)
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [query, row.memberId, search])

  return (
    <div onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setSearch(false)
        if (row.editingName) onChange({ editingName: false })
      }
    }}>
      <input aria-label={`Row ${number} person`} id={`batch-person-${row.key}`} value={row.donorName} maxLength={500} autoComplete="off" onChange={event => {
        const name = event.target.value
        setResults([])
        setStatus(name.trim().length >= 2 && name.trim().length <= 100 ? 'Searching members…' : '')
        setSearch(true)
        onChange({ donorName: name, memberId: '', editingName: true })
      }} />
      {row.memberId && <small>Member linked</small>}
      {search && status && <small role="status">{status}</small>}
      {search && results.length > 0 && (
        <div className="admin-batch-member-results" aria-label={`Row ${number} matching members`}>
          {results.map(member => (
            <button type="button" key={member.id} className="admin-button admin-button--quiet" onClick={() => {
              onChange({ donorName: member.fullName, memberId: member.id, editingName: false })
              setSearch(false)
              document.getElementById(`batch-person-${row.key}`)?.focus()
            }}>
              {member.fullName}{member.memberCode && ` · ${member.memberCode}`}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function AdminTransactionBatch({ open, onClose, onSaved, metadata, metadataStatus, metadataError }) {
  const dialog = useRef(null)
  const [rows, setRows] = useState(() => [newRow()])
  const [bulk, setBulk] = useState({})
  const [bulkNotice, setBulkNotice] = useState('')
  const [submission, setSubmission] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const duesPreviews = useDuesPreviews(open
    ? rows.map(row => isDuesRow(row) && !row.editingName ? duesPreviewPayment(row) : null)
    : [])

  useEffect(() => {
    const element = dialog.current
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const update = (key, fields) => {
    setError(null)
    setBulkNotice('')
    setRows(current => current.map(row => row.key === key ? { ...row, ...fields } : row))
  }

  const addRow = () => {
    const previous = rows.at(-1)
    const row = newRow(previous, previous.key + 1)
    setBulkNotice('')
    setRows([...rows, row])
    requestAnimationFrame(() => document.getElementById(`batch-person-${row.key}`)?.focus())
  }

  const applyToAll = (field, value, label) => {
    setError(null)
    setRows(current => current.map(row => ({ ...row, [field]: value, ...(field === 'date' && { advanceThrough: '', confirmMonthlyAmount: false }) })))
    setBulkNotice(`${label} applied to ${rows.length} row${rows.length === 1 ? '' : 's'}.`)
  }

  const save = async event => {
    event.preventDefault()
    if (saving) return
    if (!submission && !globalThis.crypto?.randomUUID) {
      setError({ message: 'Open this page over HTTPS or localhost to save a batch.' })
      return
    }
    const batch = submission || {
      id: crypto.randomUUID(),
      rows: rows.map(({ key, editingName, ...row }) => ({
        ...row, dueYear: row.dueYear || row.date.slice(0, 4),
        advanceThrough: isDuesRow(row) && !row.dueMonths.length ? row.advanceThrough : undefined,
        confirmMonthlyAmount: isDuesRow(row) && row.dueMonths.length > 0 && Boolean(row.confirmMonthlyAmount),
      })),
    }
    setSubmission(batch)
    setSaving(true)
    setError(null)
    setBulkNotice('')
    try {
      const response = await fetch('/api/add-transaction-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(30_000),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.count === rows.length) {
        setSubmission(null)
        setRows([newRow()])
        setBulk({})
        onSaved(data.count)
      } else if ([400, 409, 413].includes(response.status)) {
        setSubmission(null)
        setError({ message: data?.error || 'Check the transactions and try again.', row: data?.row })
      } else {
        if (!submission && [401, 403].includes(response.status)) setSubmission(null)
        setError({ message: response.status === 401 ? 'Sign in again to continue.' : response.status === 403
          ? 'Administrator access is required to save transactions.'
          : 'The save couldn’t be confirmed. Retry this batch to check its status.' })
      }
    } catch {
      setError({ message: 'The save couldn’t be confirmed. Retry this batch to check its status.' })
    } finally {
      setSaving(false)
    }
  }

  const locked = Boolean(submission)
  const types = metadata?.transactionTypes || []
  const methods = metadata?.paymentMethods || []
  const bulkDate = bulk.date ?? rows[0].date
  const bulkPayment = bulk.paymentMethod ?? rows[0].paymentMethod
  const total = type => rows.reduce((cents, row) => {
    return row.type === type && /^\d{1,12}(?:\.\d{1,2})?$/.test(row.amount)
      ? cents + Math.round(Number(row.amount) * 100)
      : cents
  }, 0) / 100

  return (
    <dialog ref={dialog} className="admin-dialog admin-batch-dialog" aria-labelledby="batch-title" onCancel={event => {
      event.preventDefault()
      if (!saving) onClose()
    }}>
      {open && (
        <>
          <div className="admin-dialog-header">
            <div><h2 id="batch-title">Add multiple transactions</h2><p>New rows default to cash and copy the date, type, and category from the previous row.</p></div>
            <button type="button" className="admin-icon-button" aria-label="Close batch entry" onClick={onClose} disabled={saving}><X size={18} /></button>
          </div>
          <form className="admin-form" onSubmit={save}>
            <fieldset className="admin-batch-fields" disabled={locked || metadataStatus !== 'ready'}>
              <div className="admin-batch-tools">
                <div className="admin-batch-apply">
                  <label>Batch date<input type="date" value={bulkDate} onChange={event => setBulk({ ...bulk, date: event.target.value })} /></label>
                  <button type="button" className="admin-button admin-button--quiet" disabled={!bulkDate} onClick={() => applyToAll('date', bulkDate, 'Date')}>Apply date to all</button>
                </div>
                <div className="admin-batch-apply">
                  <label><span id="batch-payment-label">Batch payment method</span><select aria-labelledby="batch-payment-label" value={bulkPayment} onChange={event => setBulk({ ...bulk, paymentMethod: event.target.value })}>
                    <option value="">Choose</option>{methods.map(method => <option key={method}>{method}</option>)}
                  </select></label>
                  <button type="button" className="admin-button admin-button--quiet" disabled={!bulkPayment} onClick={() => applyToAll('paymentMethod', bulkPayment, 'Payment method')}>Apply payment to all</button>
                </div>
              </div>
              <small role="status">{bulkNotice}</small>
              <div className="admin-table-scroll" role="region" aria-label="Transaction entry rows" tabIndex={0}>
                <table className="admin-table admin-batch-table">
                  <thead><tr>{['Row', 'Person', 'Date', 'Type', 'Category', 'Amount (৳)', 'Payment method', 'Remove'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const number = index + 1
                      const isDue = isDuesRow(row)
                      const rowError = error?.row === number
                      const set = fields => update(row.key, fields)
                      return (
                        <Fragment key={row.key}>
                          <tr className={rowError ? 'admin-batch-row-error' : undefined}>
                            <td>{number}</td>
                            <td><MemberName row={row} number={number} onChange={fields => set({ ...fields, confirmMonthlyAmount: false })} /></td>
                            <td><input aria-label={`Row ${number} date`} type="date" required value={row.date} onChange={event => set({ date: event.target.value, advanceThrough: '', confirmMonthlyAmount: false })} /></td>
                            <td><select aria-label={`Row ${number} type`} required value={row.type} onChange={event => set({ type: event.target.value, category: '', dueMonths: [], dueYear: '', confirmMonthlyAmount: false })}>
                              <option value="">Choose</option>{types.map(type => <option key={type}>{type}</option>)}
                            </select></td>
                            <td><select aria-label={`Row ${number} category`} required value={row.category} onChange={event => set({ category: event.target.value, dueMonths: [], dueYear: '', confirmMonthlyAmount: false })}>
                              <option value="">Choose</option>{metadata?.transactionCategories?.filter(category => category.type === row.type).map(category => <option key={category.name}>{category.name}</option>)}
                            </select></td>
                            <td><input aria-label={`Row ${number} amount in Taka`} inputMode="decimal" required pattern="[0-9]{1,12}(\.[0-9]{1,2})?" value={row.amount} onChange={event => set({ amount: event.target.value, confirmMonthlyAmount: false })} /></td>
                            <td><select aria-label={`Row ${number} payment method`} required value={row.paymentMethod} onChange={event => set({ paymentMethod: event.target.value })}>
                              <option value="">Choose</option>{methods.map(method => <option key={method}>{method}</option>)}
                            </select></td>
                            <td><button aria-label={`Remove row ${number}`} type="button" className="admin-icon-button admin-icon-button--danger" disabled={rows.length === 1} onClick={() => {
                              setError(null)
                              setBulkNotice('')
                              setRows(rows.filter(item => item.key !== row.key))
                            }}><Trash2 size={16} /></button></td>
                          </tr>
                          <tr className={rowError ? 'admin-batch-row-error' : undefined}>
                            <td />
                            <td colSpan={7}>
                              <details className="admin-batch-details">
                                <summary aria-label={`Row ${number} ${isDue ? 'description and dues months' : 'description'}`}>
                                  {isDue ? 'Description and dues months' : 'Description'}
                                  {row.dueMonths.length > 0 && ` · ${row.dueMonths.length} selected`}
                                </summary>
                                <label>Description<input placeholder={row.category || 'Optional'} maxLength={5000} value={row.description} onChange={event => set({ description: event.target.value })} /></label>
                                {isDue && (
                                  <>
                                    <div className="admin-transaction-month-options" role="group" aria-label={`Row ${number} dues months`}>
                                      {MONTHS.map((month, monthIndex) => {
                                        const value = monthIndex + 1
                                        return <label key={month}><input type="checkbox" checked={row.dueMonths.includes(value)} onChange={event => set({
                                          dueMonths: event.target.checked ? [...row.dueMonths, value] : row.dueMonths.filter(item => item !== value),
                                          confirmMonthlyAmount: false,
                                        })} />{month}</label>
                                      })}
                                    </div>
                                    {row.dueMonths.length > 0 && <label>Dues year (defaults to transaction year)<input inputMode="numeric" maxLength={4} placeholder={row.date.slice(0, 4)} value={row.dueYear} onChange={event => set({ dueYear: event.target.value, confirmMonthlyAmount: false })} /></label>}
                                    <small>Without a month selection, the payment covers the oldest unpaid dues first. Confirm in the preview to split it evenly and update the member’s monthly amount.</small>
                                    {row.donorName.trim() && !row.memberId && <small> A typed name uses an existing matching member or creates one.</small>}
                                  </>
                                )}
                              </details>
                              {isDue && (row.editingName
                                ? <div className="dues-payment-preview">Select a member or leave the name field to preview dues months.</div>
                                : <DuesAllocationPreview row={row} preview={duesPreviews[number - 1]} onAdvanceThrough={advanceThrough => set({ advanceThrough })} onConfirmMonthlyAmount={confirmMonthlyAmount => set({ confirmMonthlyAmount })} />)}
                              {rowError && <p className="admin-batch-error" role="alert">Row {number}. {error.message}</p>}
                            </td>
                          </tr>
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <button type="button" className="admin-button admin-button--quiet" onClick={addRow} disabled={rows.length >= 50}><Plus size={16} /> Add row</button>
              {rows.length > 1 && rows.some(isDuesRow) && <small>When a member appears more than once, payments are applied in row order.</small>}
              {rows.length === 50 && <small>50 rows per batch.</small>}
            </fieldset>
            {metadataStatus === 'loading' && <div role="status">Loading form choices…</div>}
            {metadataStatus === 'error' && <div role="alert">{metadataError}</div>}
            {error && !error.row && <p className="admin-batch-error" role="alert">{error.message}</p>}
            <div className="admin-batch-footer">
              <span>Income ৳{taka.format(total('income'))} · Expenses ৳{taka.format(total('expense'))}</span>
              <button type="submit" className="admin-button admin-button--primary" disabled={saving || metadataStatus !== 'ready'}>
                {saving ? 'Saving…' : locked ? 'Retry batch' : `Save ${rows.length} transaction${rows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </form>
        </>
      )}
    </dialog>
  )
}
