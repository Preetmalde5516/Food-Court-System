import { RequestError, validId } from '../http.js'
import { pickupMessage } from './message.js'

export async function guestNotifications(db, token, method, path) {
  if (method === 'GET' && path === '/api/notifications') {
    const { rows } = await db.query(
      'SELECT *,ordering.display_token(pickup_reference,$1) AS token FROM ordering.inbox($1)',
      [token],
    )
    return {
      unread: rows.filter((n) => !n.read_at).length,
      notifications: rows.map((n) => ({ ...n, message: pickupMessage(n) })),
    }
  }
  const ticket = path.match(/^\/api\/notifications\/([^/]+)\/read$/)?.[1]
  if (method !== 'POST' || !validId(ticket))
    throw new RequestError(404, 'Notification not found')
  const {
    rows: [result],
  } = await db.query('SELECT ordering.read_notification($1,$2) AS read_at', [
    token,
    ticket,
  ])
  if (!result.read_at) throw new RequestError(404, 'Notification not found')
  return result
}
