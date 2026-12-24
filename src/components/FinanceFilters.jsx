import React from 'react'

export default function FinanceFilters({
  type, onTypeChange,
  category, onCategoryChange,
  categories = [],
  dateStart, onDateStartChange,
  dateEnd, onDateEndChange,
  minDate, maxDate,
}) {
  return (
    <div className="transaction-filters transaction-filters--compact">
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
          {categories.map(item => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </label>
      <label>
        From
        <input
          type="date"
          value={dateStart}
          min={minDate}
          max={maxDate}
          onChange={event => onDateStartChange(event.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={dateEnd}
          min={minDate}
          max={maxDate}
          onChange={event => onDateEndChange(event.target.value)}
        />
      </label>
    </div>
  )
}
