import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import pg from 'pg'
import { SignJWT } from 'jose'
import { deliverNext } from '../src/notifications/worker.js'
import { paymentTarget } from '../src/payments/service.js'

const read = path => readFile(new URL('../../' + path, import.meta.url), 'utf8')
const admin = {
  host: '127.0.0.1', port: 55432, user: 'foodcourt_dev', database: 'postgres',
  password: (await read('.local/dev-password')).trim()
}

test('food court API against disposable PostgreSQL', async t => {
  const id = randomBytes(10).toString('hex')
  const database = 'cart_test_' + id
  const role = 'cart_guest_' + id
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
  t.after(async () => {
    try {
      if (child?.exitCode === null) child.kill()
      await worker.end()
      await paymentDb.end()
      await db?.end()
      await root.query('DROP DATABASE ' + database + ' WITH (FORCE)')
      await root.query('DROP ROLE IF EXISTS ' + role)
      await root.query('DROP ROLE IF EXISTS ' + ownerRole)
      await root.query('DROP ROLE IF EXISTS ' + workerRole)
      await root.query('DROP ROLE IF EXISTS ' + paymentRole)
    } finally {
      await root.end()
    }
  })
  await root.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'")
  await root.query("CREATE ROLE " + ownerRole + " LOGIN PASSWORD '" + ownerPassword + "'")
  await root.query("CREATE ROLE " + workerRole + " LOGIN PASSWORD '" + workerPassword + "'")
  await root.query("CREATE ROLE " + paymentRole + " LOGIN PASSWORD '" + paymentPassword + "'")
  db = new pg.Client({ ...admin, database })
  await db.connect()
  for (const file of ['001_initial', '002_ordering', '003_cart', '004_menu', '005_notifications', '006_orders', '007_payments', '008_visits']) {
    await db.query(await read('database/migrations/' + file + '.sql'))
  }
  await db.query((await read('database/guest-grants.sql')).replaceAll(':"guest_api"', role))
  await db.query((await read('database/menu-grants.sql')).replaceAll(':"owner_api"', ownerRole))
  await db.query((await read('database/order-grants.sql')).replaceAll(':"owner_api"', ownerRole))
  await db.query((await read('database/worker-grants.sql')).replaceAll(':"worker_api"', workerRole))
  await db.query((await read('database/payment-grants.sql')).replaceAll(':"payment_api"', paymentRole))
  await db.query('SET search_path = foodcourt,pg_catalog')
  const insert = async (sql, ...params) => (await db.query(sql + ' RETURNING id', params)).rows[0].id
  const court = await insert("INSERT INTO courts(name) VALUES ('Test')")
  const qr = await insert('INSERT INTO qr_codes(court_id) VALUES ($1)', court)
  for (const [stall, name, price] of [['Chula Dosa','Jini Roll Dosa',25000],['Mocktail Bar','Blue Lagoon',16000]]) {
    const owner = await insert('INSERT INTO owners(auth_subject) VALUES ($1)', stall)
    const s = await insert('INSERT INTO stalls(court_id,owner_id,name,accepting_orders) VALUES ($1,$2,$3,true)', court, owner, stall)
    await insert("INSERT INTO payment_accounts(stall_id,provider,merchant_ref,active) VALUES ($1,'test',$2,true)", s, stall)
    await insert('INSERT INTO menu_items(stall_id,name,price_minor) VALUES ($1,$2,$3)', s, name, price)
  }

  child = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: '0', NODE_ENV: 'test',
      OWNER_JWT_SECRET: secret.toString('hex'),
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
  async function request(method, path, cookie = '', body, status = 200, headers = {}) {
    const response = await fetch(base + path, {
      method, headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
    })
    const data = await response.json()
    assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(data))
    if (status !== 201 || path !== 'visits') return data
    const session = response.headers.get('set-cookie')
    assert.match(session, /HttpOnly; SameSite=Strict/)
    assert.deepEqual(data, { started: true })
    return session.split(';')[0]
  }
  await request('GET','cart','',undefined,401)
  const form = { qr_id: qr, name: 'Guest', phone: '+12025550123' }
  await request('POST','visits','',{ ...form, qr_id: randomUUID() },404)
  const one = await request('POST','visits','',form,201)
  const two = await request('POST','visits','',form,201)
  assert.notEqual(one,two)
  const [dosa, drink] = await request('GET','menu',one)
  await t.test('QR context, private visit details and revocation', async () => {
    const inactive = await insert('INSERT INTO qr_codes(court_id,active) VALUES ($1,false)',court)
    await request('GET','visits/qr/'+inactive,'',undefined,404)
    await request('POST','visits','',{...form,qr_id:inactive},404)
    await request('POST','visits','',{...form,phone:'123'},400)
    await request('POST','visits','',{...form,name:'   '},400)
    await request('GET','visits/current','',undefined,401)
    assert.deepEqual(await request('GET','visits/qr/'+qr),{court_name:'Test',currency:'INR',location_label:null})
    const guest = await request('POST','visits','',{...form,name:'  Pat  ',phone:'+1 (202) 555-0123'},201)
    const info = await request('GET','visits/current',guest)
    assert.equal(info.customer_name,'Pat')
    assert.equal(info.phone_suffix,'0123')
    assert.equal(Date.parse(info.expires_at)-Date.parse(info.created_at),21600000)
    assert.ok(!JSON.stringify(info).includes(form.phone) && !('id' in info))
    await request('PUT','cart/items/'+dosa.item_id,guest,{quantity:1,price_minor:'25000',currency:'INR'})
    const logout = await fetch(base+'visits/current',{method:'DELETE',headers:{cookie:guest}})
    assert.equal(logout.status,200)
    assert.match(logout.headers.get('set-cookie'),/Max-Age=0/)
    assert.deepEqual(await request('DELETE','visits/current',guest),{ended:true})
    for (const route of ['visits/current','cart','menu','payments','orders','notifications']) {
      await request('GET',route,guest,undefined,401)
    }
    assert.equal((await db.query('SELECT count(*) FROM cart_lines')).rows[0].count,'0')
    assert.equal((await request('GET','visits/current',one)).customer_name,'Guest')
  })
  const sign = (subject, expiry = '5m', key = secret, audience = 'owner-menu') => new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' }).setSubject(subject).setIssuedAt()
    .setIssuer('foodcourt').setAudience(audience).setExpirationTime(expiry).sign(key)
  const asOwner = token => (method, path, body, status = 200) =>
    request(method, 'owner/' + path, '', body, status, { authorization: 'Bearer ' + token })
  const ownerA = asOwner(await sign('Chula Dosa'))
  const ownerB = asOwner(await sign('Mocktail Bar'))
  const baseA = 'stalls/' + dosa.stall_id
  const items = baseA + '/items'
  const categories = baseA + '/categories'
  await t.test('owner authentication and stall isolation', async () => {
    await request('GET','owner/menu',one,undefined,401,{ 'x-owner-id':'Chula Dosa' })
    await asOwner(await sign('Chula Dosa',1))('GET','menu',undefined,401)
    await asOwner(await sign('Chula Dosa','5m',randomBytes(32)))('GET','menu',undefined,401)
    assert.deepEqual((await ownerA('GET','menu')).stalls.map(s=>s.stall_id),[dosa.stall_id])
    assert.deepEqual((await ownerB('GET','menu')).stalls.map(s=>s.stall_id),[drink.stall_id])
    await ownerB('PATCH',items+'/'+dosa.item_id,{price_minor:1},404)
    await ownerA('PATCH',items+'/'+drink.item_id,{available:false},404)
    await ownerB('POST',categories,{name:'Unauthorized'},404)
    await ownerA('POST',items,{name:'Invalid',price_minor:1.5},400)
    await ownerA('PATCH',items+'/'+dosa.item_id,{stall_id:drink.stall_id},400)
  })
  await t.test('category lifecycle, guest filters and soft removal', async () => {
    await ownerA('POST',categories,{name:'Hot snacks'},201)
    await ownerA('POST',categories,{name:'Hot snacks'},409)
    const item = await ownerA('POST',items,{name:'Sada Dosa',price_minor:'9000',category:'Hot snacks'},201)
    await ownerA('PATCH',categories+'/Hot%20snacks',{name:'Breakfast'})
    const filtered = await request('GET','menu?stall_id='+dosa.stall_id+'&category=Breakfast&q=SADA',one)
    assert.deepEqual(filtered.map(i => i.item_id),[item.id])
    await ownerA('DELETE',categories+'/Breakfast',undefined,409)
    await ownerA('DELETE',items+'/'+item.id)
    assert.deepEqual(await request('GET','menu?q=sada',one),[])
    const updated = await ownerA('PATCH',items+'/'+item.id,{category:null,description:'Plain dosa'})
    assert.equal(updated.available,false)
    assert.equal(updated.price_minor,'9000')
    await ownerA('DELETE',categories+'/Breakfast')
    assert.deepEqual((await ownerA('GET','menu')).stalls[0].categories,[])
  })
  const path = item => 'cart/items/' + item.item_id
  const line = (item, quantity = 1) => ({ quantity, price_minor: item.price_minor, currency: item.currency })
  await request('PUT',path(dosa),one,line(dosa,-1),400)
  await request('PUT',path(dosa),one,{ ...line(dosa), price_minor: 1 },409)
  await request('PUT',path(dosa),one,line(dosa),403,{ origin: 'https://foreign.example' })
  await request('PUT',path(dosa),one,line(dosa,2))
  await request('PUT',path(dosa),one,line(dosa))
  const cart = await request('PUT',path(drink),one,line(drink))
  assert.equal(cart.total_minor,'41000')
  assert.deepEqual(cart.stalls.map(s => s.subtotal_minor),['25000','16000'])
  assert.equal(cart.can_checkout,true)
  assert.equal((await request('GET','cart',two)).stalls.length,0)
  await request('PUT',path(dosa),two,line(dosa))
  await request('POST','cart/checkout',one,undefined,400)
  const submit = (cookie,key,status) => request('POST','cart/checkout',cookie,undefined,status,{ 'idempotency-key': key })
  const key = randomUUID()
  const [a,b] = await Promise.all([submit(one,key),submit(one,key)])
  assert.deepEqual(a,b)
  assert.equal(a.orders.length,2)
  assert.deepEqual(a.orders.map(o => o.items[0].unit_price_minor).sort(),['16000','25000'])
  assert.equal(a.total_minor,'41000')
  assert.equal((await db.query('SELECT count(*) FROM payments')).rows[0].count,'2')
  const receiptPath = 'checkouts/' + a.checkout_id
  await t.test('visit-scoped order history, ticket detail and checkout balance', async () => {
    await request('GET','orders','',undefined,401)
    assert.deepEqual((await request('GET','orders',one)).orders,a.orders)
    assert.deepEqual((await request('GET','orders',two)).orders,[])
    const detail = 'orders/' + a.orders[0].order_id
    assert.deepEqual(await request('GET',detail,one),a.orders[0])
    assert.deepEqual(await request('GET',receiptPath,one),a)
    assert.equal(a.paid_minor,'0')
    assert.equal(a.outstanding_minor,'41000')
    await request('GET',detail,two,undefined,404)
    await request('GET',receiptPath,two,undefined,404)
    await request('GET','orders/invalid',one,undefined,400)
    await request('POST',detail,one,undefined,405)
  })
  const first = a.orders.find(o => o.stall_id === dosa.stall_id)
  const second = a.orders.find(o => o.stall_id === drink.stall_id)
  const event = (o,merchant,status) => ({ attempt_id:o.attempt_id,provider:'test',merchant_ref:merchant,
    amount_minor:o.total_minor,currency:'INR',provider_ref:randomUUID(),status })
  const callback = async (data, status = 200, key = paymentSecret) => {
    const jwt = await new SignJWT(data).setProtectedHeader({alg:'HS256'}).setIssuedAt()
      .setIssuer('foodcourt-payment-adapter').setAudience('payment-result').setExpirationTime('2m').sign(key)
    return request('POST','payments/result','',undefined,status,{authorization:'Bearer '+jwt})
  }
  let retry
  await t.test('signed results, scoped attempt history and concurrent retries', async () => {
    const path = 'payments/'+second.attempt_id
    const target = await paymentTarget(paymentDb,second.attempt_id)
    assert.equal(target.merchant_ref,'Mocktail Bar')
    assert.equal(target.idempotencyKey,second.attempt_id)
    assert.equal((await request('GET','payments',one)).payments.length,2)
    assert.deepEqual((await request('GET','payments',two)).payments,[])
    await request('GET',path,two,undefined,404)
    await request('POST',path+'/retry',one,undefined,409)
    const failed = event(second,'Mocktail Bar','failed')
    await request('POST','payments/result',one,failed,401)
    await callback(failed,401,secret)
    await callback({...failed,amount_minor:'1'},409)
    await callback({...failed,merchant_ref:'Chula Dosa'},409)
    assert.equal((await callback(failed)).result,'recorded')
    assert.equal((await callback(failed)).result,'duplicate')
    await callback({...failed,status:'paid'},409)
    assert.equal((await request('GET',path,one)).can_retry,true)
    await request('POST',path+'/retry',two,undefined,404)
    const repeat = () => request('POST',path+'/retry',one)
    const [next,duplicate] = await Promise.all([repeat(),repeat()])
    assert.deepEqual(next,duplicate)
    assert.equal(next.retry_of,second.attempt_id)
    assert.equal(next.amount_minor,'16000')
    assert.equal(next.status,'pending')
    assert.ok(!('merchant_ref' in next))
    assert.equal((await request('GET','payments',one)).payments.length,3)
    retry = next
  })
  await t.test('independent ready alerts, private inbox and leased delivery', async () => {
    const kitchen = async name => asOwner(await sign(name,'5m',secret,'owner-orders'))
    const chef = await kitchen('Chula Dosa')
    const bar = await kitchen('Mocktail Bar')
    const order = 'orders/' + first.order_id + '/'
    const readPath = 'notifications/' + first.order_id + '/read'
    const inbox = cookie => request('GET','notifications',cookie)
    await ownerA('GET','orders',undefined,401)
    await chef('POST',order+'preparing',undefined,409)
    const success = event(first,'Chula Dosa','paid')
    assert.equal((await callback(success)).result,'recorded')
    await request('POST','payments/'+first.attempt_id+'/retry',one,undefined,409)
    const partial = await request('GET',receiptPath,one)
    assert.equal(partial.paid_minor,'25000')
    assert.equal(partial.outstanding_minor,'16000')
    await chef('POST',order+'ready',undefined,409)
    await bar('GET','orders/'+first.order_id,undefined,404)
    await chef('GET','orders?stage=wrong',undefined,400)
    await chef('GET','orders?limit=0',undefined,400)
    assert.equal((await chef('GET','orders')).orders.length,1)
    assert.deepEqual((await bar('GET','orders')).orders,[])
    await chef('POST',order+'preparing')
    await bar('POST',order+'ready',undefined,404)
    assert.equal((await inbox(one)).unread,0)
    const [ready, concurrent] = await Promise.all([chef('POST',order+'ready'),chef('POST',order+'ready')])
    assert.deepEqual(concurrent,ready)
    assert.deepEqual(await chef('POST',order+'ready'),ready)
    const feed = await inbox(one)
    assert.equal(feed.unread,1)
    assert.equal(feed.notifications[0].pickup_reference,first.order_id)
    assert.match(feed.notifications[0].message,/Chula Dosa/)
    assert.ok(!JSON.stringify(feed).includes(form.phone))
    assert.deepEqual((await inbox(two)).notifications,[])
    await request('POST',readPath,two,undefined,404)
    const seen = await request('POST',readPath,one)
    assert.deepEqual(await request('POST',readPath,one),seen)
    assert.equal((await inbox(one)).unread,0)
    await assert.rejects(worker.query('SELECT * FROM foodcourt.visits'),{code:'42501'})
    const due = () => db.query("UPDATE ready_notifications SET next_attempt_at=now() WHERE sent_at IS NULL")
    const calls = []
    const send = async payload => { calls.push(payload); return 'mock-message' }
    assert.equal(await deliverNext(worker,async () => { throw new Error('offline') }),'retry')
    assert.equal(await deliverNext(worker,send),'idle')
    await due()
    const results = await Promise.all([deliverNext(worker,send),deliverNext(worker,send)])
    assert.deepEqual(results.sort(),['idle','sent'])
    assert.equal(calls.length,1)
    assert.equal(calls[0].to,form.phone)
    assert.equal(calls[0].message,feed.notifications[0].message)
    assert.equal(calls[0].idempotencyKey,first.order_id)
    assert.deepEqual((await db.query('SELECT attempts,provider_message_ref,delivery_state FROM pickup_jobs')).rows,
      [{attempts:2,provider_message_ref:'mock-message',delivery_state:'sent'}])
    await chef('POST',order+'collected')
    const history = await chef('GET','orders?stage=collected&limit=1&stall_id='+dosa.stall_id)
    const ticket = await chef('GET','orders/'+first.order_id)
    assert.deepEqual(history.orders,[ticket])
    assert.equal(ticket.stall_name,'Chula Dosa')
    assert.equal(ticket.payment_status,'paid')
    assert.equal(ticket.items[0].unit_price_minor,'25000')
    assert.ok(ticket.created_at && ticket.preparing_at && ticket.ready_at && ticket.collected_at)
    for (const field of ['checkout_id','attempt_id','phone','visit_id']) assert.ok(!(field in ticket))
    assert.deepEqual((await chef('GET','orders')).orders,[])
    assert.deepEqual((await chef('GET','orders?stage=all&offset=1')).orders,[])
    assert.deepEqual((await chef('GET','orders?stage=all&stall_id='+drink.stall_id)).orders,[])
    await chef('POST',order+'preparing',undefined,409)
    assert.equal((await request('GET','orders/'+first.order_id,one)).stage,'collected')
    assert.equal((await callback(success)).result,'duplicate')
    await callback(event({...second,attempt_id:retry.attempt_id},'Mocktail Bar','paid'))
    const other = 'orders/'+second.order_id+'/'
    await bar('POST',other+'preparing')
    await bar('POST',other+'ready')
    assert.equal((await request('GET',receiptPath,one)).outstanding_minor,'0')
    const next = await inbox(one)
    assert.equal(next.notifications.length,2)
    assert.equal(next.unread,1)
    assert.match(next.notifications[0].message,/Mocktail Bar/)
    const { rows: [lost] } = await worker.query('SELECT * FROM ordering.claim_pickup()')
    await due()
    for (const state of ['retry','retry','retry','failed']) {
      assert.equal(await deliverNext(worker,async () => null),state)
      await due()
    }
    assert.equal(await deliverNext(worker,send),'idle')
    assert.equal((await worker.query("SELECT ordering.finish_pickup($1,$2,'late') AS ok",
      [second.order_id,lost.lease_id])).rows[0].ok,false)
  })
  assert.equal((await request('GET','cart',one)).total_minor,'0')
  await submit(one,randomUUID(),409)
  await ownerA('PATCH',items+'/'+dosa.item_id,{price_minor:26000})
  assert.equal((await request('GET',receiptPath,one)).total_minor,'41000')
  await submit(two,key,409)
  const stale = await request('GET','cart',two)
  assert.equal(stale.needs_review,true)
  assert.equal(stale.stalls[0].items[0].current_minor,'26000')
  await ownerA('PATCH',items+'/'+dosa.item_id,{available:false})
  assert.equal((await request('GET','cart',two)).stalls[0].items[0].available,false)
  assert.equal((await request('DELETE',path(dosa),two)).stalls.length,0)
  await request('PUT',path(drink),two,line(drink))
  assert.equal((await request('DELETE','cart',two)).total_minor,'0')
  await request('DELETE','visits/current',one)
  assert.equal((await db.query('SELECT count(*) FROM stall_orders')).rows[0].count,'2')
  assert.equal((await db.query('SELECT count(*) FROM ready_notifications')).rows[0].count,'2')
  await db.query('UPDATE visits SET expires_at=now()')
  await request('GET','visits/current',two,undefined,401)
  await request('GET','orders',one,undefined,401)
  await request('GET','notifications',one,undefined,401)
  await request('GET','cart',two,undefined,401)
})
