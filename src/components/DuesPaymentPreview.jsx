import React, { useEffect, useState } from 'react'

const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const taka = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const statusLabel = { paid: 'Will be paid', partial: 'Will be partially paid', waived: 'Waived', applied: 'Will receive payment' }

export function duesPreviewPayment(row, isDue) {
  const { memberId, donorName, date, amount, dueMonths, dueYear } = row
  const value = String(Number(amount))
  const name = memberId ? '' : donorName.trim()
  const year = Number(dueYear || date.slice(0, 4))
  if (!isDue || (!memberId && !name) || !date || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)
      || Number(value) <= 0 || (dueMonths.length && (!Number.isInteger(year) || year < 2000 || year > 2200))) return null
  return { memberId, name, date, amount: value, months: dueMonths, year }
}

export function useDuesPreviews(payments) {
  const ready = payments.filter(Boolean)
  const body = ready.length ? JSON.stringify({ rows: ready }) : ''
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

  if (!body) return []
  let index = 0
  return payments.map(payment => {
    if (!payment) return null
    if (result?.body !== body) return { loading: true }
    return result.previews ? result.previews[index++] : { error: result.error }
  })
}

export default function DuesPaymentPreview({ preview }) {
  const months = preview?.months?.filter(item => Number(item.amount) > 0)
  return (
    <div className="dues-payment-preview" role="status">
      {!preview && <span>Enter a member name and amount to preview the dues months.</span>}
      {preview?.loading && <span>Calculating dues months…</span>}
      {preview?.error && <span>{preview.error}</span>}
      {months?.length > 0 && (
        <>
          <strong>Dues payment preview</strong>
          <ul>
            {months.map(({ period, amount, status }) => (
              <li key={period}>
                <strong>{monthLabel.format(new Date(period))}</strong> · ৳{taka.format(Number(amount))}
                <span className={`dues-payment-preview__${status}`}>{statusLabel[status]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
