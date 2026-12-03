import React from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import useAdminResource from '../../hooks/useAdminResource.js'
import { PageTitle } from './AdminShared.jsx'
import AdminTransactions from './AdminTransactions.jsx'
import MemberDues from './MemberDues.jsx'

function MemberHistory({ memberId }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const currentYear = new Date().getFullYear()
  const year = searchParams.get('year') || String(currentYear)
  const { data, status, error, refetch } = useAdminResource('dues-matrix', { member: memberId, year, pageSize: 1 })
  const member = data?.members[0]
  const path = `/admin/members/${memberId}`

  return (
    <>
      <PageTitle title={member?.memberName || 'Member history'} action={<Link className="text-link" to="/admin/members">Back to members</Link>} />
      {status === 'error' && (
        <div className="admin-data-status admin-data-status--error" role="alert">
          <span>{error}</span>
          <button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button>
        </div>
      )}
      <section className="admin-panel admin-list-panel" aria-labelledby="member-monthly-dues">
        <div className="admin-panel-heading admin-donation-heading">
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
        {status === 'loading' && <p role="status">Loading monthly dues…</p>}
        {status === 'ready' && (member
          ? <MemberDues member={member} year={data.year} monthNames={data.monthNames} transactionPath={`${path}?year=${year}&dueMonth=`} />
          : <p>Member profile unavailable.</p>)}
      </section>
      {member && (
        <AdminTransactions key={searchParams.get('dueMonth') || 'all'} memberId={memberId} onChanged={refetch} />
      )}
    </>
  )
}

export default function AdminMemberHistory() {
  const { memberId } = useParams()
  return <MemberHistory key={memberId} memberId={memberId} />
}
