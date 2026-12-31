import { RequestError } from '../http.js'

export async function visitOrders(db, token, ticket = null, checkout = null) {
  const { rows } = await db.query(
    `SELECT a.*,q.estimate,ordering.display_token(order_id,$1) AS token,w.minutes,w.delay,w.capacity,w.work,w.logo,ordering.guest_service($1,order_id) AS service,
    ordering.order_method(order_id,$1) AS payment_method FROM ordering.visit_orders($1,$2,$3) a JOIN ordering.waits($1) w ON w.id=a.stall_id LEFT JOIN ordering.ticket_wait($1) q ON q.ticket=a.order_id ORDER BY created_at DESC,checkout_id,stall_id`,
    [token, ticket, checkout],
  )
  return rows
}

export async function receipt(db, token, checkoutId) {
  const orders = await visitOrders(db, token, null, checkoutId)
  if (!orders.length) throw new RequestError(404, 'Checkout not found')
  let total = 0n
  let paid = 0n
  let outstanding = 0n
  for (const order of orders) {
    const amount = BigInt(order.total_minor)
    total += amount
    if (order.payment_status === 'paid') paid += amount
    else if (order.stage === 'pending' && order.payment_status !== 'refunded')
      outstanding += amount
  }
  return {
    checkout_id: orders[0].checkout_id,
    currency: orders[0].currency,
    orders,
    total_minor: String(total),
    paid_minor: String(paid),
    outstanding_minor: String(outstanding),
  }
}

export async function stallOrders(
  db,
  { ticket = null, stall = null, stages = null, limit = null, offset = 0 },
) {
  const { rows } = await db.query(
    `SELECT *,ordering.display_token(order_id,NULL) AS token,ordering.owner_service(order_id) AS service,
    ordering.ticket_phone(order_id) AS pickup_phone,
    ordering.order_method(order_id,NULL) AS payment_method FROM ordering.stall_tickets($1,$2,$3,$4,$5)`,
    [ticket, stall, stages, limit, offset],
  )
  return rows
}

export async function changeStage(db, ticket, stage) {
  // Re-read after the transition so concurrent clicks on the same stage are idempotent.
  await db.query('SELECT ordering.advance($1,$2)', [ticket, stage])
  const [order] = await stallOrders(db, { ticket })
  if (!order) throw new RequestError(404, 'Order not found')
  if (order.stage !== stage)
    throw new RequestError(409, 'Payment or previous order stage required')
  const { order_id, stall_id, ready_at } = order
  return { order_id, stall_id, stage, ready_at }
}
