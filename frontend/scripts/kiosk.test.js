import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { readFile } from 'node:fs/promises'

test('builder round trip, split tray, pickup and mobile fallback', async (t) => {
  const server = await createServer({ server: { port: 0 } })
  await server.listen()
  t.after(() => server.close())
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(server.resolvedUrls.local[0] + 'kiosk')
  const button = (name) => page.getByRole('button', { name })
  const key = (k) => page.keyboard.press(k)
  await page.locator('.pin').first().waitFor()
  await key('e')
  await button('Add stall').click()
  await page.getByLabel('Stall name').fill('Test Kitchen')
  await button('Move earlier').click()
  const download = page.waitForEvent('download')
  await button('Save JSON').click()
  const path = await (await download).path()
  const saved = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(saved.stalls[5].name, 'Test Kitchen')
  const file = page.locator('input[type=file]')
  await file.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await page.getByText(/Invalid layout/).waitFor()
  await file.setInputFiles(path)
  await page.getByText('Layout loaded').waitFor()
  await button('Publish Kiosk View').click()
  await button('Exit preview').waitFor()
  await page.reload()
  await page.locator('.pin').first().waitFor()
  for (const i of [0, 1]) {
    await page.locator('.pin').nth(i).click()
    await page.getByRole('checkbox').check()
    await button(/Add to tray/).click()
    await button('Explore stalls').waitFor()
    if (!i) await key('Escape')
  }
  assert.equal(await button(/Order separately/).count(), 2)
  await button(/Order separately/)
    .first()
    .click()
  await page.getByText('Queued', { exact: true }).waitFor()
  await key('Escape')
  await button('My tray').click()
  await button(/Place order/).click()
  await page.getByText('Collected').first().waitFor({ timeout: 25000 })
  await page.getByText('Ready at Counter A1', { exact: true }).waitFor()
  await key('Escape')
  await key('4')
  await page.locator('.radar').waitFor()
  await key('1')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.pins > div:only-child').waitFor()
  await page.locator('.pin').getByText('Smash Club').waitFor()
  assert.equal(await page.locator('.pin').count(), 1)
  await page.getByTitle('Next zone').click()
  await page.locator('.pin').getByText('Forno Pizza').waitFor()
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  )
  assert.deepEqual(errors, [])
})
