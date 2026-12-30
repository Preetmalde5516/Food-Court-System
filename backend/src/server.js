import pg from 'pg'
import { createCartServer } from './cart/http.js'
import { ownerVerifier } from './auth/owner.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a guest API connection (see README)')
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })
pool.on('error', error => console.error('Database connection error:', error.code))
const { rows: [access] } = await pool.query(`
  SELECT has_function_privilege('ordering.cart_details(uuid)', 'EXECUTE') AS enabled,
         has_schema_privilege('foodcourt', 'USAGE') AS privileged
`)
if (!access.enabled || access.privileged) throw new Error('Use a restricted guest role with the cart grants')
let owner
if (process.env.OWNER_DATABASE_URL || process.env.OWNER_JWT_SECRET) {
  if (!process.env.OWNER_DATABASE_URL) throw new Error('Missing OWNER_DATABASE_URL')
  const verify = ownerVerifier(process.env.OWNER_JWT_SECRET)
  const menuPool = new pg.Pool({ connectionString: process.env.OWNER_DATABASE_URL, connectionTimeoutMillis: 5000 })
  menuPool.on('error', error => console.error('Menu database connection error:', error.code))
  const { rows: [role] } = await menuPool.query(`
    SELECT has_function_privilege('ordering.menu_stalls()', 'EXECUTE') AS enabled,
           has_schema_privilege('foodcourt','USAGE') OR
           has_function_privilege('ordering.begin_visit(uuid,text,text)','EXECUTE') OR
           has_function_privilege('ordering.record_result(uuid,text,text,bigint,text,text,text)','EXECUTE') AS privileged
  `)
  if (!role.enabled || role.privileged) throw new Error('Use a separate restricted owner menu role')
  owner = { pool: menuPool, verify }
}
const server = createCartServer(pool, { secure: process.env.NODE_ENV === 'production', owner })
server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
  console.log('Food court API listening on 127.0.0.1:' + server.address().port)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => {
    pool.end()
    owner?.pool.end()
  }))
}
