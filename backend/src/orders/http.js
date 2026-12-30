import { RequestError, validId } from '../http.js'
import { ownerTransaction } from '../auth/owner.js'
import { changeStage, receipt, stallOrders, visitOrders } from './service.js'

const active = ['paid','preparing','ready']
const stages = ['pending',...active,'collected','cancelled']

function requireId(id) {
  if (!validId(id)) throw new RequestError(400, 'Invalid identifier')
  return id
}

function pageNumber(value, min, max) {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new RequestError(400, 'Invalid pagination')
  }
  return Number(value)
}

export async function guestOrders(db, token, method, path) {
  if (method !== 'GET') throw new RequestError(405, 'Orders are read-only')
  if (path === '/api/orders') return { orders: await visitOrders(db, token) }
  const match = path.match(/^\/api\/(orders|checkouts)\/([^/]+)$/)
  if (!match) throw new RequestError(404, 'Unknown order route')
  const id = requireId(match[2])
  if (match[1] === 'checkouts') return receipt(db, token, id)
  const [order] = await visitOrders(db, token, id)
  if (!order) throw new RequestError(404, 'Order not found')
  return order
}

export async function ownerOrders(owner, req, path) {
  if (!owner) throw new RequestError(503, 'Owner API not configured')
  const subject = await owner.verify(req.headers.authorization, 'owner-orders')
  if (req.method === 'GET' && path === '/api/owner/orders') {
    const params = new URL(req.url, 'http://localhost').searchParams
    const stage = params.get('stage') ?? 'active'
    if (!['all','active',...stages].includes(stage)) throw new RequestError(400, 'Invalid order stage')
    const stall = params.has('stall_id') ? requireId(params.get('stall_id')) : null
    // Preserve the original unpaginated kitchen queue unless paging is requested.
    const limit = params.has('limit') ? pageNumber(params.get('limit'),1,100) : stage === 'active' ? null : 50
    const offset = pageNumber(params.get('offset') ?? '0',0,2147483647)
    const filter = stage === 'active' ? active : stage === 'all' ? null : [stage]
    return ownerTransaction(owner.pool, subject, async db => ({
      orders: await stallOrders(db, { stall, stages: filter, limit, offset })
    }))
  }
  const match = path.match(/^\/api\/owner\/orders\/([^/]+)(?:\/(preparing|ready|collected))?$/)
  if (!match) throw new RequestError(404, 'Unknown order route')
  const ticket = requireId(match[1])
  if (req.method === 'POST' && match[2]) {
    return ownerTransaction(owner.pool, subject, db => changeStage(db, ticket, match[2]))
  }
  if (req.method !== 'GET' || match[2]) throw new RequestError(405, 'Unsupported order operation')
  return ownerTransaction(owner.pool, subject, async db => {
    const [order] = await stallOrders(db, { ticket })
    if (!order) throw new RequestError(404, 'Order not found')
    return order
  })
}
