import React, { useEffect, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import useAdminResource from '../../hooks/useAdminResource.js'
import { PageTitle } from './AdminShared.jsx'
import AdminTransactions from './AdminTransactions.jsx'
import MemberDues from './MemberDues.jsx'

function MemberHistory({ memberId }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const year = searchParams.get('year') || String(new Date().getFullYear())
  const dueMonth = searchParams.get('dueMonth')
  const showTransactions = searchParams.get('view') === 'transactions' || Boolean(dueMonth)
  const { data, status, error, refetch } = useAdminResource('dues-matrix', { member: memberId, year, pageSize: 1 })
  const member = data?.members[0]
  const duesUrl = `/admin/members/${memberId}?year=${encodeURIComponent(year)}`
  const transactionsUrl = duesUrl + '&view=transactions'
  const transactionsTab = useRef(null)

  useEffect(() => {
    if (dueMonth) transactionsTab.current?.focus()
  }, [dueMonth])

  return (
    <div className="admin-member-history">
      <PageTitle title={member?.memberName || 'Member history'} action={
        <Link className="text-link" to="/admin/members"><ArrowLeft size={16} aria-hidden="true" />Back to members</Link>
      } />
      <nav className="admin-history-nav" aria-label="Member history">
        <Link to={duesUrl} aria-current={showTransactions ? undefined : 'page'}>Monthly dues</Link>
        <Link ref={transactionsTab} to={transactionsUrl} aria-current={showTransactions ? 'page' : undefined}>Transactions</Link>
      </nav>
      {status === 'error' && (
        <div className="admin-data-status admin-data-status--error" role="alert">
          <span>{error}</span>
          <button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button>
        </div>
      )}
      {status === 'loading' && !member && <div className="admin-data-status" role="status">Loading member history…</div>}
      {status === 'ready' && !member && <div className="admin-data-status">Member profile unavailable.</div>}
      {showTransactions && member && (
        <AdminTransactions key={dueMonth || 'all'} memberId={memberId} onChanged={refetch} />
      )}
      {!showTransactions && (member || status === 'error') && (
        <section className="admin-panel admin-member-dues" aria-labelledby="member-monthly-dues">
          <div className="admin-panel-heading">
            <h2 id="member-monthly-dues">Monthly dues</h2>
            <form key={year} className="admin-batch-tools" onSubmit={event => {
              event.preventDefault()
              setSearchParams({ year: new FormData(event.currentTarget).get('year') })
            }}>
              <label className="admin-select-label">Year
                <input name="year" type="number" min="2000" max="2200" required defaultValue={year} />
              </label>
              <button type="submit" className="admin-button admin-button--quiet">Show year</button>
            </form>
          </div>
          {status === 'loading' && <div className="admin-data-status" role="status">Loading monthly dues…</div>}
          {status === 'ready' && member && (
            <MemberDues member={member} year={data.year} monthNames={data.monthNames} transactionPath={transactionsUrl + '&dueMonth='} />
          )}
        </section>
      )}
    </div>
  )
}

export default function AdminMemberHistory() {
  const { memberId } = useParams()
  return <MemberHistory key={memberId} memberId={memberId} />
}
