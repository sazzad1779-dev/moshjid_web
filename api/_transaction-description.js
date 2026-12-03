export function transactionDescription(note, category, type) {
  if (note?.trim()) return note.trim()
  const name = category?.trim()
  if (!name) return type === 'expense' ? 'Expense' : 'Transaction'
  if (type === 'income' && /^imam hadi?ya$/i.test(name)) return 'Imam Hadiya payment'
  return type === 'expense' && !/\bexpenses?$/i.test(name) ? name + ' expense' : name
}
