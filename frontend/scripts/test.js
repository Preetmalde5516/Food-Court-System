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
  const { url, db } = await sandbox((fn) => cleanup.push(fn))
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  cleanup.push(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).click()
  await page.goto(url)
  if (process.env.UI_PREVIEW) {
    await page.getByLabel('Your name').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '../.local/customer.png' })
  }
  await page.getByLabel('Your name').fill('Test guest')
  await page.getByLabel('Mobile number').fill('+12025550123')
  await click('Browse menu')
  await click('Add Jini Roll Dosa')
  await click('Add Blue Lagoon')
  await page.getByText('View cart', { exact: false }).click()
  await page.getByText('₹410', { exact: true }).waitFor()
  await click('Place order')
  await page.getByText('Your orders').waitFor()
  assert.equal(await page.locator('article').count(), 2)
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
      await press('Chula Dosa')
      await press('Start preparing')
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
      await press('Mark collected')
      await press('History')
      await owner.getByText('collected', { exact: true }).last().waitFor()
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
      await click('Menu')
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
      await press('Mocktail Bar')
      await press('Menu')
      await owner.getByText('Blue Lagoon', { exact: true }).waitFor()
      assert.equal(await owner.getByText('Chutney').count(), 0)
    },
  )
  assert.deepEqual(errors, [])
})
