import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { sandbox } from './sandbox.js'
test('customer orders across stalls', async (t) => {
  const cleanup = []
  t.after(async () => {
    while (cleanup.length) await cleanup.pop()()
  })
  const { url } = await sandbox((fn) => cleanup.push(fn))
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
  assert.deepEqual(errors, [])
})
