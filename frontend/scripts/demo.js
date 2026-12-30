import { sandbox } from './sandbox.js'
const cleanup = []
async function close() {
  while (cleanup.length) await cleanup.pop()()
}
try {
  const { url, db } = await sandbox((fn) => cleanup.push(fn))
  console.log('Disposable demo (use fictional details only): ' + url)
  console.log('Demo kitchen: ' + url + 'owner (simulated payments only)')
  console.log('Demo court admin: ' + url + 'admin')
  const timer = setInterval(async () => {
    try {
      await db.query(`SELECT ordering.record_result(p.id,a.provider,a.merchant_ref,
        p.amount_minor,o.currency,'demo-'||p.id,'paid')
        FROM payments p JOIN payment_accounts a ON a.id=p.account_id
        JOIN stall_orders o ON o.id=p.order_id WHERE p.status='pending' AND NOT o.pay_at_stall AND a.provider='test'`)
    } catch (error) {
      console.error('Demo payment error:', error.code)
    }
  }, 3000)
  cleanup.push(() => clearInterval(timer))
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, async () => {
      await close()
      process.exit()
    })
} catch (e) {
  await close()
  throw e
}
