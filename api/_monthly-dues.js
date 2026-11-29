function isImamHadyaIncome(row) {
  return row.type === 'income' && /^imam hadi?ya$/i.test(row.category_name?.trim() || '')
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
     DO UPDATE SET amount_due = COALESCE($3::numeric, monthly_dues.amount_due), updated_at = NOW()
     RETURNING id::text AS id`,
    [memberId, date, monthlyAmount]
  )
  return result.rows[0].id
}

export async function recalculateMonthlyDues(client, dueIds) {
  const ids = [...new Set(dueIds.filter(Boolean))]
  if (!ids.length) return

  // Remove any dues that have no active confirmed transactions linked
  await client.query(
    `DELETE FROM monthly_dues md
      WHERE md.id = ANY($1::uuid[])
        AND md.status::text <> 'waived'
        AND NOT EXISTS (
          SELECT 1 FROM transactions t
           WHERE t.monthly_due_id = md.id
             AND COALESCE(t.is_deleted, false) = false
        )
        AND NOT EXISTS (
          SELECT 1
            FROM monthly_due_payments mdp
            JOIN transactions t ON t.id::text = mdp.transaction_id
           WHERE mdp.monthly_due_id = md.id
             AND COALESCE(t.is_deleted, false) = false
        )`,
    [ids]
  )

  await client.query(
    `WITH payments AS (
       SELECT md.id,
              CASE
                WHEN COALESCE(p.monthly_amount, 0) > 0 THEN p.monthly_amount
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

// shortcut: extend up to 100 years past existing dues, use explicit months for larger advances.
const automaticAllocation = `${paymentHistory}, bounds AS (
       SELECT LEAST(date_trunc('month', $3::date)::date, (SELECT MIN(period) FROM paid),
                    MIN(period)) AS first_month,
              GREATEST(date_trunc('month', $3::date)::date, (SELECT MAX(period) FROM paid),
                       MAX(period)) AS last_month
         FROM monthly_dues WHERE member_id = $1::uuid
     ), balances AS (
       SELECT month.value::date AS period,
              GREATEST(COALESCE($5::numeric, md.amount_due, 0) - COALESCE(paid.amount, 0), 0) AS balance
         FROM bounds
         CROSS JOIN LATERAL generate_series(first_month::timestamp,
           last_month + LEAST(COALESCE(CEIL($4::numeric / $5::numeric), 1), 1200)::int * interval '1 month',
           interval '1 month') AS month(value)
         LEFT JOIN monthly_dues md ON md.member_id = $1::uuid AND md.period = month.value::date
         LEFT JOIN paid ON paid.period = month.value::date
        WHERE md.status::text IS DISTINCT FROM 'waived'
     ), assigned AS (
       SELECT period,
              LEAST(balance, GREATEST($4::numeric - COALESCE(
                SUM(balance) OVER (ORDER BY period ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0), 0)) AS amount
         FROM balances
     ), allocations AS (
       SELECT period, SUM(amount) AS amount
         FROM (
           SELECT period, amount FROM assigned WHERE amount > 0
           UNION ALL
           SELECT (SELECT MIN(period) FROM balances WHERE period >= date_trunc('month', $3::date)),
                  $4::numeric - COALESCE(SUM(amount), 0)
             FROM assigned
           HAVING $5::numeric IS NULL
         ) portions
        WHERE amount > 0
        GROUP BY period
     )`

const explicitAmount = (amount, rate) => `CASE WHEN ${rate} IS NULL
    THEN ROUND(${amount} * periods.ordinal / periods.period_count, 2)
      - ROUND(${amount} * (periods.ordinal - 1) / periods.period_count, 2)
    ELSE GREATEST(${amount} - ${rate} * (periods.ordinal - 1), 0)
      - CASE WHEN periods.ordinal = periods.period_count THEN 0
          ELSE GREATEST(${amount} - ${rate} * periods.ordinal, 0)
        END
  END`

export async function previewMonthlyDues(client, payment, previous) {
  const { memberId, date, amount, monthlyAmount, periods } = payment
  const rate = Number(monthlyAmount) > 0 ? monthlyAmount : null
  const allocation = periods.length ? `${paymentHistory}, periods AS (
    SELECT period, ordinal, count(*) OVER () AS period_count
      FROM unnest($7::date[]) WITH ORDINALITY AS selected(period, ordinal)
  ), allocations AS (
    SELECT period, ${explicitAmount('$4::numeric', '$5::numeric')} AS amount
      FROM periods WHERE $3::date IS NOT NULL
  )` : automaticAllocation
  const values = [memberId, null, date, amount, rate, JSON.stringify(previous)]
  if (periods.length) values.push(periods)
  const { rows } = await client.query(
    `${allocation}
     SELECT a.period::text, a.amount::text,
            CASE WHEN md.status::text = 'waived' THEN 'waived'
                 WHEN COALESCE($5::numeric, md.amount_due, 0) <= 0 THEN 'applied'
                 WHEN COALESCE(paid.amount, 0) + a.amount >= COALESCE($5::numeric, md.amount_due)
                   THEN 'paid'
                 ELSE 'partial'
             END AS status
       FROM allocations a
       LEFT JOIN paid ON paid.period = a.period
       LEFT JOIN monthly_dues md ON md.member_id = $1::uuid AND md.period = a.period
      ${periods.length ? '' : 'WHERE (SELECT SUM(amount) FROM allocations) = $4::numeric'}
      ORDER BY a.period`,
    values
  )
  return rows
}

async function allocateOldestDues(client, transactionId, transaction, recurringAmount) {
  const { rows } = await client.query(
    `${automaticAllocation}, dues AS (
       INSERT INTO monthly_dues (member_id, period, amount_due, amount_paid, status, due_date)
       SELECT $1::uuid, period, COALESCE($5::numeric, 0), 0, 'unpaid'::due_status,
              (period + interval '1 month - 1 day')::date
         FROM allocations
        WHERE (SELECT SUM(amount) FROM allocations) = $4::numeric
       ON CONFLICT (member_id, period)
       DO UPDATE SET amount_due = COALESCE($5::numeric, monthly_dues.amount_due), updated_at = NOW()
       RETURNING id, period
     )
     INSERT INTO monthly_due_payments (transaction_id, monthly_due_id, amount_paid, is_automatic)
     SELECT $2, dues.id, allocations.amount, true
       FROM dues JOIN allocations USING (period)
     RETURNING monthly_due_id::text AS id`,
    [transaction.member_id, String(transactionId), transaction.date, transaction.amount, recurringAmount, '[]']
  )
  if (!rows.length) throw new Error('Invalid automatic allocation. Select the months to apply this payment to.')
  return rows.map(row => row.id)
}

export async function syncMonthlyDueForTransaction(client, transactionId, requestedPeriods) {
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
    `SELECT mdp.monthly_due_id::text AS due_id, md.period::text AS period, mdp.is_automatic
       FROM monthly_due_payments mdp
       JOIN monthly_dues md ON md.id = mdp.monthly_due_id
      WHERE mdp.transaction_id = $1`,
    [String(transactionId)]
  )
  const oldDueIds = [oldDueId, ...existingPayments.rows.map(row => row.due_id)]
  const canTrackPayment = Boolean(
    transaction.member_id
      && transaction.status === 'confirmed'
      && !transaction.is_deleted
      && isImamHadyaIncome(transaction)
  )

  const hasRequestedPeriods = Array.isArray(requestedPeriods)
  const hasExplicitPeriods = hasRequestedPeriods && requestedPeriods.length > 0
  const allocatePayment = hasExplicitPeriods || (!hasRequestedPeriods && existingPayments.rows.length > 0)
  const recurringAmount = Number(transaction.monthly_amount) > 0 ? transaction.monthly_amount : null
  const periods = hasExplicitPeriods
    ? [...new Set(requestedPeriods)].sort()
    : hasRequestedPeriods
      ? [transaction.date]
      : existingPayments.rows.length
        ? [...new Set(existingPayments.rows.map(row => row.period))].sort()
        : [transaction.date]

  if (hasExplicitPeriods && !canTrackPayment) {
    throw new Error('Invalid month selection: select a member for a confirmed Imam Hadya income payment')
  }

  if (transaction.member_id && (canTrackPayment || oldDueIds.some(Boolean))) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [transaction.member_id])
  }

  if (canTrackPayment && !hasRequestedPeriods && existingPayments.rows.some(row => row.is_automatic)) {
    await recalculateMonthlyDues(client, oldDueIds)
    return oldDueIds.find(Boolean) || null
  }

  if (canTrackPayment && hasRequestedPeriods && !hasExplicitPeriods) {
    await client.query('DELETE FROM monthly_due_payments WHERE transaction_id = $1', [String(transactionId)])
    const dueIds = await allocateOldestDues(client, transactionId, transaction, recurringAmount)
    await client.query('UPDATE transactions SET monthly_due_id = NULL WHERE id::text = $1', [String(transactionId)])
    await recalculateMonthlyDues(client, [...oldDueIds, ...dueIds])
    return dueIds[0]
  }

  const newDueIds = []
  if (canTrackPayment) {
    for (const period of periods) {
      newDueIds.push(await findOrCreateMonthlyDue(
        client,
        transaction.member_id,
        period,
        recurringAmount
      ))
    }

    await client.query('DELETE FROM monthly_due_payments WHERE transaction_id = $1', [String(transactionId)])

    if (allocatePayment) {
      const allocationResult = await client.query(
        `WITH periods AS (
           SELECT due_id, ordinal, count(*) OVER () AS period_count
             FROM unnest($3::uuid[]) WITH ORDINALITY AS selected(due_id, ordinal)
         )
         INSERT INTO monthly_due_payments (transaction_id, monthly_due_id, amount_paid)
         SELECT $1,
                periods.due_id,
                ${explicitAmount('$2::numeric', '$4::numeric')}
           FROM periods
         ON CONFLICT (transaction_id, monthly_due_id)
         DO UPDATE SET amount_paid = EXCLUDED.amount_paid`,
        [String(transactionId), transaction.amount, newDueIds, recurringAmount]
      )
      if (allocationResult.rowCount !== periods.length) {
        throw new Error('Failed to allocate transaction amount across selected months')
      }
      await client.query(
        'UPDATE transactions SET monthly_due_id = NULL WHERE id::text = $1',
        [String(transactionId)]
      )
    } else {
      await client.query(
        'UPDATE transactions SET monthly_due_id = $1::uuid WHERE id::text = $2',
        [newDueIds[0], String(transactionId)]
      )
    }

  } else {
    await client.query('DELETE FROM monthly_due_payments WHERE transaction_id = $1', [String(transactionId)])
    await client.query(
      'UPDATE transactions SET monthly_due_id = NULL WHERE id::text = $1',
      [String(transactionId)]
    )
  }

  await recalculateMonthlyDues(client, [...oldDueIds, ...newDueIds])
  return newDueIds[0] || null
}
