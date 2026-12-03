import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, CircleDollarSign, RefreshCw, Search, Users, Wallet } from 'lucide-react'
import useAdminResource from '../../hooks/useAdminResource.js'
import { formatDuesAmount } from '../../utils/formatters.js'
import MemberDues from './MemberDues.jsx'
import AdminActionDialog from './AdminActionDialog.jsx'
import { readJsonResponse } from '../../utils/requestErrors.js'
import { EmptyState, PAGE_SIZE, PageTitle, Pagination, StatCard } from './AdminShared.jsx'

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December']
const SEARCH_DELAY_MS = 500

export default function AdminDonations() {
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const { data, status, error, refetch } = useAdminResource('dues-matrix', { year, page, pageSize: PAGE_SIZE, search })
  const [selectedMember, setSelectedMember] = useState(null)
  const [refreshOpen, setRefreshOpen] = useState(false)

  const members = data?.members || []
  const monthNames = data?.monthNames || MONTH_NAMES
  const pageCount = data?.pageCount || 1

  const changeYear = event => {
    setYear(event.target.value)
    setPage(1)
    setSelectedMember(null)
  }

  useEffect(() => {
    const nextSearch = searchInput.trim()
    if (nextSearch === search) return
    const timeout = setTimeout(() => {
      setSearch(nextSearch)
      setPage(1)
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timeout)
  }, [searchInput, search])

  const refreshFromTransactions = async () => {
    const response = await fetch('/api/admin-data?resource=dues-refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60000),
    })
    const result = await readJsonResponse(response, 'We couldn’t refresh monthly dues. Try again. If the problem continues, contact the site administrator.')
    setSelectedMember(null)
    refetch()
    const { insertedDues, linkedTransactions } = result
    return insertedDues || linkedTransactions
      ? `Monthly records added: ${insertedDues}. Payments linked: ${linkedTransactions}.`
      : 'There were no new monthly records or payments to link.'
  }

  return (
    <>
      <PageTitle title="Monthly dues" description="A complete member-by-member view of dues and payments." />
      {refreshOpen && (
        <AdminActionDialog
          title="Refresh monthly dues?"
          description="Check recorded Imam Hadiya payments and link any missing entries to their transaction month."
          actionLabel="Refresh dues"
          pendingLabel="Refreshing dues…"
          successTitle="Monthly dues refresh complete"
          onConfirm={refreshFromTransactions}
          onClose={() => setRefreshOpen(false)}
        />
      )}
      {data && (
        <div className="admin-stat-grid">
          <StatCard label="Members" value={data.summary.memberCount} note={data.year} icon={Users} tone="blue" />
          <StatCard label="Total due" value={formatDuesAmount(data.summary.totalDue)} note={data.year} icon={CalendarDays} tone="purple" />
          <StatCard label="Total paid" value={formatDuesAmount(data.summary.totalPaid)} note={data.year} icon={CircleDollarSign} tone="green" />
          <StatCard label="Outstanding" value={formatDuesAmount(data.summary.balance)} note={data.year} icon={Wallet} tone="amber" />
        </div>
      )}
      <section className="admin-panel admin-list-panel">
        <div className="admin-panel-heading admin-donation-heading">
          <div><h2>Monthly dues sheet</h2><p>Select a member for a full breakdown.</p></div>
          <div className="admin-donation-filters">
            <label className="admin-select-label">Year<select value={year} onChange={changeYear}>{Array.from({ length: 7 }, (_, index) => String(new Date().getFullYear() - index)).map(option => <option key={option}>{option}</option>)}</select></label>
            <button type="button" className="admin-button admin-button--quiet" onClick={() => setRefreshOpen(true)}>
              <RefreshCw size={15} aria-hidden="true" />Refresh from transactions
            </button>
          </div>
        </div>
        <div className="admin-donation-toolbar">
          <label className="admin-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" value={searchInput} onChange={event => setSearchInput(event.target.value)} maxLength={100} placeholder="Search name, member code, or phone" aria-label="Search members" />
          </label>
          <span className="admin-donation-hint">Green: paid · Amber: partial · Red: unpaid · —: before dues start or a future month</span>
        </div>

        {status === 'loading' && <div className="admin-data-status" role="status">Loading monthly dues…</div>}
        {status === 'error' && <div className="admin-data-status admin-data-status--error" role="alert"><span>We couldn’t load monthly dues. {error}</span><button type="button" className="admin-button admin-button--quiet" onClick={refetch}>Retry</button></div>}
        {status === 'ready' && selectedMember && (
          <div className="admin-dialog-backdrop" onMouseDown={event => {
            if (event.target === event.currentTarget) setSelectedMember(null)
          }}>
            <section className="admin-dialog admin-dialog--wide" role="dialog" aria-modal="true">
              <div className="admin-dialog-header">
                <div><h2>Member dues</h2><p className="admin-mono">{selectedMember.memberName} · {year}</p></div>
                <button type="button" className="admin-icon-button" aria-label="Close" onClick={() => setSelectedMember(null)}>×</button>
              </div>
              <p><Link className="text-link" to={`/admin/members/${selectedMember.memberId}?year=${year}`}>View member history</Link></p>
              <MemberDues member={selectedMember} year={year} monthNames={monthNames} />
            </section>
          </div>
        )}

        {status === 'ready' && (members.length ? (
          <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Monthly dues table">
            <table className="admin-table admin-donation-table">
              <thead>
                <tr>
                  <th>Member</th>
                  {monthNames.map(name => <th key={name} title={name}>{name.slice(0,3)}</th>)}
                  <th className="admin-align-right">Balance</th>
                  <th className="admin-align-right">Total paid</th>
                </tr>
              </thead>
              <tbody>
                {members.map(member => (
                  <tr key={member.memberId}>
                    <td>
                      <button type="button" className="admin-dues-member-link" onClick={() => setSelectedMember(member)} aria-label={`View dues for ${member.memberName}`}>
                        <span className="admin-avatar">{member.memberName.split(' ').map(part => part[0]).slice(0, 2).join('')}</span>
                        <span><strong>{member.memberName}</strong><small className="admin-mono">{member.memberCode || member.memberId}</small></span>
                      </button>
                    </td>
                    {monthNames.map((name, index) => {
                      const monthNumber = index + 1
                      const monthData = member.months[monthNumber]
                      const balance = monthData && monthData.status !== 'paid' && monthData.status !== 'waived'
                        ? Math.max(0, monthData.amountDue - monthData.amountPaid)
                        : 0
                      return (
                        <td key={name} className="admin-dues-month-cell">
                          {monthData ? (
                            <div className="admin-dues-month-content" title={`${name}: ${monthData.status}, due ${formatDuesAmount(monthData.amountDue)}, paid ${formatDuesAmount(monthData.amountPaid)}${monthData.dueDate ? `, due date ${monthData.dueDate}` : ''}`}>
                              <span className={`admin-status admin-status--${monthData.status}`}>{monthData.status}</span>
                              <small>{monthData.status === 'waived' ? 'Waived' : monthData.status === 'paid' ? formatDuesAmount(monthData.amountPaid) : `${formatDuesAmount(balance)} left`}</small>
                            </div>
                          ) : <span className="admin-dues-no-record" title={`No ${name} due record`}>—</span>}
                        </td>
                      )
                    })}
                    <td className="admin-align-right admin-dues-balance">{formatDuesAmount(member.balance)}</td>
                    <td className="admin-align-right admin-paid-amount">{formatDuesAmount(member.totalPaid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={CalendarDays} title={search ? 'No matching members' : 'No members found'} description={search ? 'Try another name, member code, or phone number.' : `There are no active members or recorded dues for ${year}.`} />)}
        {status === 'ready' && <Pagination page={page} pageCount={pageCount} total={data.total} pageSize={data.pageSize} onChange={setPage} />}
      </section>
    </>
  )
}
