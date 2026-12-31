import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import pg from 'pg'
import { SignJWT } from 'jose'
import { newKey, digest } from '../src/admin/http.js'

export function demoOwnerToken(secret, subject) {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(subject)
    .setIssuer('foodcourt').setAudience(['owner-menu', 'owner-orders'])
    .setIssuedAt().setExpirationTime('1h').sign(secret)
}

const read = path => readFile(new URL('../../' + path, import.meta.url), 'utf8')
const admin = {
  host: '127.0.0.1', port: 55432, user: 'foodcourt_dev', database: 'postgres',
  password: (await read('.local/dev-password')).trim()
}

export async function createFixture(after) {
  const id = randomBytes(10).toString('hex')
  const database = 'cart_test_' + id
  const role = 'cart_guest_' + id
  const adminRole = 'court_admin_' + id
  const adminPassword = randomBytes(24).toString('hex')
  const adminKey = newKey('admin')
  const adminDb = new pg.Pool({ ...admin, database, user: adminRole, password: adminPassword })
  const paymentRole = 'payment_api_' + id
  const paymentPassword = randomBytes(24).toString('hex')
  const paymentSecret = randomBytes(32)
  const paymentDb = new pg.Pool({ ...admin, database, user: paymentRole, password: paymentPassword })
  const workerRole = 'pickup_worker_' + id
  const workerPassword = randomBytes(24).toString('hex')
  const worker = new pg.Pool({ ...admin, database, user: workerRole, password: workerPassword })
  const ownerRole = 'menu_owner_' + id
  const ownerPassword = randomBytes(24).toString('hex')
  const secret = randomBytes(32)
  const password = randomBytes(24).toString('hex')
  const root = new pg.Client(admin)
  await root.connect()
  let child, db
  await root.query('CREATE DATABASE ' + database + ' TEMPLATE template0')
  after(async () => {
    try {
      if (child?.exitCode === null) child.kill()
      await worker.end()
      await adminDb.end()
      await paymentDb.end()
      await db?.end()
      await root.query('DROP DATABASE ' + database + ' WITH (FORCE)')
      await root.query('DROP ROLE IF EXISTS ' + role)
      await root.query('DROP ROLE IF EXISTS ' + adminRole)
      await root.query('DROP ROLE IF EXISTS ' + ownerRole)
      await root.query('DROP ROLE IF EXISTS ' + workerRole)
      await root.query('DROP ROLE IF EXISTS ' + paymentRole)
    } finally {
      await root.end()
    }
  })
  await root.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'")
  await root.query("CREATE ROLE " + adminRole + " LOGIN PASSWORD '" + adminPassword + "'")
  await root.query("CREATE ROLE " + ownerRole + " LOGIN PASSWORD '" + ownerPassword + "'")
  await root.query("CREATE ROLE " + workerRole + " LOGIN PASSWORD '" + workerPassword + "'")
  await root.query("CREATE ROLE " + paymentRole + " LOGIN PASSWORD '" + paymentPassword + "'")
  db = new pg.Client({ ...admin, database })
  await db.connect()
  for (const file of ['001_initial', '002_ordering', '003_cart', '004_menu', '005_notifications', '006_orders', '007_payments', '008_visits', '009_stall_directory', '010_checkout_contact', '011_court_admin','012_storefronts', '013_counter_payments', '014_stall_sales', '015_pickup_contact', '016_ticket_phone', '017_owner_key_change', '018_preparations', '019_wait', '020_tokens', '021_hours', '022_extras', '023_reviews', '024_translations', '025_updates', '026_groups', '027_review_guards', '028_fifo_wait', '029_catalog']) {
    await db.query(await read('database/migrations/' + file + '.sql'))
  }
  await db.query((await read('database/guest-grants.sql')).replaceAll(':"guest_api"', role))
  await db.query((await read('database/admin-grants.sql')).replaceAll(':"admin_api"', adminRole))
  await db.query((await read('database/menu-grants.sql')).replaceAll(':"owner_api"', ownerRole))
  await db.query((await read('database/order-grants.sql')).replaceAll(':"owner_api"', ownerRole))
  await db.query((await read('database/worker-grants.sql')).replaceAll(':"worker_api"', workerRole))
  await db.query((await read('database/payment-grants.sql')).replaceAll(':"payment_api"', paymentRole))
  await db.query('SET search_path = foodcourt,pg_catalog')
  const insert = async (sql, ...params) => (await db.query(sql + ' RETURNING id', params)).rows[0].id
  const court = await insert("INSERT INTO courts(name) VALUES ('Test')")
  await db.query('INSERT INTO court_admins(key_hash,court_id) VALUES ($1,$2)',[digest(adminKey),court])
  const qr = await insert('INSERT INTO qr_codes(court_id) VALUES ($1)', court)
  for (const [stall, name, price] of [['Chula Dosa','Jini Roll Dosa',25000],['Mocktail Bar','Blue Lagoon',16000]]) {
    const owner = await insert('INSERT INTO owners(auth_subject) VALUES ($1)', stall)
    const s = await insert('INSERT INTO stalls(court_id,owner_id,name,accepting_orders) VALUES ($1,$2,$3,true)', court, owner, stall)
    await insert("INSERT INTO payment_accounts(stall_id,provider,merchant_ref,active) VALUES ($1,'test',$2,true)", s, stall)
    await insert('INSERT INTO menu_items(stall_id,name,price_minor) VALUES ($1,$2,$3)', s, name, price)
  }

  child = spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0', NODE_ENV: 'test',
      OWNER_JWT_SECRET: secret.toString('hex'),
      ADMIN_DATABASE_URL: 'postgresql://' + adminRole + ':' + adminPassword + '@127.0.0.1:55432/' + database,
      PAYMENT_JWT_SECRET: paymentSecret.toString('hex'),
      PAYMENT_DATABASE_URL: 'postgresql://' + paymentRole + ':' + paymentPassword + '@127.0.0.1:55432/' + database,
      OWNER_DATABASE_URL: 'postgresql://' + ownerRole + ':' + ownerPassword + '@127.0.0.1:55432/' + database,
      DATABASE_URL: 'postgresql://' + role + ':' + password + '@127.0.0.1:55432/' + database },
    windowsHide: true, stdio: ['ignore','pipe','inherit']
  })
  const [started] = await Promise.race([
    once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('Server startup failed') })
  ])
  const base = 'http://127.0.0.1:' + started.toString().trim().split(':').at(-1) + '/api/'
  return { base, qr, court, insert, db, secret, paymentSecret, paymentDb, worker, adminKey, adminDb }
}
