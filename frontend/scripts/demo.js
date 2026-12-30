import { sandbox } from './sandbox.js'
const cleanup = []
async function close() {
  while (cleanup.length) await cleanup.pop()()
}
try {
  const { url } = await sandbox((fn) => cleanup.push(fn))
  console.log('Disposable demo (use fictional details only): ' + url)
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, async () => {
      await close()
      process.exit()
    })
} catch (e) {
  await close()
  throw e
}
