import { updates } from '../events.js'
import { visits, visitToken, pickupContact } from '../visits/http.js'
import { withVisit } from '../visits/service.js'
import { createServer } from 'node:http'
import { checkout, readCart } from './service.js'

import { validId, RequestError, jsonBody } from '../http.js'
import { guestMenu, ownerMenu } from '../menu/http.js'
import { guestNotifications } from '../notifications/http.js'
import { guestOrders, ownerOrders } from '../orders/http.js'
import { guestPayments, paymentResult } from '../payments/http.js'
import { courtAdmin, claimSlot, digest, newKey } from '../admin/http.js'

function validateLine({ quantity, price_minor, currency }) {
  const validMoney =
    typeof price_minor === 'string' || Number.isSafeInteger(price_minor)
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 2147483647 ||
    !validMoney ||
    !/^(0|[1-9][0-9]{0,18})$/.test(price_minor) ||
    BigInt(price_minor) > 9223372036854775807n ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    throw new RequestError(
      400,
      'Expected positive quantity, price_minor and currency',
    )
  }
}

async function route(pool, req, res, secure, owner, adapter, admin, stream) {
  const path = req.url.split('?')[0]
  const method = req.method
  if (
    req.headers['sec-fetch-site'] === 'cross-site' ||
    (req.headers.origin &&
      req.headers.origin !==
        (secure ? 'https://' : 'http://') + req.headers.host)
  ) {
    throw new RequestError(403, 'Same-origin requests only')
  }
  if (path.startsWith('/api/admin/')) return courtAdmin(admin, req, path)
  if (path === '/api/owner/claim') return claimSlot(owner, req)
  if (path === '/api/payments/result') return paymentResult(adapter, req)
  if (path === '/api/owner/orders' || path.startsWith('/api/owner/orders/'))
    return ownerOrders(owner, req, path)
  if (path.startsWith('/api/owner/')) return ownerMenu(owner, req, res, path)
  if (path === '/api/visits' || path.startsWith('/api/visits/'))
    return visits(pool, req, res, path, secure)
  const token = visitToken(req)
  if (!validId(token)) throw new RequestError(401, 'Start a visit first')
  if (path === '/api/events' && method === 'GET') return stream(token, res)
  if (path === '/api/group' && ['GET', 'POST'].includes(method)) {
    const { action, invitation, target } =
      method === 'GET' ? { action: 'view' } : await jsonBody(req)
    if (
      ![
        'view',
        'create',
        'join',
        'lock',
        'revoke',
        'remove',
        'leave',
        'cancel',
      ].includes(action) ||
      (action === 'remove' && !validId(target)) ||
      (action === 'join' &&
        (typeof invitation !== 'string' ||
          !/^group_[\w-]{43}$/.test(invitation)))
    )
      throw new RequestError(400, 'Invalid group request')
    const code = action === 'create' ? newKey('group') : null
    return withVisit(pool, token, async (db) => {
      const {
        rows: [row],
      } = await db.query('SELECT ordering.party($1,$2,$3,$4) AS party', [
        token,
        action,
        code ? digest(code) : action === 'join' ? digest(invitation) : null,
        action === 'remove' ? target : null,
      ])
      return { ...row.party, invitation: code }
    })
  }
  if (path === '/api/reviews' && method === 'PUT') {
    const {
      order_id,
      item_id = null,
      stars,
      comment = '',
    } = await jsonBody(req)
    if (
      !validId(order_id) ||
      (item_id !== null && !validId(item_id)) ||
      !Number.isInteger(stars) ||
      stars < 1 ||
      stars > 5 ||
      typeof comment !== 'string' ||
      comment.length > 400 ||
      /(?:\d[ .()+-]*){7}|https?:\/\//i.test(comment) ||
      /[\x00-\x08]/.test(comment)
    )
      throw new RequestError(400, 'Invalid review')
    return withVisit(
      pool,
      token,
      async (db) =>
        (
          await db.query('SELECT ordering.review($1,$2,$3,$4,$5) AS id', [
            token,
            order_id,
            item_id,
            stars,
            comment.trim(),
          ])
        ).rows[0],
    )
  }
  if (method === 'GET' && path === '/api/stalls') {
    return withVisit(
      pool,
      token,
      async (db) =>
        (
          await db.query(
            'SELECT a.*,ordering.scoped_diet(a.stall_id,$1) AS diet,w.minutes,w.delay,w.capacity,w.work,h.hours FROM ordering.storefronts($1) a JOIN ordering.waits($1) w ON w.id=a.stall_id JOIN ordering.hours($1) h ON h.id=a.stall_id ORDER BY a.stall_name,a.stall_id',
            [token],
          )
        ).rows,
    )
  }
  const service = path.match(/^\/api\/stalls\/([^/]+)\/service$/)
  if (service && method === 'PUT') {
    const { choice } = await jsonBody(req)
    if (!validId(service[1]) || !['dine_in', 'take_away'].includes(choice))
      throw new RequestError(400, 'Invalid stall or service')
    return withVisit(pool, token, async (db) => {
      const {
        rows: [result],
      } = await db.query('SELECT ordering.choose_service($1,$2,$3) AS saved', [
        token,
        service[1],
        choice,
      ])
      if (!result.saved)
        throw new RequestError(409, 'This stall is no longer available')
      return result
    })
  }
  if (path === '/api/payments' || path.startsWith('/api/payments/')) {
    return withVisit(pool, token, (db) =>
      guestPayments(db, token, method, path),
    )
  }
  if (
    path === '/api/orders' ||
    path.startsWith('/api/orders/') ||
    path.startsWith('/api/checkouts/')
  ) {
    return withVisit(pool, token, (db) => guestOrders(db, token, method, path))
  }
  if (path === '/api/notifications' || path.startsWith('/api/notifications/')) {
    return withVisit(pool, token, (db) =>
      guestNotifications(db, token, method, path),
    )
  }
  const item = path.match(/^\/api\/cart\/items\/([^/]+)$/)?.[1]
  if (item && !validId(item)) throw new RequestError(400, 'Invalid item ID')
  // Read and validate the request before acquiring a connection or row lock.
  const body = method === 'PUT' ? await jsonBody(req) : null
  if (body) validateLine(body)
  const key = req.headers['idempotency-key']
  const submitting = method === 'POST' && path === '/api/cart/checkout'
  if (submitting && !validId(key)) {
    throw new RequestError(400, 'Expected UUID Idempotency-Key')
  }
  const submission =
    submitting &&
    (Number(req.headers['content-length']) > 0 ||
      req.headers['transfer-encoding'])
      ? await jsonBody(req)
      : null
  const contact = submission ? pickupContact(submission) : null
  const methods = submission?.payment_methods
  if (
    methods !== undefined &&
    (!methods ||
      typeof methods !== 'object' ||
      Array.isArray(methods) ||
      Object.entries(methods).some(
        ([id, method]) => !validId(id) || !['cash', 'online'].includes(method),
      ))
  ) {
    throw new RequestError(400, 'Choose cash or online payment for each stall')
  }

  return withVisit(pool, token, async (db, currency) => {
    if (method === 'GET' && path === '/api/menu') {
      return guestMenu(db, token, req.url)
    }
    if (submitting) {
      // Never consume a new group on replay of a previous checkout.
      const {
        rows: [row],
      } = await db.query('SELECT ordering.submitted($1,$2) AS previous', [
        token,
        key,
      ])
      if (submission?.group_id != null && !validId(submission.group_id))
        throw new RequestError(400, 'Invalid group')
      if (!row.previous)
        await db.query("SELECT ordering.party($1,'checkout',NULL,$2)", [
          token,
          submission?.group_id ?? null,
        ])
      return checkout(db, token, key, contact, methods)
    }
    if (method === 'DELETE' || method === 'PUT')
      await db.query("SELECT ordering.party($1,'edit',NULL,NULL)", [token])
    if (method === 'GET' && path === '/api/cart')
      await db.query("SELECT ordering.party($1,'view',NULL,NULL)", [token])
    if (item && (method === 'PUT' || method === 'DELETE')) {
      const params = new URL(req.url, 'http://localhost').searchParams
      const picks = body?.selections ?? [],
        note = body?.note ?? '',
        target = params.get('line')
      if (
        !Array.isArray(picks) ||
        picks.some(
          (x) =>
            !x ||
            Object.keys(x).length !== 3 ||
            typeof x.name !== 'string' ||
            typeof x.group !== 'string' ||
            !Number.isInteger(x.price),
        ) ||
        typeof note !== 'string' ||
        note.length > 160 ||
        (target !== null && !validId(target))
      )
        throw new RequestError(400, 'Invalid customisation')
      picks.sort((a, b) =>
        JSON.stringify([a.group, a.name]).localeCompare(
          JSON.stringify([b.group, b.name]),
        ),
      )
      await db.query('SELECT ordering.configure($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
        token,
        item,
        body?.quantity ?? 0,
        body?.price_minor ?? null,
        body?.currency ?? null,
        params.get('preparation') || '',
        JSON.stringify(picks),
        note.trim(),
        target,
      ])
    } else if (method === 'DELETE' && path === '/api/cart') {
      await db.query('SELECT ordering.clear_cart($1)', [token])
    } else if (method !== 'GET' || path !== '/api/cart') {
      throw new RequestError(404, 'Unknown route')
    }
    return readCart(db, token, currency)
  })
}

