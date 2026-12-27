function isImamHadyaIncome(row) {
  return row.type === 'income' && /^imam hadi?ya$/i.test(row.category_name?.trim() || '')
}

export function confirmedMonthlyAmount(amount, monthCount) {
  const count = Number(monthCount)
  const cents = Math.round(Number(amount) * 100)
  if (!Number.isSafeInteger(cents) || !Number.isInteger(count) || count < 1 || cents < count) return null
  return Math.round(cents / count) / 100
}

async function findOrCreateMonthlyDue(client, memberId, date, monthlyAmount) {
  const result = await client.query(
    `INSERT INTO monthly_dues
       (member_id, period, amount_due, amount_paid, status, due_date)
     VALUES (
       $1::uuid,
       date_trunc('month', $2::date)::date,
       COALESCE($3::numeric, 0),
       0,
       'unpaid'::due_status,
       (date_trunc('month', $2::date) + INTERVAL '1 month - 1 day')::date
     )
     ON CONFLICT (member_id, period)
     DO UPDATE SET updated_at = NOW()
     RETURNING id::text AS id`,
    [memberId, date, monthlyAmount]
  )
  return result.rows[0].id
}

export async function recalculateMonthlyDues(client, dueIds) {
  const ids = [...new Set(dueIds.filter(Boolean))]
  if (!ids.length) return

  await client.query(
    `WITH payments AS (
       SELECT md.id,
              CASE
                WHEN md.amount_due = 0 AND COALESCE(p.monthly_amount, 0) > 0 THEN p.monthly_amount
                ELSE md.amount_due
              END::numeric AS amount_due,
              (
                COALESCE((
                  SELECT SUM(t.amount)
                    FROM transactions t
                    LEFT JOIN transaction_categories tc ON tc.id = t.category_id
                   WHERE (t.monthly_due_id = md.id OR (
                     t.monthly_due_id IS NULL AND t.member_id = md.member_id
                     AND t.date >= md.period AND t.date < md.period + interval '1 month'
                     AND NOT EXISTS (SELECT 1 FROM monthly_due_payments mdp WHERE mdp.transaction_id = t.id::text)
                   ))
                     AND tc.type::text = 'income'
                     AND regexp_replace(lower(btrim(tc.name)), 'hadiya$', 'hadya') = 'imam hadya'
                     AND t.status::text = 'confirmed'
                     AND COALESCE(t.is_deleted, false) = false
                ), 0)
                +
                COALESCE((
                  SELECT SUM(mdp.amount_paid)
                    FROM monthly_due_payments mdp
                    JOIN transactions t ON t.id::text = mdp.transaction_id
                    LEFT JOIN transaction_categories tc ON tc.id = t.category_id
                   WHERE mdp.monthly_due_id = md.id
                     AND tc.type::text = 'income'
                     AND regexp_replace(lower(btrim(tc.name)), 'hadiya$', 'hadya') = 'imam hadya'
                     AND t.status::text = 'confirmed'
                     AND COALESCE(t.is_deleted, false) = false
                ), 0)
              )::numeric AS amount_paid
         FROM monthly_dues md
         JOIN profiles p ON p.id = md.member_id
        WHERE md.id = ANY($1::uuid[])
     )
     UPDATE monthly_dues md
        SET amount_due = payments.amount_due,
            amount_paid = payments.amount_paid,
            status = CASE
              WHEN md.status::text = 'waived' THEN 'waived'::due_status
              WHEN payments.amount_paid >= payments.amount_due THEN 'paid'::due_status
              WHEN payments.amount_paid > 0 THEN 'partial'::due_status
              ELSE 'unpaid'::due_status
            END,
            updated_at = NOW()
       FROM payments
      WHERE md.id = payments.id`,
    [ids]
  )
}

