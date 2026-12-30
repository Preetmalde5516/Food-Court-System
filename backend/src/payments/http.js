import { jwtVerify } from 'jose'
import { RequestError, validId } from '../http.js'
import { payments, retryPayment, confirmPayment } from './service.js'

export async function guestPayments(db, token, method, path) {
  if (path === '/api/payments' && method === 'GET') return payments(db, token)
  const match = path.match(/^\/api\/payments\/([^/]+)(\/retry)?$/)
  if (!match) throw new RequestError(404, 'Unknown payment route')
  if (!validId(match[1])) throw new RequestError(400, 'Invalid attempt ID')
  if (method === 'GET' && !match[2]) return payments(db, token, match[1])
  if (method === 'POST' && match[2]) return retryPayment(db, token, match[1])
  throw new RequestError(405, 'Unsupported payment operation')
}

// The signed token IS the event. No unsigned body fields affect payment state.
export async function paymentResult(adapter, req) {
  if (!adapter) throw new RequestError(503, 'Payment adapter not configured')
  if (req.method !== 'POST') throw new RequestError(405, 'POST required')
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
  let event
  try {
    const { payload } = await jwtVerify(token, adapter.key, {
      algorithms: ['HS256'], issuer: 'foodcourt-payment-adapter', audience: 'payment-result',
      requiredClaims: ['iat','exp'], maxTokenAge: '5m'
    })
    event = payload
  } catch {
    throw new RequestError(401, 'Verified payment event required')
  }
  const text = v => typeof v === 'string' && v.trim() && v.length <= 256 && !v.includes('\0')
  if (!validId(event.attempt_id) || ![event.provider,event.merchant_ref,event.provider_ref].every(text) ||
      !['paid','failed'].includes(event.status) || typeof event.currency !== 'string' ||
      !/^[A-Z]{3}$/.test(event.currency) || typeof event.amount_minor !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(event.amount_minor) || BigInt(event.amount_minor)>9223372036854775807n) {
    throw new RequestError(400, 'Invalid payment event')
  }
  return confirmPayment(adapter.pool,event)
}
