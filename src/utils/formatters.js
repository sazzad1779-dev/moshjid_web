export const formatTaka = (amount) => {
  if (amount === null || amount === undefined) return '৳0'
  return '৳' + Math.round(amount).toLocaleString('en-IN')
}

export const formatMonthLabel = (monthKey) => {
  if (!monthKey) return 'Select month'
  const [year, month] = monthKey.split('-')
  const date = new Date(Number(year), Number(month) - 1, 1)
  return date.toLocaleString('en', { month: 'long', year: 'numeric' })
}

export const formatDate = (dateStr) => {
  if (!dateStr) return '-'
  const dateOnly = typeof dateStr === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr)
  const d = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(dateStr)
  if (isNaN(d)) return dateStr
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

export const formatPercent = (value, decimals = 1) => {
  if (!isFinite(value)) return '0%'
  return value.toFixed(decimals) + '%'
}
export const formatDuesAmount = amount => '৳' + Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })

export const formatDuesAllocation = ({ period, amount }) => `${formatMonthLabel(period)} · ${formatDuesAmount(amount)}`
