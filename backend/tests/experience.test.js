import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createFixture, demoOwnerToken } from './fixture.js'

test('court policy and variant purchases', async (t) => {
  const { base, qr, secret, adminKey, db } = await createFixture((fn) =>
    t.after(fn),
  )
  let cookie = ''
  async function api(path, method = 'GET', body, key, status = 200) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
        ...(key ? { authorization: 'Bearer ' + key } : { cookie }),
      },
      body: JSON.stringify(body),
    })
    if (path === 'visits') cookie = res.headers.get('set-cookie').split(';')[0]
    assert.equal(res.status, status, path)
    return res.json()
  }
  await api('visits', 'POST', { qr_id: qr }, null, 201)
  assert.equal((await fetch(base + 'events')).status, 401)
  for (let n = 0; n < 2; n++) {
    const stream = await fetch(base + 'events', { headers: { cookie } })
    assert.equal(stream.headers.get('content-type'), 'text/event-stream')
    const reader = stream.body.getReader()
    assert.match(
      new TextDecoder().decode((await reader.read()).value),
      /data: {}/,
    )
    await reader.cancel()
  }
  const menu = await api('menu')
  const chef = await demoOwnerToken(secret, 'Chula Dosa')
  const policy = (diet, status) =>
    api('admin/court', 'PATCH', { diet }, adminKey, status)
  await policy('veg', 409)
  const classify = (i, preparations, key, status) =>
    api(
      'owner/stalls/' + i.stall_id + '/items/' + i.item_id,
      'PATCH',
      { preparations },
      key,
      status,
    )
  const a = menu[0]
  await classify(a, { 'Non-Veg': 0, Jain: 0 }, chef, 409)
  for (const i of menu)
    await classify(
      i,
      { Regular: 0, Jain: 2000, Swaminarayan: 1000 },
      await demoOwnerToken(secret, i.stall_name),
    )
  await policy('mixed')
  await classify(a, { 'Non-Veg': 0 }, chef)
  await policy('veg', 409)
  await classify(a, { Regular: 0, Jain: 2000 }, chef)
  await policy('veg')
  await classify(a, { 'Non-Veg': 0 }, chef, 409)
  await api(
    'owner/stalls/' + a.stall_id + '/kitchen',
    'PUT',
    { minutes: 12, capacity: 3, delay: 5 },
    chef,
  )
  assert.equal(
    (await api('stalls')).find((s) => s.stall_id === a.stall_id).minutes,
    12,
  )
  const add = (p, price, status) =>
    api(
      'cart/items/' + a.item_id + '?preparation=' + p,
      'PUT',
      { quantity: 1, price_minor: price, currency: 'INR' },
      null,
      status,
    )
  await add('Jain', a.price_minor, 409)
  await add('Jain', Number(a.price_minor) + 2000)
  await add('Regular', a.price_minor)
  const hours = async (config) =>
    api(
      'owner/stalls/' + a.stall_id + '/kitchen',
      'PUT',
      { minutes: 10, delay: 0, capacity: 2, ...config },
      chef,
    )
  await api(
    'owner/stalls/' + a.stall_id + '/kitchen',
    'PUT',
    { minutes: 10, capacity: 2, delay: 0, until: '2099-02-31T12:00' },
    chef,
    400,
  )
  await hours({ until: '2099-01-01T12:00' })
  assert.equal((await api('cart')).can_checkout, false)
  await api(
    'cart/checkout',
    'POST',
    { name: 'Test', phone: '+12025550123' },
    null,
    409,
  )
  const schedule = await db.query(
    "SELECT service_hours($1,$2)->>'status' AS state",
    [
      { week: [{ day: 4, from: '22:00', to: '02:00' }] },
      '2026-01-02T01:00:00+05:30',
    ],
  )
  assert.equal(schedule.rows[0].state, 'Open')
  await hours({ mode: 'Busy', delay: 10 })
  const { orders } = await api('cart/checkout', 'POST', {
    name: 'Test',
    phone: '+12025550123',
  })
  assert.equal(Number(orders[0].estimate), 20)
  assert.match(orders[0].token, /^[A-Z]+-001$/)
  const tokens = await Promise.all(
    Array.from({ length: 4 }, async () => {
      const visit = await fetch(base + 'visits', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ qr_id: qr }),
      })
      const headers = {
        cookie: visit.headers.get('set-cookie').split(';')[0],
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      }
      await fetch(base + 'cart/items/' + a.item_id + '?preparation=Regular', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          quantity: 1,
          price_minor: a.price_minor,
          currency: 'INR',
        }),
      })
      const response = await fetch(base + 'cart/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Test', phone: '+12025550123' }),
      })
      return (await response.json()).orders[0].token
    }),
  )
  assert.equal(new Set(tokens).size, 4)
  // Exercise the real trigger at the IST midnight boundary without changing a host clock.
  await db.query(
    'CREATE TEMP TABLE token_probe(stall_id uuid,created_at timestamptz,business_day date,display_token text)',
  )
  await db.query(
    'CREATE TRIGGER token_test BEFORE INSERT ON token_probe FOR EACH ROW EXECUTE FUNCTION stamp_token()',
  )
  const probe = await db.query(
    "INSERT INTO token_probe(stall_id,created_at) VALUES($1,'2024-01-01 18:28Z'),($1,'2024-01-01 18:29Z'),($1,'2024-01-01 18:30Z') RETURNING display_token",
    [a.stall_id],
  )
  assert.deepEqual(
    probe.rows.map((x) => x.display_token.split('-')[1]),
    ['001', '002', '001'],
  )
  const rollover = await db.query(
    "SELECT (t AT TIME ZONE 'Asia/Kolkata')::date AS day FROM (VALUES ('2026-01-01 18:29Z'::timestamptz),('2026-01-01 18:30Z')) v(t)",
  )
  assert.notDeepEqual(rollover.rows[0], rollover.rows[1])
  const review = (stars, status) =>
    api(
      'reviews',
      'PUT',
      { order_id: orders[0].order_id, item_id: a.item_id, stars },
      null,
      status,
    )
  await review(4, 404)
  await db.query(
    "SELECT ordering.record_result($1,'test','Chula Dosa',$2,'INR','mock-rating','paid')",
    [orders[0].attempt_id, orders[0].total_minor],
  )
  for (const action of ['preparing', 'ready'])
    await api(
      'owner/orders/' + orders[0].order_id + '/' + action,
      'POST',
      {},
      chef,
    )
  assert.equal((await review(4)).id, (await review(5)).id)
  assert.equal((await api('menu?stall_id=' + a.stall_id))[0].rating.count, '1')
  const reviewId = (await review(4)).id
  await api(
    'owner/stalls/' + a.stall_id + '/reviews/' + reviewId,
    'PUT',
    { reply: 'Thank you' },
    chef,
  )
  assert.equal(
    (await api('menu?stall_id=' + a.stall_id))[0].rating.recent[0].reply,
    'Thank you',
  )
  await api(
    'owner/stalls/' + menu[1].stall_id + '/reviews/' + reviewId,
    'PUT',
    { reply: 'Wrong stall' },
    await demoOwnerToken(secret, 'Mocktail Bar'),
    404,
  )
  const topping = { name: 'Cheese', price: 3000, available: true }
  await api(
    'owner/stalls/' + a.stall_id + '/items/' + a.item_id,
    'PATCH',
    { extras: [{ name: 'Extras', min: 1, max: 1, options: [topping] }] },
    chef,
  )
  const customise = (price, status) =>
    api(
      'cart/items/' + a.item_id + '?preparation=Jain',
      'PUT',
      {
        quantity: 2,
        currency: 'INR',
        price_minor: 30000,
        selections: [{ group: 'Extras', name: 'Cheese', price }],
      },
      null,
      status,
    )
  await customise(0, 409)
  assert.equal((await customise(3000)).total_minor, '60000')
  const options = (available) =>
    api(
      'owner/stalls/' + a.stall_id + '/items/' + a.item_id,
      'PATCH',
      {
        extras: [
          {
            name: 'Extras',
            min: 1,
            max: 1,
            options: [{ ...topping, available }],
          },
        ],
      },
      chef,
    )
  await options(false)
  await customise(3000, 409)
  await api(
    'cart/checkout',
    'POST',
    { name: 'Test', phone: '+12025550123' },
    null,
    409,
  )
  await options(true)
  const hostCookie = cookie
  const group = (action, invitation, status) =>
    api('group', 'POST', { action, invitation }, null, status)
  const { invitation } = await group('create')
  await api('visits', 'POST', { qr_id: qr }, null, 201)
  const friend = cookie
  await review(1, 404)
  await group('join', invitation)
  await group('lock', null, 409)
  await api(
    'cart/checkout',
    'POST',
    { name: 'Fiction', phone: '+12025550123' },
    null,
    409,
  )
  await customise(3000)
  cookie = hostCookie
  const locked = await Promise.allSettled([group('lock'), group('lock')])
  assert.equal(locked.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(locked.find((x) => x.status === 'rejected').reason.actual, 409)
  assert.equal((await api('cart')).total_minor, '120000')
  cookie = friend
  await customise(3000, 409)
  cookie = hostCookie
  await api(
    'cart/checkout',
    'POST',
    { name: 'Test', phone: '+12025550123', group_id: randomUUID() },
    null,
    409,
  )
  const purchase = await api('cart/checkout', 'POST', {
    group_id: (await api('group')).group_id,
    name: 'Test',
    phone: '+12025550123',
  })
  assert.equal(purchase.total_minor, '120000')
  cookie = friend
  await api(
    'orders/' + purchase.orders[0].order_id,
    'GET',
    undefined,
    null,
    404,
  )
  await group('join', invitation, 409)
  assert.equal(
    (await api('stalls')).find((s) => s.stall_id === a.stall_id).starting_minor,
    '28000',
  )
  const stale = await group('create')
  await group('lock')
  await db.query(
    "UPDATE parties SET expires=now()-interval '1 minute' WHERE id=$1",
    [stale.group_id],
  )
  await api(
    'cart/checkout',
    'POST',
    { group_id: stale.group_id, name: 'Test', phone: '+12025550123' },
    null,
    409,
  )
  assert.equal(orders[0].work, '0')
  assert.equal(orders[0].items.length, 2)
  assert.ok(orders[0].items.some((i) => i.preparation === 'Jain'))
})
