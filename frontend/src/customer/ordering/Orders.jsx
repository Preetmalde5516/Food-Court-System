import React from 'react'
import { api, money } from '../api'
export default function Orders({ orders, run, refresh, busy, open }) {
  return (
    <>
      <h1>Your orders</h1>
      {!orders.length && (
        <>
          <p>No orders yet.</p>
          <button className="outline" onClick={() => open('Menu')}>
            Browse menu
          </button>
        </>
      )}
      {orders.map((o) => (
        <article key={o.order_id}>
          <div className="row">
            <h3>{o.stall_name}</h3>
            <span className="badge">
              {o.stage === 'pending' ? 'Awaiting payment' : o.stage}
            </span>
          </div>
          {o.items.map((i, j) => (
            <div className="row line" key={j}>
              {i.quantity} × {i.name}
              <span>
                {money(
                  BigInt(i.unit_price_minor) * BigInt(i.quantity),
                  o.currency,
                )}
              </span>
            </div>
          ))}
          <div className="row line">
            <strong>{money(o.total_minor, o.currency)}</strong>
            <span>Payment: {o.payment_status}</span>
          </div>
          <small>Pickup reference: {o.order_id}</small>
          {o.payment_status === 'failed' && (
            <button
              className="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('payments/' + o.attempt_id + '/retry', 'POST')
                  await refresh()
                })
              }
            >
              Retry payment
            </button>
          )}
          {o.payment_status === 'pending' && (
            <p>
              Online payment isn’t connected yet. Preparation starts after
              payment is confirmed.
            </p>
          )}
        </article>
      ))}
    </>
  )
}
