import { RequestError, validId, jsonBody } from '../http.js'
import { startVisit, currentVisit, endVisit, qrContext } from './service.js'

export function visitToken(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)fc_visit=([^;]+)/)?.[1]
  return validId(token) ? token : null
}

function setCookie(res, secure, token) {
  const attributes = '; HttpOnly; SameSite=Strict; Path=/api; Max-Age=' + (token ? 21600 : 0)
  res.setHeader('Set-Cookie', 'fc_visit=' + (token ?? '') + attributes + (secure ? '; Secure' : ''))
}

export async function visits(pool, req, res, path, secure) {
  const qr = path.match(/^\/api\/visits\/qr\/([^/]+)$/)?.[1]
  if (qr && req.method === 'GET') {
    if (!validId(qr)) throw new RequestError(400, 'Invalid QR ID')
    return qrContext(pool,qr)
  }
  if (path === '/api/visits' && req.method === 'POST') {
    const { qr_id, name, phone } = await jsonBody(req)
    const mobile = typeof phone === 'string' ? phone.replace(/[ ()-]/g,'') : ''
    if (!validId(qr_id) || typeof name !== 'string' || !name.trim() || name.length > 120 ||
        /[\x00-\x1f\x7f]/.test(name) || !/^\+[1-9]\d{6,14}$/.test(mobile)) {
      throw new RequestError(400, 'Expected QR ID, name and international phone number')
    }
    const token = await startVisit(pool,qr_id,name.trim(),mobile)
    setCookie(res,secure,token)
    res.statusCode = 201
    return { started: true }
  }
  if (path !== '/api/visits/current') throw new RequestError(404, 'Unknown visit route')
  const token = visitToken(req)
  if (req.method === 'DELETE') {
    if (token) await endVisit(pool,token)
    setCookie(res,secure,null)
    return { ended: true }
  }
  if (req.method !== 'GET') throw new RequestError(405, 'Unsupported visit operation')
  if (!token) throw new RequestError(401, 'Start a visit first')
  return currentVisit(pool,token)
}
