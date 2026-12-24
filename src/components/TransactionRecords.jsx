import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import useAdminResource from '../hooks/useAdminResource.js'
import useTransactionDetails from '../hooks/useTransactionDetails.js'
import { useAuth } from '../hooks/useAuth.js'
import { formatDate, formatDuesAllocation, formatTaka } from '../utils/formatters.js'
import StatusDot from './StatusDot.jsx'

function statusTone(status) {
  const value = String(status || '').toLowerCase()
  if (/confirm|paid|complete|success|active/.test(value)) return 'positive'
  if (/pending|due|partial/.test(value)) return 'warning'
  if (/cancel|fail|reject|void|refund/.test(value)) return 'negative'
  return 'neutral'
}

function TransactionDetailsContent({ transaction }) {
  const fields = [
    { label: 'Member / donor', value: transaction.memberName || transaction.donorName },
    { label: 'Payment method', value: transaction.paymentMethod === 'bkash' ? 'bKash' : transaction.paymentMethod },
    { label: 'Status', value: transaction.status, status: true },
    { label: 'Receipt', value: transaction.receiptNumber, mono: true },
  ]
  const allocations = transaction.allocations || []

  return (
    <div className="transaction-record__details">
      {transaction.description && (
        <p className="transaction-record__description">
          <span>Description</span>
          {transaction.description}
        </p>
      )}
      <dl className="transaction-record__meta">
        {fields.filter(field => field.value).map(field => (
          <div key={field.label} className="transaction-record__field">
            <dt>{field.label}</dt>
            <dd className={field.mono ? 'transaction-record__mono' : undefined}>
              {field.status
                ? <span className="transaction-record__status" data-tone={statusTone(field.value)}>{field.value}</span>
                : field.value}
            </dd>
          </div>
        ))}
        {allocations.length > 0 && (
          <div className="transaction-record__field transaction-record__field--wide">
            <dt>Applied to dues</dt>
            <dd className="transaction-record__dues">
              {allocations.map((allocation, index) => (
                <span key={index} className="transaction-record__dues-chip">{formatDuesAllocation(allocation)}</span>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}

function TransactionDetails({ id }) {
  const { data, status, error, refetch } = useAdminResource('transactions', { id, pageSize: 1 })

  if (status === 'error') {
    return (
      <p className="transaction-record__message" role="alert">
        {error} <button type="button" className="transaction-record__retry" onClick={refetch}>Try again</button>
      </p>
    )
  }
  if (status !== 'ready') {
    return <p className="transaction-record__message" role="status">Loading transaction details…</p>
  }

  const transaction = data.rows[0]
  if (!transaction) {
    return <p className="transaction-record__message" role="status">This transaction is no longer available.</p>
  }

  return <TransactionDetailsContent transaction={transaction} />
}

export default function TransactionRecords({ rows, emptyText = 'No transactions match these filters.', alwaysShowDetails = false, className = '' }) {
  const { loading, authenticated, role } = useAuth()
  const [openId, setOpenId] = useState(null)
  const canViewDetails = authenticated && ['admin', 'super_admin'].includes(role)
  const visibleIds = useMemo(
    () => (alwaysShowDetails ? rows.map(row => row.id).filter(Boolean) : []),
    [alwaysShowDetails, rows]
  )
  const details = useTransactionDetails(visibleIds, canViewDetails && alwaysShowDetails)

  if (!rows.length) return <p className="table-empty">{emptyText}</p>

  const showBulkDetails = alwaysShowDetails && canViewDetails

  return (
    <>
      {!loading && !canViewDetails && (
        <p className="transaction-records__hint">Member and payment details are available in the <Link className="text-link" to="/admin">admin workspace</Link>.</p>
      )}
      {showBulkDetails && details.status === 'error' && (
        <p role="alert" className="transaction-records__hint">
          {details.error} <button type="button" className="transaction-record__retry" onClick={details.refetch}>Try again</button>
        </p>
      )}
      {showBulkDetails && details.status === 'loading' && (
        <p className="transaction-records__hint" role="status">Loading transaction details…</p>
      )}
      <ul className={`transaction-records ${className}`.trim()}>
        {rows.map((row, index) => {
          const id = row.id ? String(row.id) : ''
          const open = !alwaysShowDetails && canViewDetails && openId === id
          const amount = formatTaka(row.amount)
          const transaction = showBulkDetails ? details.byId[id] : null

          return (
            <li key={`${id}-${index}`} className="transaction-record" data-type={row.type}>
              <div className="transaction-record__summary">
                <div className="transaction-record__main">
                  <div className="transaction-record__heading">
                    <strong className="transaction-record__category">{row.category}</strong>
                    <time className="transaction-record__date" dateTime={row.date}>{formatDate(row.date)}</time>
                  </div>
                </div>
                <div className="transaction-record__amount" data-type={row.type}>
                  {row.type === 'income' || row.type === 'expense' ? <StatusDot type={row.type} /> : <span>Other</span>}
                  <strong>{amount}</strong>
                </div>
              </div>
              {!alwaysShowDetails && canViewDetails && id && (
                <button type="button" className="text-link transaction-record__toggle" aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} details for ${row.category}, ${formatDate(row.date)}, ${amount}`}
                  onClick={() => setOpenId(open ? null : id)}>
                  {open ? 'Hide details' : 'View details'}
                </button>
              )}
              {open && <TransactionDetails key={id} id={id} />}
              {transaction && <TransactionDetailsContent transaction={transaction} />}
            </li>
          )
        })}
      </ul>
    </>
  )
}