function publicError(error, req) {
  if (error.code === 'FC424')
    return [
      409,
      'Group unavailable or locked. Only the host can check out after locking.',
    ]
  if (error.code === 'FC423')
    return [409, 'A stall is closed. Your entire cart has been kept.']
  if (error.code === 'FC422')
    return [
      409,
      'Classify every dish, including hidden dishes, and resolve any non-veg conflicts first.',
    ]
  if (error.code === 'FC401') return [401, 'Invalid credential']
  if (error instanceof RequestError) return [error.status, error.message]
  if (error.code === 'FC400')
    return [409, 'Your cart changed. Review payment options for each stall.']
  if (error.code === 'FC404') return [404, 'Order not found']
  if (error.code === 'FC001')
    return [400, 'Enter your name and mobile number to confirm the order']
  if (error.code === '42501' && error.message === 'Invalid or expired visit')
    return [401, 'Visit expired']
  if (error.code === 'P0002')
    return req.url.startsWith('/api/visits')
      ? [404, 'QR code unavailable']
      : [409, 'Stall payment account unavailable']
  if (error.code === '22023')
    return [
      409,
      error.message === 'Empty cart'
        ? 'Empty cart'
        : 'Review item price or availability',
    ]
  if (['23514', '22003'].includes(error.code))
    return [409, 'Invalid cart total']
  console.error('API request failed:', error.code ?? error.name)
  return [500, 'Service unavailable']
}

export function createCartServer(
  pool,
  { secure = true, owner, adapter, admin } = {},
) {
  const stream = updates(pool)
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const data = await route(
        pool,
        req,
        res,
        secure,
        owner,
        adapter,
        admin,
        stream,
      )
      if (!res.headersSent) res.end(JSON.stringify(data))
    } catch (error) {
      const [status, message] = publicError(error, req)
      res.statusCode = status
      res.end(JSON.stringify({ error: message }))
    }
  })
}
