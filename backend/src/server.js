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
let adapter
const { PAYMENT_DATABASE_URL, PAYMENT_JWT_SECRET } = process.env
if (PAYMENT_DATABASE_URL || PAYMENT_JWT_SECRET) {
  if (!PAYMENT_DATABASE_URL || !/^[a-f0-9]{64}$/i.test(PAYMENT_JWT_SECRET ?? '') ||
      PAYMENT_JWT_SECRET.toLowerCase() === process.env.OWNER_JWT_SECRET?.toLowerCase()) {
    throw new Error('Set PAYMENT_DATABASE_URL and an independent 32-byte hex PAYMENT_JWT_SECRET')
  }
  const payments = new pg.Pool({ connectionString: PAYMENT_DATABASE_URL, connectionTimeoutMillis: 5000 })
  payments.on('error', error => console.error('Payment database connection error:', error.code))
  const { rows: [role] } = await payments.query(`
    SELECT has_function_privilege('ordering.confirm_payment(uuid,text,text,bigint,text,text,text)','EXECUTE') AS enabled,
           has_schema_privilege('foodcourt','USAGE') OR
           has_function_privilege('ordering.begin_visit(uuid,text,text)','EXECUTE') OR
           has_function_privilege('ordering.owner_orders()','EXECUTE') AS privileged
  `)
  if (!role.enabled || role.privileged) throw new Error('Use a separate restricted payment role')
  adapter = { pool: payments, key: Buffer.from(PAYMENT_JWT_SECRET,'hex') }
}
let admin
if (process.env.ADMIN_DATABASE_URL) {
  admin = new pg.Pool({ connectionString: process.env.ADMIN_DATABASE_URL, connectionTimeoutMillis: 5000 })
  admin.on('error', error => console.error('Admin connection error:', error.code))
  const { rows: [access] } = await admin.query(`
    SELECT has_function_privilege('ordering.court_directory(text)','EXECUTE')
       AND has_function_privilege('ordering.manage_court(text,text,uuid,text)','EXECUTE')
       AND NOT has_schema_privilege('foodcourt','USAGE')
       AND NOT EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
           WHERE n.nspname='ordering' AND p.proname NOT IN ('court_directory','manage_court','request_key_change')
           AND has_function_privilege(p.oid,'EXECUTE')) AS isolated
  `)
  if (!access.isolated) throw new Error('Use a restricted court administration role')
}
const server = createCartServer(pool, { secure: process.env.NODE_ENV === 'production', owner, adapter, admin })
server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
  console.log('Food court API listening on 127.0.0.1:' + server.address().port)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => {
    pool.end()
    owner?.pool.end()
    adapter?.pool.end()
    admin?.end()
  }))
}