const paymentHistory = `WITH member_payments AS (
       SELECT t.id::text AS id, t.date, t.amount, t.monthly_due_id
         FROM transactions t
         JOIN transaction_categories tc ON tc.id = t.category_id
        WHERE t.member_id = $1::uuid AND t.id::text IS DISTINCT FROM $2::text
          AND t.status::text = 'confirmed' AND NOT COALESCE(t.is_deleted, false)
          AND tc.type::text = 'income'
          AND regexp_replace(lower(btrim(tc.name)), 'hadiya$', 'hadya') = 'imam hadya'
     ), payments AS (
       SELECT md.period, mdp.amount_paid AS amount
         FROM member_payments t
         JOIN monthly_due_payments mdp ON mdp.transaction_id = t.id
         JOIN monthly_dues md ON md.id = mdp.monthly_due_id
       UNION ALL
       SELECT COALESCE(md.period, date_trunc('month', t.date)::date), t.amount
         FROM member_payments t
         LEFT JOIN monthly_dues md ON md.id = t.monthly_due_id
        WHERE NOT EXISTS (SELECT 1 FROM monthly_due_payments mdp WHERE mdp.transaction_id = t.id)
       UNION ALL
       SELECT previous.period, previous.amount
         FROM jsonb_to_recordset($6::jsonb) AS previous(period date, amount numeric)
     ), paid AS (
       SELECT period, SUM(amount) AS amount FROM payments GROUP BY period
     )`

