import { RequestError } from '../http.js'

export async function qrContext(pool, qr, includeStalls = false) {
  const { rows: [context] } = await pool.query('SELECT * FROM ordering.qr_context($1)', [qr])
  if (!context) throw new RequestError(404, 'QR code unavailable')
  if (includeStalls) {
    context.stalls = (await pool.query('SELECT * FROM ordering.qr_stalls($1)', [qr])).rows
  }
  return context
}

export async function startVisit(pool, qr, name, phone) {
  const { rows: [visit] } = await pool.query('SELECT ordering.begin_visit($1,$2,$3) AS token', [qr,name,phone])
  return visit.token
}

export async function currentVisit(pool, token) {
  const { rows: [visit] } = await pool.query('SELECT * FROM ordering.current_visit($1)', [token])
  if (!visit) throw new RequestError(401, 'Visit expired')
  return visit
}

export async function endVisit(pool, token) {
  await pool.query('SELECT ordering.end_visit($1)', [token])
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
