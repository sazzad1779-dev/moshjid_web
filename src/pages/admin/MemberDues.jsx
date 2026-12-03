import React from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays } from 'lucide-react'
import { formatDuesAmount } from '../../utils/formatters.js'
import { EmptyState } from './AdminShared.jsx'

export default function MemberDues({ member, year, monthNames, transactionPath = `/admin/transactions?member=${member.memberId}&dueMonth=` }) {
  const memberMonths = Object.values(member.months).sort((a, b) => a.month - b.month)
  const outstanding = memberMonths.filter(month => month.status !== 'paid' && month.status !== 'waived').length

  return (
    <>
      <div className="admin-dues-member-meta">
        <span>{member.phone || 'No phone number'}</span>
        <span>{member.email || 'No email address'}</span>
        <span>Monthly amount: {member.monthlyAmount === null ? '—' : formatDuesAmount(member.monthlyAmount)}</span>
        <span>Last payment: {member.lastPaymentDate || '—'}</span>
      </div>
      <div className="admin-dues-detail-stats">
        <div><span>Total due</span><strong>{formatDuesAmount(member.totalDue)}</strong></div>
        <div><span>Total paid</span><strong className="is-paid">{formatDuesAmount(member.totalPaid)}</strong></div>
        <div><span>Balance</span><strong className="is-balance">{formatDuesAmount(member.balance)}</strong></div>
      </div>
      <div className="admin-dues-detail-heading"><strong>Monthly breakdown</strong><span>{outstanding ? `${outstanding} month${outstanding === 1 ? '' : 's'} outstanding` : 'No outstanding months'}</span></div>
      {member.totalPaid > 0 && <p className="admin-help-text">Select a paid amount to see its transactions.</p>}
      {memberMonths.length ? (
        <div className="admin-table-scroll" role="region" aria-label="Monthly dues table" tabIndex={0}>
          <table className="admin-table admin-dues-detail-table">
            <thead><tr><th>Month</th><th>Status</th><th className="admin-align-right">Due</th><th className="admin-align-right">Paid</th><th className="admin-align-right">Balance</th></tr></thead>
            <tbody>{memberMonths.map(month => (
              <tr key={month.month}>
                <td>{monthNames[month.month - 1]}</td>
                <td><span className={`admin-status admin-status--${month.status}`}>{month.status}</span>{month.status === 'waived' && month.waivedReason && <small className="admin-mono admin-waived-reason">{month.waivedReason}</small>}</td>
                <td className="admin-align-right">{formatDuesAmount(month.amountDue)}</td>
                <td className="admin-align-right admin-paid-amount">
                  {month.amountPaid > 0 ? (
                    <Link
                      className="text-link"
                      aria-label={`View payments for ${member.memberName}, ${monthNames[month.month - 1]} ${year}`}
                      to={`${transactionPath}${year}-${String(month.month).padStart(2, '0')}`}
                    >
                      {formatDuesAmount(month.amountPaid)}
                    </Link>
                  ) : '—'}
                </td>
                <td className="admin-align-right">{month.status === 'waived' || month.status === 'paid' ? formatDuesAmount(0) : formatDuesAmount(Math.max(0, month.amountDue - month.amountPaid))}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState icon={CalendarDays} title="No dues started this year" description="Confirmed Imam Hadya payments will appear here once recorded." />}
    </>
  )
}
