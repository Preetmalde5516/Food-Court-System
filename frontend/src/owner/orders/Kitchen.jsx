import CounterPayment from './CounterPayment'
import './queue.css'
import React, { useState, useEffect, useRef } from 'react'
import { RefreshCw, Bell, ChefHat, Check } from 'lucide-react'
import { Stage, ReceiptLines, PickupReference } from '../../shared/Receipt'
import { ServiceLabel } from '../../shared/Service'
import { money } from '../../shared/money'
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
        : '&stage=queue'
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
  const active = orders?.filter((o) => o.stage !== 'pending') || []
  const pending = orders?.filter((o) => o.stage === 'pending') || []
  function ticket(o) {
    const [action, next, Icon] = steps[o.stage] || []
    return (
      <article className={'ticket-' + o.stage} key={o.order_id}>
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
        <ServiceLabel service={o.service} />
        <ReceiptLines order={o} showPrices={history} />
        <div className="row line ticket-total">
          <small>
            {o.payment_method === 'upi'
              ? 'Direct UPI'
              : o.payment_method === 'cash'
                ? 'Cash'
                : 'Online'}{' '}
            · {money(o.total_minor, o.currency)}
          </small>
          <Stage stage={o.stage} />
        </div>
        <PickupReference id={o.order_id} />
        {o.payment_status === 'failed' && (
          <small>Payment failed — waiting for retry</small>
        )}
        {!history &&
          o.stage === 'pending' &&
          o.payment_method === 'cash' &&
          o.payment_status === 'pending' && (
            <CounterPayment
              order={o}
              busy={busy}
              onConfirm={(method) =>
                run(async () => {
                  await request('orders/' + o.order_id + '/payment', 'POST', {
                    method,
                  })
                  await refresh()
                })
              }
            />
          )}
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
      <div className="row queue-heading">
        <div>
          <h2>{history ? 'Order history' : 'Order queue'}</h2>
          {!history && orders && (
            <small>{active.length} active · Oldest first</small>
          )}
        </div>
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
        <>
          <section aria-label="Paid orders" className="queue-grid">
            {active.map(ticket)}
          </section>
          {!active.length && (
            <p className="queue-empty">No paid orders waiting.</p>
          )}
          {pending.length > 0 && (
            <section className="queue-pending" aria-label="Pending payments">
              <h2>Pending payment · {pending.length}</h2>
              <div className="queue-grid">{pending.map(ticket)}</div>
            </section>
          )}
        </>
      )}
    </>
  )
}
