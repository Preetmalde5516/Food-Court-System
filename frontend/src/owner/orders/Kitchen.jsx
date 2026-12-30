import React, { useState, useEffect, useRef } from 'react'
import { RefreshCw, Bell, ChefHat, Check } from 'lucide-react'
import { money } from '../../customer/api'
const steps = {
  paid: ['Start preparing', 'preparing', ChefHat],
  preparing: ['Mark ready', 'ready', Bell],
  ready: ['Mark collected', 'collected', Check],
}
export default function Kitchen({
  request,
  run,
  busy,
  stall,
  history,
  onExpiry,
}) {
  const [orders, setOrders] = useState(null),
    [filter, setFilter] = useState('all'),
    [offset, setOffset] = useState(0),
    [failure, setFailure] = useState(false)
  const sequence = useRef(0)
  async function refresh() {
    const id = ++sequence.current
    try {
      const query = history
        ? '&stage=' + filter + '&limit=21&offset=' + offset
        : ''
      const data = await request('orders?stall_id=' + stall.stall_id + query)
      if (id === sequence.current) {
        setOrders(data.orders)
        setFailure(false)
      }
    } catch (e) {
      if (id === sequence.current) {
        if (e.status === 401) onExpiry()
        else setFailure(true)
      }
    }
  }
  useEffect(() => {
    setOrders(null)
    refresh()
    const timer = history ? null : setInterval(refresh, 8000)
    return () => {
      sequence.current++
      clearInterval(timer)
    }
  }, [offset, filter])
  function ticket(o) {
    const [action, next, Icon] = steps[o.stage] || []
    return (
      <article key={o.order_id}>
        <div className="row">
          <strong>#{o.order_id.slice(0, 8).toUpperCase()}</strong>
          <small>
            {new Date(o.created_at).toLocaleString([], {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </small>
        </div>
        {o.items.map((i, index) => (
          <div key={index} className="line">
            <strong>
              {i.quantity} × {i.name}
            </strong>
          </div>
        ))}
        <div className="row line">
          <small>
            {o.payment_status} · {money(o.total_minor, o.currency)}
          </small>
          <span className="badge">{o.stage}</span>
        </div>
        <details>
          <summary>Pickup reference</summary>
          <small>{o.order_id}</small>
        </details>
        {!history && next && (
          <button
            className={'full ' + (next === 'ready' ? 'gold' : 'primary')}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await request('orders/' + o.order_id + '/' + next, 'POST')
                await refresh()
              })
            }
          >
            <Icon />
            {action}
          </button>
        )}
      </article>
    )
  }
  return (
    <>
      <div className="row">
        <h2>{history ? 'Order history' : 'Kitchen board'}</h2>
        {history ? (
          <select
            value={filter}
            aria-label="Order stage"
            onChange={(e) => {
              setFilter(e.target.value)
              setOffset(0)
            }}
          >
            {[
              'all',
              'pending',
              'paid',
              'preparing',
              'ready',
              'collected',
              'cancelled',
            ].map((s) => (
              <option key={s} value={s}>
                {s === 'all' ? 'All stages' : s}
              </option>
            ))}
          </select>
        ) : (
          <button onClick={refresh} disabled={busy}>
            <RefreshCw />
            Refresh
          </button>
        )}
      </div>
      {failure && (
        <div role="alert" className="alert">
          Could not refresh orders.<button onClick={refresh}>Retry</button>
        </div>
      )}
      {!orders ? (
        !failure && <p>Loading orders…</p>
      ) : history ? (
        <>
          {!orders.length && <p>No matching orders.</p>}
          <div className="grid">{orders.slice(0, 20).map(ticket)}</div>
          <div className="row line">
            <button disabled={!offset} onClick={() => setOffset(offset - 20)}>
              Previous
            </button>
            Page {offset / 20 + 1}
            <button
              disabled={orders.length <= 20}
              onClick={() => setOffset(offset + 20)}
            >
              Next
            </button>
          </div>
        </>
      ) : (
        <div className="board">
          {Object.keys(steps).map((stage, index) => {
            const queue = orders.filter((o) => o.stage === stage).reverse()
            return (
              <section key={stage}>
                <div className="row">
                  <h3>{['New orders', 'Preparing', 'Ready'][index]}</h3>
                  <span className="badge">{queue.length}</span>
                </div>
                {queue.map(ticket)}
                {!queue.length && (
                  <p>
                    {
                      [
                        'Waiting for paid orders',
                        'Nothing cooking yet',
                        'No pickups waiting',
                      ][index]
                    }
                  </p>
                )}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
