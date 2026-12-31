import { pickupMessage } from './message.js'

// Use a dedicated worker pool in autocommit mode. No network call holds a row lock.
// The adapter must honor the timeout and deduplicate by idempotencyKey across retries.
export async function deliverNext(pool, send) {
  if (typeof send !== 'function')
    throw new TypeError('A delivery adapter is required')
  const {
    rows: [job],
  } = await pool.query(
    'SELECT *,ordering.delivery_token(pickup_reference,lease_id) AS token FROM ordering.claim_pickup()',
  )
  if (!job) return 'idle'

  let reference = null
  try {
    const result = await send({
      to: job.phone,
      message: pickupMessage(job),
      idempotencyKey: job.pickup_reference,
      signal: AbortSignal.timeout(30000),
    })
    if (typeof result === 'string' && result.trim() && !result.includes('\0'))
      reference = result.trim()
  } catch {
    // Provider exceptions can contain phone numbers or secrets; do not persist them.
  }
  const {
    rows: [result],
  } = await pool.query('SELECT ordering.finish_pickup($1,$2,$3) AS accepted', [
    job.pickup_reference,
    job.lease_id,
    reference,
  ])
  if (!result.accepted) return 'superseded'
  if (reference) return 'sent'
  return job.attempts >= 5 ? 'failed' : 'retry'
}
