import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import pg from 'pg'
import { SignJWT } from 'jose'

const read = path => readFile(new URL('../../' + path, import.meta.url), 'utf8')
const admin = {
  host: '127.0.0.1', port: 55432, user: 'foodcourt_dev', database: 'postgres',
  password: (await read('.local/dev-password')).trim()
}

test('guest cart and owner menus against disposable PostgreSQL', async t => {
  const id = randomBytes(10).toString('hex')
  const database = 'cart_test_' + id
  const role = 'cart_guest_' + id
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
      await db?.end()
      await root.query('DROP DATABASE ' + database + ' WITH (FORCE)')
      await root.query('DROP ROLE IF EXISTS ' + role)
      await root.query('DROP ROLE IF EXISTS ' + ownerRole)
    } finally {
      await root.end()
    }
  })
  await root.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'")
  await root.query("CREATE ROLE " + ownerRole + " LOGIN PASSWORD '" + ownerPassword + "'")
  db = new pg.Client({ ...admin, database })
  await db.connect()
  for (const file of ['001_initial', '002_ordering', '003_cart', '004_menu']) {
    await db.query(await read('database/migrations/' + file + '.sql'))
  }
  await db.query((await read('database/guest-grants.sql')).replaceAll(':"guest_api"', role))
  await db.query((await read('database/menu-grants.sql')).replaceAll(':"owner_api"', ownerRole))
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
  const sign = (subject, expiry = '5m', key = secret) => new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' }).setSubject(subject).setIssuedAt()
    .setIssuer('foodcourt').setAudience('owner-menu').setExpirationTime(expiry).sign(key)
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
  assert.equal((await request('GET','cart',one)).total_minor,'0')
  await submit(one,randomUUID(),409)
  await ownerA('PATCH',items+'/'+dosa.item_id,{price_minor:26000})
  await submit(two,key,409)
  const stale = await request('GET','cart',two)
  assert.equal(stale.needs_review,true)
  assert.equal(stale.stalls[0].items[0].current_minor,'26000')
  await ownerA('PATCH',items+'/'+dosa.item_id,{available:false})
  assert.equal((await request('GET','cart',two)).stalls[0].items[0].available,false)
  assert.equal((await request('DELETE',path(dosa),two)).stalls.length,0)
  await request('PUT',path(drink),two,line(drink))
  assert.equal((await request('DELETE','cart',two)).total_minor,'0')
  await db.query('UPDATE visits SET expires_at=now()')
  await request('GET','cart',two,undefined,401)
})
