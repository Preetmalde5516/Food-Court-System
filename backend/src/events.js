import { RequestError } from './http.js'
// One pooled batch for connected visits, independent of open browser tabs.
// Never transmit the revision, identities, payment details or order payloads.
export function updates(pool) {
  const clients = new Map()
  let timer
  async function tick() {
    try {
      const keys = [...clients.keys()]
      for (let i = 0; i < keys.length; i += 100) {
        const { rows } = await pool.query(
          'SELECT id, ordering.revision(id) AS revision FROM unnest($1::uuid[]) id',
          [keys.slice(i, i + 100)],
        )
        for (const { id, revision } of rows) {
          const group = clients.get(id)
          if (!group) continue
          for (const res of group.connections) {
            if (revision == null) res.end('event: expired\ndata: {}\n\n')
            else if (
              !res.write(
                group.last === revision ? ': heartbeat\n\n' : 'data: {}\n\n',
              )
            )
              res.end()
          }
          group.last = revision
        }
      }
    } catch {
      for (const group of clients.values())
        for (const res of group.connections) res.end()
    } finally {
      timer = clients.size ? setTimeout(tick, 3000) : null
    }
  }
  return async function stream(token, res) {
    const {
      rows: [row],
    } = await pool.query('SELECT ordering.revision($1) AS revision', [token])
    if (!row?.revision) throw new RequestError(401, 'Visit expired')
    if (res.destroyed) return
    const group = clients.get(token) ?? {
      connections: new Set(),
      last: row.revision,
    }
    clients.set(token, group)
    group.connections.add(res)
    res.once('close', () => {
      group.connections.delete(res)
      if (!group.connections.size) clients.delete(token)
    })
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no',
      'Cache-Control': 'no-store, no-transform',
    })
    res.write('retry: 3000\ndata: {}\n\n')
    if (!timer) timer = setTimeout(tick, 3000)
  }
}