export function parseAdvanceThrough(value, date) {
  if (value === undefined || value === '') return null
  if (typeof value !== 'string' || !/^(?:20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(value)
      || value <= date.slice(0, 7)) {
    throw new Error('Invalid advance month. Choose a month after the payment date.')
  }
  return value + '-01'
}

export async function previewMonthlyDues(client, payment, previous = []) {
  const { memberId, date, amount, monthlyAmount, periods, transactionId = null, advanceThrough = null, confirmMonthlyAmount = false } = payment
  const profileRate = Number(monthlyAmount) > 0 ? monthlyAmount : null
  const confirmedRate = confirmMonthlyAmount && periods?.length ? confirmedMonthlyAmount(amount, periods.length) : null
  if (confirmMonthlyAmount && !confirmedRate) {
    throw new Error('Invalid monthly amount confirmation. Select dues months with a positive per-month amount.')
  }
  const rate = confirmMonthlyAmount ? confirmedRate : profileRate
  const { rows } = await client.query(
    `${paymentHistory}, bounds AS (
       SELECT LEAST(date_trunc('month', $3::date)::date, (SELECT MIN(period) FROM paid),
                    MIN(period)) AS first_month
         FROM monthly_dues WHERE member_id = $1::uuid
     ), candidate_periods AS (
       SELECT value::date AS period
         FROM bounds
         CROSS JOIN LATERAL generate_series(first_month::timestamp,
           COALESCE($8::date, date_trunc('month', $3::date)), interval '1 month') AS series(value)
       UNION
       SELECT unnest($7::date[])
     ), balances AS (
       SELECT c.period, c.period = ANY($7::date[]) AS selected,
              COALESCE(md.status::text = 'waived', false) AS waived,
              COALESCE(NULLIF(md.amount_due, 0), $5::numeric, 0) AS due,
              COALESCE(paid.amount, 0) AS paid
         FROM candidate_periods c
         LEFT JOIN monthly_dues md ON md.member_id = $1::uuid AND md.period = c.period
         LEFT JOIN paid ON paid.period = c.period
     ), eligible AS (
       SELECT period, GREATEST(due - paid, 0) AS balance, due, paid,
              row_number() OVER (ORDER BY period) AS ordinal, count(*) OVER () AS period_count
         FROM balances
        WHERE NOT waived AND (cardinality($7::date[]) = 0 OR selected)
     ), shares AS (
       SELECT period, balance, due, paid, ordinal, period_count,
              CASE WHEN $9::boolean
                   THEN ROUND($4::numeric * ordinal / period_count, 2)
                      - ROUND($4::numeric * (ordinal - 1) / period_count, 2)
              END AS confirmed_due
         FROM eligible
     ), allocations AS (
       SELECT period,
              CASE WHEN $9::boolean
                   THEN GREATEST(confirmed_due - paid, 0)
                   WHEN cardinality($7::date[]) > 0 AND $5::numeric IS NULL AND NOT EXISTS (
                     SELECT 1 FROM balances WHERE selected AND due > 0
                   )
                   THEN ROUND($4::numeric * ordinal / period_count, 2)
                      - ROUND($4::numeric * (ordinal - 1) / period_count, 2)
                   ELSE LEAST(balance, GREATEST($4::numeric - COALESCE(
                     SUM(balance) OVER (ORDER BY period ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0), 0))
              END AS amount,
              confirmed_due
         FROM shares
     )
     SELECT b.period::text, b.waived, b.selected,
            CASE WHEN a.confirmed_due IS NOT NULL THEN a.confirmed_due ELSE b.due END::text AS due,
            CASE WHEN b.waived THEN 0 ELSE GREATEST(
              (CASE WHEN a.confirmed_due IS NOT NULL THEN a.confirmed_due ELSE b.due END) - b.paid, 0
            ) END::text AS balance,
            COALESCE(a.amount, 0)::text AS amount,
            CASE WHEN (CASE WHEN a.confirmed_due IS NOT NULL THEN a.confirmed_due ELSE b.due END) = 0 THEN 'applied'
                 WHEN b.paid + COALESCE(a.amount, 0) >= (CASE WHEN a.confirmed_due IS NOT NULL THEN a.confirmed_due ELSE b.due END) THEN 'paid'
                 ELSE 'partial' END AS status,
            ($4::numeric - SUM(COALESCE(a.amount, 0)) OVER ())::text AS remaining
       FROM balances b LEFT JOIN allocations a USING (period)
      ORDER BY b.period`,
    [memberId, transactionId, date, amount, rate, JSON.stringify(previous), periods, advanceThrough, Boolean(confirmMonthlyAmount)]
  )
  return {
    months: rows.filter(row => Number(row.amount) > 0).map(({ period, amount, status, due }) => ({ period, amount, status, due })),
    outstanding: rows.filter(row => Number(row.balance) > 0).map(({ period, balance }) => ({ period, balance })),
    remaining: rows[0]?.remaining ?? amount,
    waivedSelection: rows.some(row => row.selected && row.waived),
  }
}

async function saveAllocations(client, transaction, periods, advanceThrough, confirmMonthlyAmount = false) {
  let monthlyAmount = transaction.monthly_amount
  if (confirmMonthlyAmount) {
    if (!periods.length) throw new Error('Invalid monthly amount confirmation. Select dues months.')
    monthlyAmount = confirmedMonthlyAmount(transaction.amount, periods.length)
    if (!monthlyAmount) throw new Error('Invalid monthly amount confirmation. The payment is too small for the selected months.')
  }
  const plan = await previewMonthlyDues(client, {
    memberId: transaction.member_id, date: transaction.date, amount: transaction.amount,
    monthlyAmount, transactionId: transaction.id, periods, advanceThrough, confirmMonthlyAmount,
  })
  if (plan.waivedSelection) throw new Error('Invalid month selection. Remove waived months.')
  if (Number(plan.remaining) > 0) {
    const balance = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(plan.remaining))
    const instruction = periods.length ? 'Select more months or adjust the payment amount.'
      : 'Choose the dues months or select an advance month. Set the member’s monthly amount if it is missing.'
    throw new Error(`Invalid dues allocation. ৳${balance} is still unallocated. ${instruction}`)
  }
  if (confirmMonthlyAmount) {
    await client.query(
      `UPDATE profiles
          SET monthly_amount = $1::numeric, updated_at = NOW()
        WHERE id = $2::uuid AND role::text = 'member' AND COALESCE(is_deleted, false) = false`,
      [monthlyAmount, transaction.member_id]
    )
  }
  await client.query('DELETE FROM monthly_due_payments WHERE transaction_id = $1', [transaction.id])
  const { rows } = await client.query(
    `WITH allocations AS (
       SELECT period, amount, due FROM jsonb_to_recordset($2::jsonb) AS a(period date, amount numeric, due numeric)
     ), dues AS (
       INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status, due_date)
       SELECT $3::uuid, period, due, 0, 'unpaid'::due_status,
              (period + interval '1 month - 1 day')::date
         FROM allocations
       ON CONFLICT (member_id, period) DO UPDATE
         SET amount_due = CASE WHEN $5::boolean THEN EXCLUDED.amount_due ELSE monthly_dues.amount_due END,
             updated_at = NOW()
       RETURNING id, period
     )
     INSERT INTO monthly_due_payments (transaction_id, monthly_due_id, amount_paid, is_automatic)
     SELECT $1, dues.id, allocations.amount, $4
       FROM dues JOIN allocations USING (period)
     RETURNING monthly_due_id::text AS id`,
    [transaction.id, JSON.stringify(plan.months), transaction.member_id, periods.length === 0, Boolean(confirmMonthlyAmount)]
  )
  await client.query('UPDATE transactions SET monthly_due_id = NULL WHERE id::text = $1', [transaction.id])
  return rows.map(row => row.id)
}

