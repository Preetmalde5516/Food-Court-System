import { randomBytes, createHash } from 'node:crypto'
import { RequestError, validId, jsonBody } from '../http.js'

export const digest = (value) =>
  createHash('sha256').update(value).digest('hex')
export const newKey = (prefix) =>
  prefix + '_' + randomBytes(32).toString('base64url')

export async function claimSlot(owner, req) {
  if (!owner) throw new RequestError(503, 'Owner API not configured')
  if (req.method !== 'POST') throw new RequestError(405, 'POST required')
  const { invitation } = await jsonBody(req)
  if (
    typeof invitation !== 'string' ||
    !/^(invite|change)_[\w-]{43}$/.test(invitation)
  ) {
    throw new RequestError(400, 'Enter a valid stall invitation')
  }
  const key = newKey('owner')
  const {
    rows: [row],
  } = await owner.pool.query(
    invitation.startsWith('change_')
      ? 'SELECT ordering.change_owner_key($1,$2) AS stall'
      : 'SELECT ordering.claim_slot($1,$2) AS stall',
    [digest(invitation), digest(key)],
  )
  if (!row.stall)
    throw new RequestError(
      409,
      'This invitation has expired, was cancelled or has already been used',
    )
  return { stall: row.stall, key }
}

export async function courtAdmin(pool, req, path) {
  if (!pool)
    throw new RequestError(503, 'Court administration is not configured')
  const key = /^Bearer (admin_[\w-]{43})$/.exec(
    req.headers.authorization ?? '',
  )?.[1]
  if (!key) throw new RequestError(401, 'Valid court admin key required')
  const hash = digest(key)
  async function directory() {
    const {
      rows: [row],
    } = await pool.query('SELECT ordering.court_directory($1) AS court', [hash])
    if (!row.court) throw new RequestError(401, 'Invalid court admin key')
    return row.court
  }
  if (req.method === 'GET' && path === '/api/admin/court') return directory()
  let action,
    value = null,
    slot = null,
    invitation
  if (
    (path === '/api/admin/court' && req.method === 'PATCH') ||
    (path === '/api/admin/stalls' && req.method === 'POST')
  ) {
    const { name, diet } = await jsonBody(req)
    if (req.method === 'PATCH' && ['veg', 'mixed'].includes(diet)) {
      await pool.query("SELECT ordering.manage_court($1,'diet',NULL,$2)", [
        hash,
        diet,
      ])
      return directory()
    }
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 100 ||
      /[\x00-\x1f]/.test(name)
    ) {
      throw new RequestError(400, 'Enter a name of up to 100 characters')
    }
    value = name.trim()
    action = req.method === 'PATCH' ? 'rename' : 'create'
  } else {
    const match = path.match(
      /^\/api\/admin\/stalls\/([^/]+)\/(invite|cancel|suspend|resume|remove|restore|open|close|change-key|cancel-change)$/,
    )
    if (!match || !validId(match[1]) || req.method !== 'POST')
      throw new RequestError(404, 'Unknown administration route')
    slot = match[1]
    action = match[2]
    if (action === 'invite') {
      invitation = newKey('invite')
      value = digest(invitation)
    }
  }
  try {
    if (action === 'change-key' || action === 'cancel-change') {
      const code = action === 'change-key' ? newKey('change') : null
      await pool.query('SELECT ordering.request_key_change($1,$2,$3)', [
        hash,
        slot,
        code && digest(code),
      ])
      return { ...(await directory()), change_code: code }
    }
    await pool.query('SELECT ordering.manage_court($1,$2,$3,$4)', [
      hash,
      action,
      slot,
      value,
    ])
  } catch (error) {
    if (error.code === 'FC401')
      throw new RequestError(401, 'Invalid court admin key')
    if (error.code === 'FC404') throw new RequestError(404, 'Stall not found')
    if (error.code === 'FC409')
      throw new RequestError(
        409,
        'This action is no longer available. Refresh the stall list.',
      )
    if (error.code === 'FC412')
      throw new RequestError(
        409,
        'The stall needs an active merchant account before it can open.',
      )
    throw error
  }
  return { ...(await directory()), invitation }
}
