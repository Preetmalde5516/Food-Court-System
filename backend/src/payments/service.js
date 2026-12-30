import { RequestError } from '../http.js'

export async function payments(db, token, attempt = null) {
  const { rows } = await db.query('SELECT * FROM ordering.visit_payments($1,$2)', [token,attempt])
  if (!attempt) return { payments: rows }
  if (!rows.length) throw new RequestError(404, 'Payment not found')
  return rows[0]
}

// withVisit already holds the visit lock. Replaying the same failed attempt
// returns its direct successor, never a second charge or a later retry.
export async function retryPayment(db, token, attempt) {
  const original = await payments(db, token, attempt)
  if (original.status === 'failed') {
    const { rows: [next] } = await db.query(
      'SELECT * FROM ordering.visit_payments($1,NULL) WHERE retry_of=$2', [token,attempt])
    if (next) return next
    const { rows: [row] } = await db.query('SELECT ordering.retry($1,$2) AS id', [token,attempt])
    if (row.id) return payments(db,token,row.id)
  }
  throw new RequestError(409, 'Only a confirmed failed payment can be retried')
}

// Internal adapter boundary only. Never return merchant routing to the browser.
export async function paymentTarget(pool, attempt) {
  const { rows: [target] } = await pool.query('SELECT * FROM ordering.payment_target($1)', [attempt])
  return target ? { ...target, idempotencyKey: attempt } : null
}

export async function confirmPayment(pool, event) {
  const { attempt_id, provider, merchant_ref, amount_minor, currency, provider_ref, status } = event
  try {
    const { rows: [row] } = await pool.query(
      'SELECT ordering.confirm_payment($1,$2,$3,$4,$5,$6,$7) AS result',
      [attempt_id,provider,merchant_ref,amount_minor,currency,provider_ref,status])
    if (row.result !== 'conflict') return row
  } catch (error) {
    if (error.code !== '23505') throw error
  }
  throw new RequestError(409, 'Payment result does not match the attempt')
}