export async function syncMonthlyDueForTransaction(client, transactionId, requestedPeriods, advanceThrough = null, confirmMonthlyAmount = false) {
  const result = await client.query(
    `SELECT t.id::text AS id, t.member_id::text AS member_id,
            t.monthly_due_id::text AS monthly_due_id, t.date::text AS date,
            t.amount,
            t.status::text AS status, COALESCE(t.is_deleted, false) AS is_deleted,
            tc.type::text AS type, tc.name AS category_name,
            p.monthly_amount
       FROM transactions t
       LEFT JOIN transaction_categories tc ON tc.id = t.category_id
       LEFT JOIN profiles p ON p.id = t.member_id
      WHERE t.id::text = $1
      FOR UPDATE OF t`,
    [String(transactionId)]
  )
  const transaction = result.rows[0]
  if (!transaction) throw new Error('Transaction not found')

  const oldDueId = transaction.monthly_due_id
  const existingPayments = await client.query(
    `SELECT md.id::text AS due_id, md.member_id::text AS member_id
       FROM monthly_dues md
      WHERE md.id = $2::uuid OR md.id IN (
        SELECT monthly_due_id FROM monthly_due_payments WHERE transaction_id = $1
      )`,
    [transaction.id, oldDueId]
  )
  const oldDueIds = existingPayments.rows.map(row => row.due_id)
  const canTrackPayment = Boolean(
    transaction.member_id
      && transaction.status === 'confirmed'
      && !transaction.is_deleted
      && isImamHadyaIncome(transaction)
  )

  const hasRequestedPeriods = Array.isArray(requestedPeriods)

  if ((requestedPeriods?.length || advanceThrough) && !canTrackPayment) {
    throw new Error('Invalid month selection. Select a member for a confirmed Imam Hadiya payment.')
  }
  if (confirmMonthlyAmount && (!canTrackPayment || !hasRequestedPeriods || !requestedPeriods.length || advanceThrough)) {
    throw new Error('Invalid monthly amount confirmation. Select a member and dues months for a confirmed Imam Hadiya payment.')
  }

  const affectedMembers = new Set(existingPayments.rows.map(row => row.member_id))
  if (canTrackPayment) affectedMembers.add(transaction.member_id)
  for (const memberId of [...affectedMembers].sort()) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [memberId])
  }

  let newDueIds = []
  if (canTrackPayment && hasRequestedPeriods) {
    newDueIds = await saveAllocations(client, transaction, [...new Set(requestedPeriods)].sort(), advanceThrough, Boolean(confirmMonthlyAmount))
  } else if (canTrackPayment && !oldDueIds.length) {
    const monthlyAmount = Number(transaction.monthly_amount) > 0 ? transaction.monthly_amount : null
    const dueId = await findOrCreateMonthlyDue(client, transaction.member_id, transaction.date, monthlyAmount)
    await client.query('UPDATE transactions SET monthly_due_id = $1::uuid WHERE id::text = $2', [dueId, transaction.id])
    newDueIds = [dueId]
  } else if (!canTrackPayment) {
    await client.query('DELETE FROM monthly_due_payments WHERE transaction_id = $1', [transaction.id])
    await client.query('UPDATE transactions SET monthly_due_id = NULL WHERE id::text = $1', [transaction.id])
  }

  await recalculateMonthlyDues(client, [...oldDueIds, ...newDueIds])
  return newDueIds[0] || oldDueIds.find(Boolean) || null
}
