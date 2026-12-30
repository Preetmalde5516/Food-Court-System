// PostgreSQL bigint/numeric values stay decimal strings on the wire.
export async function readCart(db, token, currency) {
  const { rows } = await db.query('SELECT * FROM ordering.cart_details($1)', [token])
  const groups = new Map()
  let total = 0n
  let needsReview = false
  for (const row of rows) {
    const { stall_id, stall_name, ...item } = row
    if (!groups.has(stall_id)) {
      groups.set(stall_id, { stall_id, stall_name, items: [], subtotal_minor: '0' })
    }
    const stall = groups.get(stall_id)
    const amount = BigInt(item.quoted_minor) * BigInt(item.quantity)
    item.line_minor = String(amount)
    item.needs_review = !item.available || item.quoted_minor !== item.current_minor || item.currency !== currency
    needsReview ||= item.needs_review
    stall.items.push(item)
    stall.subtotal_minor = item.currency !== currency || stall.subtotal_minor === null
      ? null : String(BigInt(stall.subtotal_minor) + amount)
    total += amount
  }
  const stalls = [...groups.values()]
  return {
    currency, stalls, needs_review: needsReview,
    total_minor: stalls.some(s => s.subtotal_minor === null) ? null : String(total),
    can_checkout: stalls.length > 0 && !needsReview && stalls.every(s => BigInt(s.subtotal_minor) > 0n)
  }
}

export async function checkout(db, token, key) {
  const { rows: [receipt] } = await db.query('SELECT ordering.submit($1,$2) AS checkout_id', [token, key])
  const { rows: orders } = await db.query(
    `SELECT order_id, stall_id, currency, total_minor, stage, attempt_id, payment_status,
            (SELECT jsonb_agg(jsonb_set(item, '{unit_price_minor}', to_jsonb(item->>'unit_price_minor'))
                              ORDER BY position)
             FROM jsonb_array_elements(items) WITH ORDINALITY AS lines(item,position)) AS items
     FROM ordering.history($1) WHERE checkout_id=$2 ORDER BY stall_id`,
    [token, receipt.checkout_id]
  )
  return {
    ...receipt, orders, currency: orders[0].currency,
    total_minor: String(orders.reduce((sum, order) => sum + BigInt(order.total_minor), 0n))
  }
}

export async function withVisit(pool, token, operation) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const { rows: [visit] } = await db.query('SELECT ordering.cart_currency($1) AS currency', [token])
    const response = await operation(db, visit.currency)
    await db.query('COMMIT')
    return response
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    db.release()
  }
}
