import { RequestError, validId, jsonBody } from '../http.js'
import { ownerTransaction } from '../auth/owner.js'
import { changeStage, receipt, stallOrders, visitOrders } from './service.js'
import { salesReport } from './sales.js'

const active = ['paid','preparing']
const stages = ['pending',...active,'ready','collected','cancelled']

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
  const contact = path.match(/^\/api\/owner\/orders\/([^/]+)\/pickup-contact$/)
  if (contact && req.method === 'GET') {
    const ticket = requireId(contact[1])
    return ownerTransaction(owner.pool,subject,async db=>{
      const { rows:[row] } = await db.query('SELECT ordering.pickup_contact($1) AS phone',[ticket])
      if (!row.phone) throw new RequestError(404,'Pickup contact unavailable')
      return row
    })
  }
  if (path === '/api/owner/orders/sales' && req.method === 'GET') {
    return salesReport(owner,subject,new URL(req.url,'http://localhost').searchParams)
  }
  const counter = path.match(/^\/api\/owner\/orders\/([^/]+)\/payment$/)
  if (counter && req.method === 'POST') {
    const ticket = requireId(counter[1])
    const { method } = await jsonBody(req)
    if (!['cash','upi'].includes(method)) throw new RequestError(400,'Choose cash or direct UPI')
    return ownerTransaction(owner.pool,subject,async db=>{
      const {rows:[row]}=await db.query('SELECT ordering.collect_counter($1,$2) AS paid',[ticket,method])
      if (!row.paid) throw new RequestError(409,'This order cannot be confirmed with that payment method')
      return (await stallOrders(db,{ticket}))[0]
    })
  }
  if (req.method === 'GET' && path === '/api/owner/orders') {
    const params = new URL(req.url, 'http://localhost').searchParams
    const stage = params.get('stage') ?? 'active'
    if (stage === 'summary') {
      const stall = requireId(params.get('stall_id'))
      return ownerTransaction(owner.pool,subject,async db=>{
        const {rows:orders}=await db.query(`
          SELECT order_id,stage FROM ordering.stall_tickets(NULL,$1,$2,NULL,0)
        `,[stall,[...active,'pending']])
        return {orders}
      })
    }
    if (stage === 'queue') {
      const stall = requireId(params.get('stall_id'))
      const readyOffset = pageNumber(params.get('ready_offset') ?? '0',0,2147483647)
      return ownerTransaction(owner.pool,subject,async db=>{
        const {rows:orders}=await db.query(`
          SELECT *,ordering.owner_service(order_id) AS service,
            ordering.ticket_phone(order_id) AS pickup_phone,
            ordering.order_method(order_id,NULL) AS payment_method
          FROM ordering.stall_tickets(NULL,$1,$2,NULL,0)
          ORDER BY (stage='pending'),created_at,order_id`,[stall,[...active,'pending']])
        // Page by ready time rather than placement time: a slower order may finish last.
        const {rows:ready}=await db.query(`
          SELECT *,ordering.owner_service(order_id) AS service,
            ordering.ticket_phone(order_id) AS pickup_phone,
            ordering.order_method(order_id,NULL) AS payment_method
          FROM ordering.stall_tickets(NULL,$1,ARRAY['ready'],NULL,0)
          ORDER BY ready_at DESC,order_id LIMIT 6 OFFSET $2`,[stall,readyOffset])
        return {orders,ready:ready.slice(0,5),has_more_ready:ready.length>5}
      },{repeatable:true})
    }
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
  const match = path.match(/^\/api\/owner\/orders\/([^/]+)(?:\/(preparing|ready))?$/)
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
