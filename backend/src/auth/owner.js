import { jwtVerify } from 'jose'
import { RequestError } from '../http.js'

export function ownerVerifier(secret) {
  if (!/^[a-f0-9]{64}$/i.test(secret ?? '')) throw new Error('OWNER_JWT_SECRET must be 32 random bytes encoded as hex')
  const key = Buffer.from(secret, 'hex')
  return async authorization => {
    const token = /^Bearer ([^\s]+)$/i.exec(authorization ?? '')?.[1]
    if (token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'], issuer: 'foodcourt', audience: 'owner-menu',
          requiredClaims: ['sub','exp','iat'], maxTokenAge: '1h'
        })
        if (typeof payload.sub === 'string' && payload.sub.trim() && !payload.sub.includes('\0')) return payload.sub
      } catch { /* Do not expose token verification details. */ }
    }
    throw new RequestError(401, 'Valid owner token required')
  }
}
