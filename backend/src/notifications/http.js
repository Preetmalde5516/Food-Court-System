import { RequestError, validId } from '../http.js'
import { ownerTransaction } from '../auth/owner.js'
import { pickupMessage } from './message.js'

export async function guestNotifications(db, token, method, path) {
  if (method === 'GET' && path === '/api/notifications') {
    const { rows } = await db.query('SELECT * FROM ordering.inbox($1)', [token])
    return {
      unread: rows.filter(n => !n.read_at).length,
      notifications: rows.map(n => ({ ...n, message: pickupMessage(n) }))
    }
  }
  const ticket = path.match(/^\/api\/notifications\/([^/]+)\/read$/)?.[1]
  if (method !== 'POST' || !validId(ticket)) throw new RequestError(404, 'Notification not found')
  const { rows: [result] } = await db.query('SELECT ordering.read_notification($1,$2) AS read_at', [token,ticket])
  if (!result.read_at) throw new RequestError(404, 'Notification not found')
  return result
}

export async function ownerPickup(owner, req, path) {
  if (!owner) throw new RequestError(503, 'Owner API not configured')
  const subject = await owner.verify(req.headers.authorization, 'owner-orders')
  const list = req.method === 'GET' && path === '/api/owner/orders'
  const match = path.match(/^\/api\/owner\/orders\/([^/]+)\/(preparing|ready|collected)$/)
  if (!list && (req.method !== 'POST' || !match || !validId(match[1]))) {
    throw new RequestError(404, 'Unknown pickup route')
  }
  return ownerTransaction(owner.pool, subject, async db => {
    if (list) {
      const { rows } = await db.query(`
        SELECT order_id,stall_id,currency,total_minor,stage,ready_at,
          (SELECT jsonb_agg(jsonb_set(i,'{unit_price_minor}',to_jsonb(i->>'unit_price_minor')) ORDER BY pos)
           FROM jsonb_array_elements(items) WITH ORDINALITY AS lines(i,pos)) AS items
        FROM ordering.owner_orders() WHERE stage IN ('paid','preparing','ready')
        ORDER BY ready_at NULLS FIRST,order_id`)
      return { orders: rows }
    }
    const [,ticket,stage] = match
    // A second click may wait for the first transaction. Re-read the committed stage.
    await db.query('SELECT ordering.advance($1,$2)', [ticket,stage])
    const { rows: [order] } = await db.query(
      'SELECT order_id,stall_id,stage,ready_at FROM ordering.owner_orders() WHERE order_id=$1', [ticket])
    if (!order) throw new RequestError(404, 'Order not found')
    if (order.stage !== stage) throw new RequestError(409, 'Payment or previous order stage required')
    return order
  })
}
