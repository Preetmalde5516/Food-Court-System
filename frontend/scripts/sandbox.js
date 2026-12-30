import { createServer } from 'vite'
import { createFixture } from '../../backend/tests/fixture.js'

export async function sandbox(after) {
  const fixture = await createFixture(after)
  const { qr, db, base } = fixture
  await db.query("UPDATE courts SET name='Market Square'")
  await db.query("UPDATE qr_codes SET location_label='Table 04'")
  await db.query(
    "UPDATE menu_items SET category=CASE WHEN name='Blue Lagoon' THEN 'Coolers' ELSE 'Dosas' END",
  )
  for (const [stall, name, category, price] of [
    ['Chula Dosa', 'Masala Dosa', 'Dosas', 14000],
    ['Chula Dosa', 'Paneer Uttapam', 'Uttapam', 17000],
    ['Mocktail Bar', 'Mint Lemonade', 'Coolers', 11000],
    ['Mocktail Bar', 'Mango Shake', 'Shakes', 15000],
  ]) {
    await db.query(
      'INSERT INTO menu_items(stall_id,name,category,price_minor) SELECT id,$2,$3,$4 FROM stalls WHERE name=$1',
      [stall, name, category, price],
    )
  }
  const vite = await createServer({
    define: { __DEMO_QR__: JSON.stringify(qr) },
    server: {
      host: '127.0.0.1',
      proxy: { '/api': { target: new URL(base).origin, changeOrigin: false } },
    },
  })
  after(() => vite.close())
  await vite.listen()
  return { ...fixture, url: vite.resolvedUrls.local[0] }
}
