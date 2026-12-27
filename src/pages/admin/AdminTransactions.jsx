import React, { cloneElement, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, Plus, Search, X } from 'lucide-react'
import { formatDate, formatDuesAllocation, formatMonthLabel, formatTaka } from '../../utils/formatters.js'
import { getMonthDateRange } from '../../utils/computations.js'
import useAdminResource from '../../hooks/useAdminResource.js'
import useMetadata from '../../hooks/useMetadata.js'
import DuesPaymentPreview from '../../components/DuesPaymentPreview.jsx'
import AdminActionDialog from './AdminActionDialog.jsx'
import AdminTransactionBatch from './AdminTransactionBatch.jsx'
import { getRequestErrorMessage, readJsonResponse } from '../../utils/requestErrors.js'
import {
  EmptyState, PAGE_SIZE, PageTitle, Pagination, TransactionTable,
} from './AdminShared.jsx'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const EMPTY_TRANSACTION = {
  date: '',
  type: '',
  category: '',
  amount: '',
  note: '',
  paymentMethod: 'cash',
  donorName: '',
  memberId: null,
  dueMonths: [],
  dueYear: '',
  confirmMonthlyAmount: false,
}

export default function AdminTransactions({ transactionForm, memberId, onChanged }) {
  const [searchParams] = useSearchParams()
  const member = memberId || searchParams.get('member') || ''
  const year = searchParams.get('year')
  const transactionsUrl = memberId ? `/admin/members/${memberId}?view=transactions${year ? `&year=${encodeURIComponent(year)}` : ''}` : '/admin/transactions'
  const dueMonth = searchParams.get('dueMonth') || ''
  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [category, setCategory] = useState('all')
  const [month, setMonth] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [sort, setSort] = useState('recently-added')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const [addingBatch, setAddingBatch] = useState(false)
  const [editing, setEditing] = useState(null)
  const [reapplyDues, setReapplyDues] = useState(false)
  const [editForm, setEditForm] = useState(EMPTY_TRANSACTION)
  const [mutationStatus, setMutationStatus] = useState('idle')
  const [mutationError, setMutationError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [removing, setRemoving] = useState(null)
  const [editMemberQuery, setEditMemberQuery] = useState('')
  const [editMemberSuggestions, setEditMemberSuggestions] = useState([])
  const [editMemberSearchStatus, setEditMemberSearchStatus] = useState('idle')
  const [editMemberSearchError, setEditMemberSearchError] = useState('')
  const monthRange = getMonthDateRange(month)
  const from = monthRange?.from || fromDate
  const to = monthRange?.to || toDate
  const { data, status, error, refetch } = useAdminResource('transactions', { q: query, type, category, sort, page, pageSize: PAGE_SIZE, member, dueMonth, from, to })
  const { data: metadata, status: metadataStatus, error: metadataError } = useMetadata()
  const categoryOptions = metadata?.transactionCategories || []
  const categories = [...new Set(categoryOptions.filter(item => type === 'all' || item.type === type).map(item => item.name))]
  const transactions = data?.rows || []
  const pageCount = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || PAGE_SIZE)))

  useEffect(() => {
    const query = editMemberQuery.trim()
    if (query.length < 2) {
      setEditMemberSuggestions([])
      setEditMemberSearchStatus('idle')
      setEditMemberSearchError('')
      return undefined
    }

    const controller = new AbortController()
    const timeout = setTimeout(async () => {
      setEditMemberSearchStatus('loading')
      setEditMemberSearchError('')
      try {
        const response = await fetch(`/api/member-search?q=${encodeURIComponent(query)}`, {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        })
        const result = await readJsonResponse(response, 'We couldn’t search for members. Try typing the name again.')
        setEditMemberSuggestions(result.rows || [])
        setEditMemberSearchStatus('ready')
      } catch (error) {
        if (error.name !== 'AbortError') {
          setEditMemberSuggestions([])
          setEditMemberSearchError(getRequestErrorMessage(error))
          setEditMemberSearchStatus('error')
        }
      }
    }, 250)

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [editMemberQuery])

  useEffect(() => setPage(current => Math.min(current, pageCount)), [pageCount])

  const applySearch = event => {
    event.preventDefault()
    setQuery(queryInput.trim())
    setPage(1)
  }

  const changeType = value => {
    setType(value)
    if (value !== 'all' && !categoryOptions.some(item => item.type === value && item.name === category)) setCategory('all')
    setPage(1)
  }

  const changeMonth = value => {
    setMonth(value)
    setFromDate('')
    setToDate('')
    setPage(1)
  }

  const clearFilters = () => {
    setQueryInput('')
    setQuery('')
    setType('all')
    setCategory('all')
    setMonth('')
    setFromDate('')
    setToDate('')
    setSort('recently-added')
    setPage(1)
  }

  const startEditing = transaction => {
    setReapplyDues(false)
    setEditing(transaction)
    setEditForm({
      date: transaction.date || '',
      type: transaction.type || '',
      category: transaction.category === 'Uncategorized' ? '' : transaction.category || '',
      amount: String(transaction.amount ?? ''),
      note: transaction.note || '',
      paymentMethod: transaction.paymentMethod || EMPTY_TRANSACTION.paymentMethod,
      donorName: transaction.memberName || transaction.donorName || '',
      memberId: transaction.memberId,
      dueMonths: transaction.dueMonths || [],
      advanceThrough: '',
      dueYear: transaction.dueYear || Number((transaction.date || '').slice(0, 4)),
      confirmMonthlyAmount: false,
    })
    setMutationError('')
    setMutationStatus('idle')
    setEditMemberQuery('')
    setEditMemberSuggestions([])
    setEditMemberSearchStatus('idle')
    setEditMemberSearchError('')
  }

  const saveEdit = async event => {
    event.preventDefault()
    const { memberId, dueMonths, advanceThrough, confirmMonthlyAmount, ...fields } = editForm
    const amount = Number(editForm.amount)
    if (isMonthlyDueCategory && !memberId && (editing.memberId || dueMonths.length || advanceThrough)) {
      setMutationError('Choose a member from the search results to assign this payment to monthly dues.')
      return
    }
    setMutationStatus('saving')
    setSaveMessage('')
    setMutationError('')
    try {
      const response = await fetch('/api/admin-data?resource=transactions', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...fields,
          ...(allocationChanged && { dueMonths }),
          ...(isMonthlyDueCategory && allocationChanged && dueMonths.length > 0 && confirmMonthlyAmount && { confirmMonthlyAmount: true }),
          ...(isMonthlyDueCategory && allocationChanged && !dueMonths.length && { advanceThrough }),
          ...(memberId !== editing.memberId && { memberId }),
          donorName: memberId ? '' : fields.donorName,
          id: editing.id,
          amount,
        }),
      })
      await readJsonResponse(response, 'We couldn’t save this transaction. Try again. If the problem continues, contact the site administrator.')
      setSaveMessage('Transaction updated.')
      setEditing(null)
      setMutationStatus('idle')
      refetch()
      onChanged?.()
    } catch (saveError) {
      setMutationError(getRequestErrorMessage(saveError))
      setMutationStatus('idle')
    }
  }

  const removeRecord = async () => {
    const response = await fetch('/api/admin-data?resource=transactions', {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: removing.id }),
      signal: AbortSignal.timeout(12000),
    })
    await readJsonResponse(response, 'We couldn’t remove this transaction. Try again. If the problem continues, contact the site administrator.')
    refetch()
    onChanged?.()
    return 'This transaction was removed from the transaction list and financial reports.'
  }

  const confirmableFields = ['date', 'type', 'category', 'amount', 'donorName', 'memberId', 'dueMonths', 'dueYear']
  const updateForm = (key, value) => setEditForm(current => ({
    ...current, [key]: value, ...(confirmableFields.includes(key) && { confirmMonthlyAmount: false }),
  }))
  const isMonthlyDueCategory = editForm.type === 'income' && /^imam hadi?ya$/i.test(editForm.category.trim())

  const allocationChanged = editing && (reapplyDues || Boolean(editForm.advanceThrough)
    || Boolean(editForm.confirmMonthlyAmount)
    || editForm.dueMonths.join() !== (editing.dueMonths || []).join()
    || (editForm.dueMonths.length > 0 && Number(editForm.dueYear) !== editing.dueYear)
    || Number(editForm.amount) !== editing.amount
    || editForm.type !== editing.type || editForm.category !== editing.category
    || editForm.memberId !== editing.memberId)

  return (
    <>
      {!memberId && <PageTitle
        title="Transactions"
        description="Find, add, and manage income and expense records."
        action={transactionForm && (
          <div className="admin-batch-tools">
            <button type="button" className="admin-button admin-button--quiet" onClick={() => setAddingBatch(true)}><Plus size={16} /> Add multiple</button>
            <button type="button" className="admin-button admin-button--primary" onClick={() => setAdding(current => !current)}>{adding ? <X size={16} /> : <Plus size={16} />}{adding ? 'Close form' : 'Add transaction'}</button>
          </div>
        )}
      />}
      {transactionForm && (
        <AdminTransactionBatch
          open={addingBatch}
          onClose={() => setAddingBatch(false)}
          onSaved={count => {
            refetch()
            setAddingBatch(false)
            setSaveMessage(`${count} transaction${count === 1 ? '' : 's'} saved.`)
          }}
          metadata={metadata}
          metadataStatus={metadataStatus}
          metadataError={metadataError}
        />
      )}
      {dueMonth && (
        <div className="admin-data-status admin-transaction-month-filter">
          <span>Showing payments applied to {formatMonthLabel(dueMonth)}. The transaction date is when the payment was recorded.</span>
          <Link className="text-link" to={transactionsUrl} onClick={() => {
            clearFilters()
          }}>{memberId ? 'View all member transactions' : 'View all transactions'}</Link>
        </div>
      )}
      {mutationError && !editing && <div className="admin-data-status admin-data-status--error" role="alert">{mutationError}</div>}
      {saveMessage && <div className="admin-data-status admin-data-status--success" role="status">{saveMessage}</div>}
      <section className="admin-panel admin-list-panel" aria-label={memberId ? 'Member transactions' : undefined}>
        {memberId && <div className="admin-panel-heading"><h2>Transaction history</h2></div>}
        <form className="admin-toolbar admin-transaction-toolbar" onSubmit={applySearch}>
          <label className="admin-search"><Search size={17} /><input value={queryInput} onChange={event => setQueryInput(event.target.value)} aria-label="Search transactions" placeholder={memberId ? 'Search description or receipt' : 'Search description, member, or receipt...'} /></label>
          <select aria-label="Filter transactions by type" disabled={metadataStatus !== 'ready'} value={type} onChange={event => changeType(event.target.value)}>
            <option value="all">All types</option>
            {(metadata?.transactionTypes || []).map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
          </select>
          <select aria-label="Filter transactions by category" disabled={metadataStatus !== 'ready'} value={category} onChange={event => { setCategory(event.target.value); setPage(1) }}>
            <option value="all">All categories</option>
            {categories.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <label className="admin-date-filter">
            <span>Month</span>
            <input
              aria-label="Filter transactions by month"
              type="month"
              value={month}
              title="Select a full month; start and end dates are skipped"
              onChange={event => changeMonth(event.target.value)}
            />
          </label>
          <label className="admin-date-filter">
            <span>From</span>
            <input
              aria-label="From date"
              type="date"
              value={fromDate}
              disabled={Boolean(month)}
              title={month ? 'Clear month to use a date range' : undefined}
              onChange={event => { setFromDate(event.target.value); setPage(1) }}
            />
          </label>
          <label className="admin-date-filter">
            <span>To</span>
            <input
              aria-label="To date"
              type="date"
              value={toDate}
              disabled={Boolean(month)}
              title={month ? 'Clear month to use a date range' : undefined}
              onChange={event => { setToDate(event.target.value); setPage(1) }}
            />
          </label>
          <select aria-label="Sort transactions" value={sort} onChange={event => { setSort(event.target.value); setPage(1) }}>
            <option value="recently-added">Recently added</option>
            <option value="transaction-date">Transaction date</option>
          </select>
          <button type="submit" className="admin-button admin-button--primary">Search</button>
          <button type="button" className="admin-button admin-button--quiet" onClick={clearFilters}>Clear filters</button>
          {status === 'ready' && <div className="admin-result-count">{data.total} records</div>}
        </form>
        {status === 'loading' && <div className="admin-data-status" role="status">Loading transactions…</div>}
        {status === 'error' && <div className="admin-data-status admin-data-status--error" role="alert"><span>We couldn’t load the transaction list. {error}</span><button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button></div>}
        {status === 'ready' && (
          <>
            {transactions.length
              ? <TransactionTable scrollLabel="Transactions table" showMember={!memberId} transactions={transactions} onEdit={startEditing} onDelete={setRemoving} />
              : <EmptyState icon={ArrowLeftRight} title="No transactions found" description="There are no records matching these filters." />}
            <Pagination page={page} pageCount={pageCount} total={data.total} pageSize={data.pageSize} onChange={setPage} />
          </>
        )}
      </section>
      {removing && (
        <AdminActionDialog
          danger
          title="Delete this transaction?"
          description="This transaction will be removed from financial reports and totals. Any monthly dues it paid will be recalculated."
          detail={<>
            <strong>{formatTaka(removing.amount)} · {removing.category || 'Uncategorized'}</strong>
            <span>{formatDate(removing.date)}{(removing.memberName || removing.donorName) && ` · ${removing.memberName || removing.donorName}`}</span>
            {removing.note && <span>{removing.note}</span>}
          </>}
          actionLabel="Delete transaction"
          pendingLabel="Deleting transaction…"
          successTitle="Transaction deleted"
          onConfirm={removeRecord}
          onClose={() => setRemoving(null)}
        />
      )}
      {adding && transactionForm && (
        <div className="admin-dialog-backdrop">
          <section className="admin-dialog admin-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="add-transaction-title">
            <div className="admin-dialog-header">
              <div><h2 id="add-transaction-title">Add transaction</h2><p className="admin-mono">New transaction entry</p></div>
              <button type="button" className="admin-icon-button" aria-label="Close add transaction dialog" onClick={() => setAdding(false)} disabled={mutationStatus === 'saving'}><X size={18} /></button>
            </div>
            {cloneElement(transactionForm, { onSaved: () => { refetch(); setAdding(false); setSaveMessage('Transaction saved.') } })}
          </section>
        </div>
      )}
      {editing && (
        <div className="admin-dialog-backdrop">
          <section className="admin-dialog admin-dialog--wide" role="dialog" aria-modal="true" aria-labelledby="edit-transaction-title">
            <div className="admin-dialog-header">
              <div><h2 id="edit-transaction-title">Edit transaction</h2><p className="admin-mono">Transaction #{editing.id}</p></div>
              <button type="button" className="admin-icon-button" aria-label="Close edit transaction dialog" onClick={() => { setEditing(null); setMutationError('') }} disabled={mutationStatus === 'saving'}><X size={18} /></button>
            </div>
            <form onSubmit={saveEdit}>
              <div className="admin-form admin-form--transaction">
                <label>Date<input type="date" required value={editForm.date} onChange={event => {
                  setEditForm(current => ({ ...current, date: event.target.value, confirmMonthlyAmount: false, advanceThrough: '', dueYear: current.dueMonths.length ? current.dueYear : Number(event.target.value.slice(0, 4)) }))
                }} /></label>
                <label>Type<select required disabled={metadataStatus !== 'ready'} value={editForm.type} onChange={event => {
                  setEditForm(current => ({ ...current, type: event.target.value, category: '', dueMonths: [], confirmMonthlyAmount: false }))
                }}>{
                  Array.from(new Set([...(metadata?.transactionTypes || []), editForm.type].filter(Boolean))).map(value => <option key={value} value={value}>{value}</option>)
                }</select></label>
                <label>Category<select required disabled={metadataStatus !== 'ready'} value={editForm.category} onChange={event => {
                  setEditForm(current => ({ ...current, category: event.target.value, dueMonths: [], confirmMonthlyAmount: false }))
                }}>
                  <option value="">— Select —</option>
                  {Array.from(new Set([
                    ...(metadata?.transactionCategories || [])
                      .filter(item => !editForm.type || item.type === editForm.type)
                      .map(item => item.name),
                    ...(editForm.category ? [editForm.category] : []),
                  ])).map(name => <option key={name} value={name}>{name}</option>)}
                </select></label>
                {isMonthlyDueCategory && (
                  <>
                    <label className="admin-form--transaction-note">
                      Monthly dues months (optional)
                      <details className="admin-transaction-month-picker">
                        <summary title={editForm.dueMonths.map(month => MONTH_NAMES[month - 1]).join(', ')}>
                          {editForm.dueMonths.length
                            ? `${editForm.dueMonths.length} month${editForm.dueMonths.length === 1 ? '' : 's'} selected`
                            : 'Apply to oldest unpaid dues'}
                        </summary>
                        <div className="admin-transaction-month-options">
                          {MONTH_NAMES.map((month, index) => {
                            const monthNumber = index + 1
                            return (
                              <label key={month}>
                                <input
                                  type="checkbox"
                                  checked={editForm.dueMonths.includes(monthNumber)}
                                  onChange={event => updateForm('dueMonths', event.target.checked
                                    ? [...editForm.dueMonths, monthNumber].sort((a, b) => a - b)
                                    : editForm.dueMonths.filter(value => value !== monthNumber))}
                                />
                                {month}
                              </label>
                            )
                          })}
                        </div>
                      </details>
                      <small>{editForm.dueMonths.length
                        ? 'Confirm in the preview to split the payment evenly and update the member’s monthly amount.'
                        : 'Without a month selection, the payment covers the oldest unpaid dues first.'}</small>
                    </label>
                    {!editForm.dueMonths.length && (
                      <label><span>Reapply to oldest outstanding dues</span><input type="checkbox" checked={reapplyDues} onChange={event => setReapplyDues(event.target.checked)} /></label>
                    )}
                    {editForm.dueMonths.length > 0 && (
                      <label>Year for selected months<input type="number" min="2000" max="2200" required value={editForm.dueYear} onChange={event => updateForm('dueYear', event.target.value)} /></label>
                    )}
                  </>
                )}
                <label>Amount (Taka)<input type="number" min="0.01" step="0.01" required value={editForm.amount} onChange={event => updateForm('amount', event.target.value)} /></label>
                <label>Payment method<select required disabled={metadataStatus !== 'ready'} value={editForm.paymentMethod} onChange={event => updateForm('paymentMethod', event.target.value)}>{
                  Array.from(new Set([...(metadata?.paymentMethods || []), editForm.paymentMethod].filter(Boolean))).map(value => <option key={value} value={value}>{value}</option>)
                }</select></label>
                <label>Member or donor / payee name
                  <div className="transaction-member-search">
                    <input maxLength={500} value={editForm.donorName} onChange={event => {
                      const donorName = event.target.value
                      setEditForm(current => ({ ...current, donorName, memberId: null, confirmMonthlyAmount: false }))
                      setEditMemberQuery(donorName)
                    }} />
                    {editMemberSuggestions.length > 0 && (
                      <div id="edit-transaction-member-suggestions" className="transaction-member-suggestions" role="listbox" aria-label="Matching members">
                        {editMemberSuggestions.map(member => (
                          <button
                            type="button"
                            key={member.id}
                            role="option"
                            aria-selected={false}
                            onClick={() => {
                              setEditForm(current => ({ ...current, donorName: member.fullName, memberId: member.id, confirmMonthlyAmount: false }))
                              setEditMemberQuery('')
                              setEditMemberSuggestions([])
                              setEditMemberSearchStatus('idle')
                            }}
                          >
                            <strong>{member.fullName}</strong>
                            {member.memberCode && <small>{member.memberCode}</small>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </label>
                {editForm.memberId && editForm.memberId !== editing.memberId && (
                  <small className="transaction-member-search-status">This payment will be assigned to {editForm.donorName} when you save.</small>
                )}
                {editMemberSearchStatus === 'loading' && <small className="transaction-member-search-status" role="status">Searching members…</small>}
                {isMonthlyDueCategory && !editForm.memberId && editForm.donorName.trim() && (
                  <small className="transaction-member-search-status">Choose a member from the search results to link this payment.</small>
                )}
                {editMemberSearchStatus === 'error' && <small className="transaction-member-search-status transaction-member-search-status--error" role="alert">{editMemberSearchError}</small>}
                <label className="admin-form--transaction-note">Description<textarea rows={3} maxLength={5000} placeholder={editing.description || editForm.category} value={editForm.note} onChange={event => updateForm('note', event.target.value)} /></label>
              </div>
              {isMonthlyDueCategory && (allocationChanged
                ? <DuesPaymentPreview row={editForm} transactionId={editing.id} onAdvanceThrough={value => updateForm('advanceThrough', value)} onConfirmMonthlyAmount={value => updateForm('confirmMonthlyAmount', value)} />
                : editing.allocations?.length > 0 && <p>Currently applied to {editing.allocations.map(formatDuesAllocation).join(', ')}.</p>)}
              {metadataStatus === 'loading' && <div className="admin-data-status" role="status">Loading form choices…</div>}
              {metadataStatus === 'error' && <div className="admin-data-status admin-data-status--error" role="alert">We couldn’t load the choices for this form. {metadataError}</div>}
              {mutationError && <div className="admin-data-status admin-data-status--error" role="alert">{mutationError}</div>}
              <div className="admin-dialog-actions">
                <button type="button" className="admin-button admin-button--quiet" onClick={() => { setEditing(null); setMutationError('') }} disabled={mutationStatus === 'saving'}>Cancel</button>
                <button type="submit" className="admin-button admin-button--primary" disabled={mutationStatus === 'saving' || metadataStatus !== 'ready'}>{mutationStatus === 'saving' ? 'Saving…' : 'Save changes'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
