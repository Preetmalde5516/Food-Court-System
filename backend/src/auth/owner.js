import { jwtVerify } from 'jose'
import { RequestError } from '../http.js'
import { digest } from '../admin/http.js'

export async function ownerTransaction(pool, subject, operation, { repeatable = false } = {}) {
  const db = await pool.connect()
  try {
    await db.query(repeatable ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN ISOLATION LEVEL READ COMMITTED')
    await db.query("SELECT set_config('foodcourt.subject',$1,true)", [subject])
    const { rows: [access] } = await db.query('SELECT count(*) = 1 AS single_slot FROM ordering.menu_stalls()')
    if (!access.single_slot) throw new RequestError(401, 'Owner access is inactive or invalid')
    const result = await operation(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    db.release()
  }
}

export function ownerVerifier(secret) {
  if (!/^[a-f0-9]{64}$/i.test(secret ?? '')) throw new Error('OWNER_JWT_SECRET must be 32 random bytes encoded as hex')
  const key = Buffer.from(secret, 'hex')
  return async (authorization, audience = 'owner-menu') => {
    const token = /^Bearer ([^\s]+)$/i.exec(authorization ?? '')?.[1]
    if (/^owner_[\w-]{43}$/.test(token)) return 'slot:' + digest(token)
    if (token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'], issuer: 'foodcourt', audience,
          requiredClaims: ['sub','exp','iat'], maxTokenAge: '1h'
        })
        if (typeof payload.sub === 'string' && payload.sub.trim() && !payload.sub.includes('\0') && !payload.sub.startsWith('slot:')) return payload.sub
      } catch { /* Do not expose token verification details. */ }
    }
    throw new RequestError(401, 'Valid owner token required')
  }
}
