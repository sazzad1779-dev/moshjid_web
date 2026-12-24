import React from 'react'

export default function TransactionFilters({
  search, onSearchChange,
  type, onTypeChange,
  category, onCategoryChange,
  categories,
  month, onMonthChange,
  dateStart, onDateStartChange,
  dateEnd, onDateEndChange,
}) {
  const fullMonth = Boolean(month)
  return (
    <div className="transaction-filters">
      <label className="transaction-filters__search">
        Search
        <input
          type="search"
          placeholder="Category or date"
          value={search}
          onChange={event => onSearchChange(event.target.value)}
        />
      </label>
      <label>
        Type
        <select value={type} onChange={event => onTypeChange(event.target.value)}>
          <option value="all">All types</option>
          <option value="income">Income</option>
          <option value="expense">Expense</option>
        </select>
      </label>
      <label>
        Category
        <select value={category} onChange={event => onCategoryChange(event.target.value)}>
          <option value="all">All categories</option>
          {categories.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label>
        Month
        <input
          type="month"
          value={month}
          onChange={event => onMonthChange(event.target.value)}
          title="Select a full month; start and end dates are skipped"
        />
      </label>
      <label>
        From
        <input
          type="date"
          value={dateStart}
          disabled={fullMonth}
          title={fullMonth ? 'Clear month to use a date range' : undefined}
          onChange={event => onDateStartChange(event.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={dateEnd}
          disabled={fullMonth}
          title={fullMonth ? 'Clear month to use a date range' : undefined}
          onChange={event => onDateEndChange(event.target.value)}
        />
      </label>
    </div>
  )
}
