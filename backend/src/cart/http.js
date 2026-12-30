import { visits, visitToken } from '../visits/http.js'
import { withVisit } from '../visits/service.js'
import { createServer } from 'node:http'
import { checkout, readCart } from './service.js'

import { validId, RequestError, jsonBody } from '../http.js'
import { guestMenu, ownerMenu } from '../menu/http.js'
import { guestNotifications } from '../notifications/http.js'
import { guestOrders, ownerOrders } from '../orders/http.js'
import { guestPayments, paymentResult } from '../payments/http.js'

function validateLine({ quantity, price_minor, currency }) {
  const validMoney = typeof price_minor === 'string' || Number.isSafeInteger(price_minor)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647 ||
      !validMoney || !/^(0|[1-9][0-9]{0,18})$/.test(price_minor) || BigInt(price_minor) > 9223372036854775807n ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new RequestError(400, 'Expected positive quantity, price_minor and currency')
  }
}

async function route(pool, req, res, secure, owner, adapter) {
  const path = req.url.split('?')[0]
  const method = req.method
  if (req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.headers.origin && req.headers.origin !== (secure ? 'https://' : 'http://') + req.headers.host)) {
    throw new RequestError(403, 'Same-origin requests only')
  }
  if (path === '/api/payments/result') return paymentResult(adapter, req)
  if (path === '/api/owner/orders' || path.startsWith('/api/owner/orders/')) return ownerOrders(owner, req, path)
  if (path.startsWith('/api/owner/')) return ownerMenu(owner, req, res, path)
  if (path === '/api/visits' || path.startsWith('/api/visits/')) return visits(pool, req, res, path, secure)
  const token = visitToken(req)
  if (!validId(token)) throw new RequestError(401, 'Start a visit first')
  if (path === '/api/payments' || path.startsWith('/api/payments/')) {
    return withVisit(pool, token, db => guestPayments(db, token, method, path))
  }
  if (path === '/api/orders' || path.startsWith('/api/orders/') || path.startsWith('/api/checkouts/')) {
    return withVisit(pool, token, db => guestOrders(db, token, method, path))
  }
  if (path === '/api/notifications' || path.startsWith('/api/notifications/')) {
    return withVisit(pool, token, db => guestNotifications(db, token, method, path))
  }
  const item = path.match(/^\/api\/cart\/items\/([^/]+)$/)?.[1]
  if (item && !validId(item)) throw new RequestError(400, 'Invalid item ID')
  // Read and validate the request before acquiring a connection or row lock.
  const body = method === 'PUT' ? await jsonBody(req) : null
  if (body) validateLine(body)
  const key = req.headers['idempotency-key']
  if (method === 'POST' && path === '/api/cart/checkout' && !validId(key)) {
    throw new RequestError(400, 'Expected UUID Idempotency-Key')
  }

  return withVisit(pool, token, async (db, currency) => {
    if (method === 'GET' && path === '/api/menu') {
      return guestMenu(db, token, req.url)
    }
    if (method === 'POST' && path === '/api/cart/checkout') return checkout(db, token, key)
    if (item && (method === 'PUT' || method === 'DELETE')) {
      await db.query('SELECT ordering.set_line($1,$2,$3,$4,$5)',
        [token, item, body?.quantity ?? 0, body?.price_minor ?? null, body?.currency ?? null])
    } else if (method === 'DELETE' && path === '/api/cart') {
      await db.query('SELECT ordering.clear_cart($1)', [token])
    } else if (method !== 'GET' || path !== '/api/cart') {
      throw new RequestError(404, 'Unknown route')
    }
    return readCart(db, token, currency)
  })
}

function publicError(error, req) {
  if (error instanceof RequestError) return [error.status, error.message]
  if (error.code === '42501' && error.message === 'Invalid or expired visit') return [401, 'Visit expired']
  if (error.code === 'P0002') return req.url.startsWith('/api/visits')
    ? [404, 'QR code unavailable'] : [409, 'Stall payment account unavailable']
  if (error.code === '22023') return [409, error.message === 'Empty cart' ? 'Empty cart' : 'Review item price or availability']
  if (['23514','22003'].includes(error.code)) return [409, 'Invalid cart total']
  console.error('Cart request failed:', error.code ?? error.name)
  return [500, 'Cart service unavailable']
}

export function createCartServer(pool, { secure = true, owner, adapter } = {}) {
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      res.end(JSON.stringify(await route(pool, req, res, secure, owner, adapter)))
    } catch (error) {
      const [status, message] = publicError(error, req)
      res.statusCode = status
      res.end(JSON.stringify({ error: message }))
    }
  })
}
