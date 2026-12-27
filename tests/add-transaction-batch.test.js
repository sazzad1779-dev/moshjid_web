import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { saveTransactionBatch } from '../api/add-transaction-batch.js'

test('invalid values identify the batch row before accessing the database', async () => {
  const valid = { date: '2026-11-29', type: 'income', category: 'Friday Collection', amount: '50.25', paymentMethod: 'cash' }
  const pool = { connect: () => assert.fail('Invalid rows must not access the database') }
  for (const fields of [
    { date: '2026-02-30' }, { amount: '50oops' }, { amount: '0' }, { dueMonths: [1], dueYear: '2026' },
    { confirmMonthlyAmount: 'yes' }, { confirmMonthlyAmount: true },
  ]) {
    await assert.rejects(saveTransactionBatch(pool, { id: randomUUID() }, randomUUID(), [valid, { ...valid, ...fields }]), { row: 2, status: 400 })
  }
})
