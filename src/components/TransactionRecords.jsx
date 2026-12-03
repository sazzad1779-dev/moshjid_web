import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import useAdminResource from '../hooks/useAdminResource.js'
import { useAuth } from '../hooks/useAuth.js'
import { formatDate, formatDuesAllocation, formatTaka } from '../utils/formatters.js'
import StatusDot from './StatusDot.jsx'

function TransactionDetails({ id }) {
  const { data, status, error, refetch } = useAdminResource('transactions', { id, pageSize: 1 })

  if (status === 'error') {
    return <div role="alert">{error} <button type="button" onClick={refetch}>Try again</button></div>
  }
  if (status !== 'ready') return <p role="status">Loading transaction details…</p>

  const transaction = data.rows[0]
  if (!transaction) return <p role="status">This transaction is no longer available.</p>

  const fields = [
    ['Member / donor', transaction.memberName || transaction.donorName],
    ['Payment method', transaction.paymentMethod === 'bkash' ? 'bKash' : transaction.paymentMethod],
    ['Status', transaction.status],
    ['Receipt', transaction.receiptNumber],
    ['Applied to dues', transaction.allocations?.map(formatDuesAllocation).join(', ')],
  ]

  return (
    <div className="transaction-record__details">
      {transaction.description && <p><strong>Description</strong><br />{transaction.description}</p>}
      <dl>
        {fields.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </div>
  )
}

export default function TransactionRecords({ rows, emptyText = 'No transactions match these filters.' }) {
  const { loading, authenticated, role } = useAuth()
  const [openId, setOpenId] = useState(null)
  const canViewDetails = authenticated && ['admin', 'super_admin'].includes(role)

  if (!rows.length) return <p className="table-empty">{emptyText}</p>

  return (
    <>
      {!loading && !canViewDetails && (
        <p className="transaction-records__hint">Member and payment details are available in the <Link className="text-link" to="/admin">admin workspace</Link>.</p>
      )}
      <ul className="transaction-records">
        {rows.map((row, index) => {
          const id = row.id ? String(row.id) : ''
          const open = canViewDetails && openId === id
          const amount = formatTaka(row.amount)

          return (
            <li key={`${id}-${index}`} className="transaction-record">
              <div className="transaction-record__summary">
                <div>
                  <strong>{row.category}</strong>
                  <time dateTime={row.date}>{formatDate(row.date)}</time>
                </div>
                <div className="transaction-record__amount" data-type={row.type}>
                  <strong>{amount}</strong>
                  {row.type === 'income' || row.type === 'expense' ? <StatusDot type={row.type} /> : <span>Other</span>}
                </div>
              </div>
              {canViewDetails && id && (
                <button type="button" className="text-link transaction-record__toggle" aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} details for ${row.category}, ${formatDate(row.date)}, ${amount}`}
                  onClick={() => setOpenId(open ? null : id)}>
                  {open ? 'Hide details' : 'View details'}
                </button>
              )}
              {open && <TransactionDetails key={id} id={id} />}
            </li>
          )
        })}
      </ul>
    </>
  )
}
