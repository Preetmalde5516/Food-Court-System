import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { sandbox } from './sandbox.js'
import { minorUnits, money } from '../src/shared/money.js'

test('shared price handling never rounds through floating point', () => {
  assert.equal(minorUnits('25.5'), '2550')
  assert.equal(money('2550'), '₹25.50')
  assert.equal(money('1'), '₹0.01')
  assert.equal(minorUnits('90071992547409.93'), '9007199254740993')
  assert.throws(() => minorUnits('1.234'))
})
test('customer orders across stalls', async (t) => {
  const cleanup = []
  t.after(async () => {
    while (cleanup.length) await cleanup.pop()()
  })
  const { url, db, qr, ownerKeys, adminKey } = await sandbox((fn) =>
    cleanup.push(fn),
  )
  async function signIn(screen, name) {
    const field = screen.getByLabel('Owner key or signed token')
    await field.waitFor()
    assert.doesNotMatch(
      await screen.locator('body').innerText(),
      /Chula Dosa|Mocktail Bar/,
    )
    await field.fill(ownerKeys[name])
    await screen.getByRole('button', { name: 'Open workspace' }).click()
    await screen.getByRole('heading', { name, exact: true }).waitFor()
    assert.equal(await screen.getByLabel('Switch stall').count(), 0)
    assert.equal(
      await screen
        .getByText(name === 'Chula Dosa' ? 'Mocktail Bar' : 'Chula Dosa', {
          exact: true,
        })
        .count(),
      0,
    )
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  cleanup.push(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  for (const role of ['dosa', 'bar', 'admin']) {
    const response = await page.request.post(url + '__demo/owner/' + role, {
      headers: { Origin: new URL(url).origin },
    })
    assert.equal(response.status(), 404)
  }
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).click()
  await page.goto(url + '?qr=' + qr)
  await page.getByText('Market Square', { exact: true }).waitFor()
  const directory = page.getByRole('region', { name: 'Food stalls' })
  const choose = (name, choice) =>
    directory
      .getByRole('group', { name: 'Order from ' + name })
      .getByRole('button', { name: choice })
      .click()
  await directory.getByText('Chula Dosa').waitFor()
  assert.equal(await page.getByText('Jini Roll Dosa').count(), 0)
  assert.equal(await page.getByRole('searchbox').count(), 0)
  for (const [code, text] of [
    ['hi', 'स्टॉल चुनें'],
    ['gu', 'સ્ટૉલ પસંદ કરો'],
    ['en', 'Choose a stall'],
  ]) {
    await page.getByLabel('Language').selectOption(code)
    await page.getByRole('heading', { name: text }).waitFor()
  }
  await directory.getByText('₹140').waitFor()
  await directory.getByText('₹110').waitFor()
  await directory
    .locator('img')
    .evaluateAll((images) => Promise.all(images.map((i) => i.decode())))
  assert.equal(await directory.locator('img').count(), 2)
  if (process.env.UI_PREVIEW) {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '../.local/directory.png' })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.screenshot({ path: '../.local/desktop-directory.png' })
    await page.setViewportSize({ width: 390, height: 844 })
  }
  await choose('Chula Dosa', 'Dine in')
  if (process.env.UI_PREVIEW) {
    await page.getByRole('heading', { name: 'Chula Dosa' }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '../.local/customer.png' })
  }
  assert.equal(await page.getByLabel('Your name').count(), 0)
  await page.getByRole('heading', { name: 'Chula Dosa' }).waitFor()
  assert.equal(await page.getByText('Blue Lagoon').count(), 0)
  await click('Favourite Jini Roll Dosa')
  await click('All stalls')
  await choose('Chula Dosa', 'Dine in')
  await click('Favourites')
  await page
    .getByRole('button', { name: 'Favourite Jini Roll Dosa', pressed: true })
    .waitFor()
  await click('All dishes')
  await click('Add Jini Roll Dosa')
  await click('All stalls')
  await choose('Mocktail Bar', 'Take away')
  await page.getByRole('heading', { name: 'Mocktail Bar' }).waitFor()
  assert.equal(await page.getByText('Jini Roll Dosa').count(), 0)
  if (process.env.UI_PREVIEW)
    await page.screenshot({ path: '../.local/stalls.png' })
  await click('Add Blue Lagoon')
  await click('All stalls')
  await directory.getByText('Chula Dosa').waitFor()
  assert.equal(await page.getByText('Jini Roll Dosa').count(), 0)
  await page.getByText('View cart', { exact: false }).click()
  await page.getByText('₹410', { exact: true }).waitFor()
  assert.equal(
    await page.getByLabel('Service for Chula Dosa').inputValue(),
    'dine_in',
  )
  assert.equal(
    await page.getByLabel('Service for Mocktail Bar').inputValue(),
    'take_away',
  )
  assert.equal(await page.getByLabel('Mobile number').count(), 0)
  await page.getByLabel('Payment for Mocktail Bar').selectOption('cash')
  await page.getByText(/Pay at Mocktail Bar to confirm/).waitFor()
  await click('Place order')
  await page.getByLabel('Your name').fill('Test guest')
  await page.getByLabel('Mobile number').fill('123')
  await click('Confirm order · ₹410')
  assert.equal(
    (await db.query('SELECT count(*) FROM checkouts')).rows[0].count,
    '0',
  )
  await page.getByLabel('Mobile number').fill('+12025550123')
  await click('Confirm order · ₹410')
  await page.getByText('Your orders').waitFor()
  await page.getByLabel('Order totals').getByText('Remaining ₹410').waitFor()
  await page.getByText(/Pay ₹160 at Mocktail Bar/).waitFor()
  await page.getByText('Dine in', { exact: true }).waitFor()
  await page.getByText('Take away', { exact: true }).waitFor()
  assert.equal(await page.locator('article').count(), 2)
  await page.getByRole('button', { name: 'Order summary' }).first().click()
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    click('PDF ↓'),
  ])
  const bytes = await (
    await import('node:fs/promises')
  ).readFile(await pdf.path())
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.ok(bytes.toString('latin1').endsWith('%%EOF'))
  await click('Close')
  await page.reload()
  await page.getByRole('button', { name: 'Orders' }).click()
  await page.getByText('Awaiting payment').first().waitFor()
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  )
  await t.test(
    'owner edits a menu and moves a paid ticket through pickup',
    async () => {
      await db.query(`SELECT ordering.record_result(p.id,a.provider,a.merchant_ref,p.amount_minor,
      o.currency,'mock-'||p.id,'paid') FROM payments p JOIN payment_accounts a ON a.id=p.account_id
      JOIN stall_orders o ON o.id=p.order_id WHERE a.merchant_ref='Chula Dosa'`)
      const owner = await browser.newPage({
        viewport: { width: 1280, height: 850 },
      })
      owner.setDefaultTimeout(8000)
      owner.on('pageerror', (e) => errors.push(e.message))
      const press = (name) =>
        owner.getByRole('button', { name, exact: true }).click()
      await owner.goto(url + 'owner')
      await signIn(owner, 'Chula Dosa')
      const phone = owner.getByRole('link', { name: '+12025550123' })
      await phone.waitFor()
      await owner.getByText('1 order in kitchen').waitFor()
      await press('Dismiss kitchen notification')
      await press('Start preparing')
      await phone.waitFor()
      assert.equal(await owner.locator('.kitchen-notice').count(), 0)
      await owner.getByText('Dine in', { exact: true }).waitFor()
      await owner.getByText('Mark ready').waitFor()
      const reference = await owner.locator('summary').innerText()
      assert.ok(
        (await page.locator('summary').allInnerTexts()).includes(reference),
      )
      if (process.env.UI_PREVIEW)
        await owner.screenshot({ path: '../.local/owner.png' })
      await press('Mark ready')
      await page.getByRole('button', { name: /Alerts/ }).click()
      await page.getByText(/is ready for pickup/).waitFor()
      await click('Mark as read')
      await owner.getByText('No paid orders waiting.').waitFor()
      assert.equal(await owner.locator('nav b').count(), 0)
      assert.equal(await owner.getByText('Mark collected').count(), 0)
      const pickup = owner.getByRole('region', { name: 'Ready for pickup' })
      await pickup.getByText('Jini Roll Dosa', { exact: false }).waitFor()
      await press('Refresh')
      await pickup.getByRole('link', { name: '+12025550123' }).waitFor()
      await owner.reload()
      await signIn(owner, 'Chula Dosa')
      await pickup.getByRole('link', { name: '+12025550123' }).waitFor()

      assert.equal(await phone.getAttribute('href'), 'tel:+12025550123')
      await press('History')
      await owner.getByLabel('Order stage').selectOption('ready')
      await owner.locator('article.ticket-ready').waitFor()
      await phone.waitFor()
      assert.equal(await phone.getAttribute('href'), 'tel:+12025550123')
      await owner.setViewportSize({ width: 390, height: 844 })
      await press('Menu')
      await owner.getByLabel('New category').fill('Sides')
      await press('Add category')
      await owner.getByText('Sides', { exact: true }).waitFor()
      await press('Add item')
      await owner.getByLabel('Item name').fill('Chutney')
      await owner.getByLabel('Price (INR)').fill('25.50')
      await owner.getByLabel('Category', { exact: true }).selectOption('Sides')
      await press('Save item')
      await owner.getByText('₹25.50').waitFor()
      await click('Stalls')
      await directory.getByText('₹25.50').waitFor()
      await choose('Chula Dosa', 'Dine in')
      await page.getByText('Chutney', { exact: true }).waitFor()
      await press('Hide Chutney')
      await owner.getByText('Sold out').waitFor()
      assert.equal(
        await owner.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      )
      await press('Sign out')
      await signIn(owner, 'Mocktail Bar')
      await press('Menu')
      await owner.getByText('Blue Lagoon', { exact: true }).waitFor()
      assert.equal(await owner.getByText('Chutney').count(), 0)
    },
  )
  await t.test(
    'five per row, pending below, direct UPI confirmation and sales',
    async () => {
      const {
        rows: [{ token }],
      } = await db.query(
        "SELECT ordering.begin_visit($1,'Queue guest','+12025550100') AS token",
        [qr],
      )
      const {
        rows: [drink],
      } = await db.query(
        "SELECT * FROM ordering.menu($1) WHERE item_name='Mint Lemonade'",
        [token],
      )
      for (let i = 0; i < 7; i++) {
        await db.query('SELECT ordering.set_line($1,$2,1,$3,$4)', [
          token,
          drink.item_id,
          drink.price_minor,
          drink.currency,
        ])
        const method = i < 6 ? 'online' : 'cash'
        await db.query(
          "SELECT ordering.checkout_methods($1,gen_random_uuid(),'Queue guest','+12025550100',$2)",
          [token, { [drink.stall_id]: method }],
        )
      }
      await db.query(`SELECT ordering.record_result(p.id,a.provider,a.merchant_ref,p.amount_minor,
      o.currency,'queue-'||p.id,'paid') FROM payments p JOIN payment_accounts a ON a.id=p.account_id
      JOIN stall_orders o ON o.id=p.order_id WHERE p.status='pending' AND NOT o.pay_at_stall`)
      const owner = await browser.newPage({
        viewport: { width: 1366, height: 920 },
      })
      owner.setDefaultTimeout(8000)
      owner.on('pageerror', (e) => errors.push(e.message))
      const press = (name) =>
        owner.getByRole('button', { name, exact: true }).click()
      await owner.goto(url + 'owner')
      await signIn(owner, 'Mocktail Bar')
      const paid = owner
        .getByRole('region', { name: 'Paid orders' })
        .locator('article')
      const pending = owner
        .getByRole('region', { name: 'Pending payments' })
        .locator('article')
      await pending.nth(1).waitFor()
      await owner.getByText('8 orders in kitchen').waitFor()
      await owner.getByText('6 active · 2 awaiting payment').waitFor()
      assert.equal(await owner.locator('nav b').innerText(), '8')
      await pending
        .first()
        .getByRole('link', { name: '+12025550123' })
        .waitFor()
      const tops = await paid.evaluateAll((cards) =>
        cards.map((c) => c.getBoundingClientRect().top),
      )
      assert.equal(tops.length, 6)
      assert.equal(new Set(tops.slice(0, 5)).size, 1)
      assert.ok(
        tops[5] > tops[4] && (await pending.first().boundingBox()).y > tops[5],
      )
      if (process.env.UI_PREVIEW)
        await owner.screenshot({ path: '../.local/queue.png', fullPage: true })
      const confirm = async (item, method) => {
        const ticket = owner
          .locator('.ticket-pending')
          .filter({ hasText: item })
        await ticket.getByLabel('Payment received via').selectOption(method)
        owner.once('dialog', (dialog) => dialog.accept())
        await ticket.getByRole('button', { name: 'Confirm payment' }).click()
        await ticket.waitFor({ state: 'detached' })
      }
      await confirm('Blue Lagoon', 'upi')
      await confirm('Mint Lemonade', 'cash')
      assert.equal(await paid.count(), 8)
      await press('Sales')
      await owner.getByText('8 active · 0 awaiting payment').waitFor()
      await press('Dismiss kitchen notification')
      await owner.getByText('₹930', { exact: true }).first().waitFor()
      await owner.getByText('₹820', { exact: true }).first().waitFor()
      await owner
        .getByText(/Direct UPI ₹160/)
        .first()
        .waitFor()
      const download = owner.waitForEvent('download')
      await press('Export month')
      assert.match(
        (await download).suggestedFilename(),
        /^sales-\d{4}-\d{2}\.csv$/,
      )
      if (process.env.UI_PREVIEW)
        await owner.screenshot({ path: '../.local/sales.png', fullPage: true })
      await owner.setViewportSize({ width: 390, height: 844 })
      assert.ok(
        await owner.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      await owner.getByLabel('Sales date').fill('2000-01-01')
      await owner.getByText('No confirmed payments this month.').waitFor()
      await db.query('SELECT ordering.set_line($1,$2,1,$3,$4)', [
        token,
        drink.item_id,
        drink.price_minor,
        drink.currency,
      ])
      await db.query(
        "SELECT ordering.checkout_methods($1,gen_random_uuid(),'Test','+12025550100',$2)",
        [token, { [drink.stall_id]: 'cash' }],
      )
      await owner.getByText('9 orders in kitchen').waitFor({ timeout: 15000 })
      assert.equal(await owner.locator('nav b').innerText(), '9')
      await owner.close()
    },
  )
  await t.test(
    'admin creates a slot, owner claims it, removal blocks access',
    async () => {
      const admin = await browser.newPage({
        viewport: { width: 390, height: 844 },
      })
      const owner = await browser.newPage()
      for (const screen of [admin, owner]) {
        screen.setDefaultTimeout(8000)
        screen.on('pageerror', (e) => errors.push(e.message))
      }
      const press = (screen, name) =>
        screen.getByRole('button', { name, exact: true }).click()
      await admin.goto(url + 'admin')
      await admin.getByLabel('Admin key').fill(adminKey)
      await press(admin, 'Manage court')
      await press(admin, 'Rename court')
      await admin.getByLabel('Court name').fill('Town Square')
      await press(admin, 'Save name')
      await admin.getByRole('heading', { name: 'Town Square' }).waitFor()
      await admin.getByLabel('New stall slot').fill('Tea House')
      await press(admin, 'Add stall')
      await press(admin, 'Create invitation')
      const code = await admin.getByLabel('Invitation code').inputValue()
      await press(admin, 'Done')
      await owner.goto(url + 'owner')
      await press(owner, 'Use invitation code')
      await owner.getByLabel('Invitation code').fill(code)
      await press(owner, 'Claim stall')
      const key = await owner.getByLabel('Private owner key').inputValue()
      await press(owner, 'Done')
      await owner.getByRole('heading', { name: 'Tea House' }).waitFor()
      await press(owner, 'Menu')
      await press(owner, 'Add item')
      await owner.getByLabel('Item name').fill('Masala Tea')
      await owner.getByLabel('Price (INR)').fill('35')
      await press(owner, 'Save item')
      await owner.getByText('Masala Tea').waitFor()
      await press(admin, 'Refresh stalls')
      const tea = admin.locator('article').filter({ hasText: 'Tea House' })
      await press(tea, 'Open stall')
      await tea.getByText(/Owner assigned · Open/).waitFor()
      if (process.env.UI_PREVIEW)
        await admin.screenshot({ path: '../.local/admin.png', fullPage: true })
      assert.equal(
        await admin.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      )
      await page.reload()
      await page.getByText('Town Square', { exact: true }).waitFor()
      await choose('Tea House', 'Take away')
      await page.getByText('Masala Tea', { exact: true }).waitFor()
      admin.once('dialog', (dialog) => dialog.accept())
      await press(tea, 'Change owner key')
      const changeCode = await admin.getByLabel('Key change code').inputValue()
      await press(admin, 'Done')
      await press(owner, 'Sign out')
      await press(owner, 'Change lost key')
      await owner.getByLabel('Key change code').fill(changeCode)
      await press(owner, 'Get new key')
      const replacement = await owner
        .getByLabel('Private owner key')
        .inputValue()
      assert.ok(replacement !== key)
      await press(owner, 'Done')
      await press(owner, 'Menu')
      await owner.getByText('Masala Tea').waitFor()
      await tea.getByText(/Owner assigned · Open/).waitFor()
      admin.once('dialog', (dialog) => dialog.accept())
      await press(tea, 'Remove')
      await tea.waitFor({ state: 'detached' })
      await press(owner, 'Sign out')
      await owner.getByLabel('Owner key or signed token').fill(replacement)
      await press(owner, 'Open workspace')
      await owner
        .getByRole('alert')
        .getByText(/inactive or invalid/)
        .waitFor()
      await press(admin, 'Removed')
      await tea.getByRole('button', { name: 'Restore stall' }).waitFor()
    },
  )
  await t.test(
    'vegetarian filters, custom price, group invite, lock and polling fallback',
    async () => {
      await db.query('UPDATE menu_items SET preparations=$1', [{ Regular: 0 }])
      await db.query(
        "UPDATE menu_items SET preparations=$1,extras=$2 WHERE name='Masala Dosa'",
        [
          { Regular: 0, Jain: 2000, Swaminarayan: 1000 },
          JSON.stringify([
            {
              name: 'Toppings',
              min: 1,
              max: 1,
              options: [{ name: 'Cheese', price: 3000, available: true }],
            },
          ]),
        ],
      )
      await db.query("UPDATE courts SET diet='veg'")
      const host = await browser.newPage({
        viewport: { width: 375, height: 812 },
      })
      const guest = await browser.newPage()
      for (const p of [host, guest]) {
        p.setDefaultTimeout(10000)
        p.on('dialog', (d) => d.accept())
        p.on('pageerror', (e) => errors.push(e.message))
      }
      await host.addInitScript(() => {
        window.EventSource = undefined
      })
      let polls = 0
      host.on('request', (r) => {
        if (r.url().endsWith('/api/orders')) polls++
      })
      const press = (screen, name) =>
        screen.getByRole('button', { name, exact: true }).click()
      await host.goto(url + '?qr=' + qr)
      await press(
        host.getByRole('group', { name: 'Order from Chula Dosa' }),
        'Take away',
      )
      assert.equal(
        await host.getByRole('button', { name: 'Non-Veg' }).count(),
        0,
      )
      for (const filter of ['Regular', 'Swaminarayan', 'Jain']) {
        await press(host, filter)
        await host
          .getByRole('heading', { name: 'Masala Dosa', exact: true })
          .waitFor()
      }
      await press(host, 'Customise')
      const dialog = host.getByRole('dialog')
      await dialog.getByRole('checkbox', { name: /Cheese/ }).check()
      await dialog.getByLabel('Quantity').fill('2')
      await press(dialog, 'Save · ₹380')
      await host.getByText(/View cart/).click()
      await press(host, 'Create group cart')
      const link = await host.getByLabel('Private invite').inputValue()
      await guest.goto(link)
      await press(guest, 'Join group')
      await guest.getByText('Guest 1 (you)').waitFor()
      assert.equal(
        await guest.getByRole('button', { name: 'Lock and review' }).count(),
        0,
      )
      await press(host, 'Refresh group')
      await host.getByText('Guest 1', { exact: true }).waitFor()
      await press(host, 'Lock and review')
      await host.getByText(/Group cart · Locked/).waitFor()
      const before = polls
      await host.waitForTimeout(11000)
      assert.ok(polls > before)
      await host.close()
      await guest.close()
    },
  )
  assert.deepEqual(errors, [])
})
