import React, { useEffect, useState } from 'react'

import { formatDate, formatDuesAmount, formatMonthLabel } from '../utils/formatters.js'
const statusLabel = { paid: 'Will be paid', partial: 'Will be partially paid', applied: 'Will receive payment' }

export function duesPreviewPayment(row, transactionId) {
  const { memberId, donorName, date, amount, dueMonths, dueYear, advanceThrough } = row
  const value = String(Number(amount))
  const name = memberId ? '' : donorName.trim()
  const year = Number(dueYear || date.slice(0, 4))
  if ((!memberId && !name) || !date || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)
      || Number(value) <= 0 || (dueMonths.length && (!Number.isInteger(year) || year < 2000 || year > 2200))) return null
  return {
    memberId: memberId || '', name, date, amount: value, months: dueMonths, year, transactionId,
    advanceThrough: dueMonths.length ? undefined : advanceThrough,
  }
}

export function useDuesPreviews(payments) {
  const body = payments.some(Boolean) ? JSON.stringify({ rows: payments }) : ''
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!body) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/dues-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        })
        if (!response.ok) throw new Error('Preview request failed')
        const { previews } = await response.json()
        if (!controller.signal.aborted) setResult({ body, previews })
      } catch {
        if (!controller.signal.aborted) setResult({ body, error: 'Dues preview is unavailable.' })
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [body])

  return payments.map((payment, index) => {
    if (!payment) return null
    if (result?.body !== body) return { loading: true }
    return result.error ? { error: result.error } : result.previews[index]
  })
}

export default function DuesPaymentPreview({ row, transactionId, onAdvanceThrough }) {
  const [preview] = useDuesPreviews([duesPreviewPayment(row, transactionId)])
  return <DuesAllocationPreview row={row} preview={preview} onAdvanceThrough={onAdvanceThrough} />
}

export function DuesAllocationPreview({ row, preview, onAdvanceThrough }) {
  const hasRemainder = Number(preview?.remaining) > 0
  const showAdvance = !row.dueMonths.length && (row.advanceThrough || (hasRemainder && !preview.needsMonthlyAmount))
  const firstAllocation = preview?.months?.[0]?.period
  const skipsOlderMonths = row.dueMonths.length > 0 && firstAllocation
    && preview.outstanding?.some(({ period }) => period < firstAllocation)
  return (
    <div className="dues-payment-preview">
      <div role="status">
        {!preview && <span>Enter a member name and amount to preview the dues months.</span>}
        {preview?.loading && <span>Calculating dues months…</span>}
        {preview?.error && <span>{preview.error}</span>}
        {preview?.months?.length > 0 && (
          <>
            <strong>{formatDuesAmount(row.amount)} received on {formatDate(row.date)}</strong>
            <ul>
              {preview.months.map(({ period, amount, status }) => (
                <li key={period}>
                  <strong>{formatMonthLabel(period)}</strong> · {formatDuesAmount(amount)}
                  <span className={`dues-payment-preview__${status}`}>{statusLabel[status]}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {skipsOlderMonths && <p>Earlier months will still have an outstanding balance.</p>}
        {preview?.waivedSelection && <p>Remove waived months from the selection.</p>}
        {hasRemainder && (
          <p>
            {formatDuesAmount(preview.remaining)} unallocated. {row.dueMonths.length
              ? 'Select more months or adjust the payment amount.'
              : preview.needsMonthlyAmount ? 'Set a monthly amount for this member or choose the dues months.'
                : 'Choose how far ahead to apply the payment.'}
          </p>
        )}
      </div>
      {showAdvance && (
        <label>Apply through month
          <input type="month" max="2200-12" min={row.date.slice(0, 7)}
            value={row.advanceThrough || ''} onChange={event => onAdvanceThrough(event.target.value === row.date.slice(0, 7) ? '' : event.target.value)} />
        </label>
      )}
      {preview?.outstanding?.length > 0 && (
        <details>
          <summary>Balances before this payment</summary>
          <ul>{preview.outstanding.map(({ period, balance }) => (
            <li key={period}>{formatMonthLabel(period)} · {formatDuesAmount(balance)} outstanding</li>
          ))}</ul>
        </details>
      )}
    </div>
  )
}
