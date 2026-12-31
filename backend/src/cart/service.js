import { receipt } from '../orders/service.js'

// PostgreSQL bigint/numeric values stay decimal strings on the wire.
export async function readCart(db, token, currency) {
  const { rows } = await db.query(
    'SELECT a.*,d.minutes FROM ordering.basket($1) a LEFT JOIN ordering.durations($1) d ON d.id=a.item_id ORDER BY stall_name,stall_id,item_name,item_id,line_id',
    [token],
  )
  const groups = new Map()
  let total = 0n
  let needsReview = false
  for (const row of rows) {
    const { stall_id, stall_name, ...item } = row
    if (!groups.has(stall_id)) {
      groups.set(stall_id, {
        stall_id,
        stall_name,
        items: [],
        subtotal_minor: '0',
      })
    }
    const stall = groups.get(stall_id)
    const amount = BigInt(item.quoted_minor) * BigInt(item.quantity)
    item.line_minor = String(amount)
    item.needs_review =
      !item.available ||
      item.quoted_minor !== item.current_minor ||
      item.currency !== currency
    needsReview ||= item.needs_review
    stall.items.push(item)
    stall.subtotal_minor =
      item.currency !== currency || stall.subtotal_minor === null
        ? null
        : String(BigInt(stall.subtotal_minor) + amount)
    total += amount
  }
  const stalls = [...groups.values()]
  return {
    currency,
    stalls,
    needs_review: needsReview,
    total_minor: stalls.some((s) => s.subtotal_minor === null)
      ? null
      : String(total),
    can_checkout:
      stalls.length > 0 &&
      !needsReview &&
      stalls.every((s) => BigInt(s.subtotal_minor) > 0n),
  }
}

export async function checkout(db, token, key, contact, methods) {
  const {
    rows: [row],
  } = methods
    ? await db.query(
        'SELECT ordering.checkout_methods($1,$2,$3,$4,$5) AS checkout_id',
        [token, key, contact.name, contact.phone, methods],
      )
    : contact
      ? await db.query(
          'SELECT ordering.checkout_contact($1,$2,$3,$4) AS checkout_id',
          [token, key, contact.name, contact.phone],
        )
      : await db.query('SELECT ordering.submit($1,$2) AS checkout_id', [
          token,
          key,
        ])
  return receipt(db, token, row.checkout_id)
}
