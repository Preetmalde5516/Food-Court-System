import Wait from '../Wait'
import React from 'react'
import { Stage, ReceiptLines, PickupReference } from '../../shared/Receipt'
import { money } from '../../shared/money'
import { api } from '../../shared/api'
import { ServiceLabel } from '../../shared/Service'
export default function Orders({ orders, run, refresh, busy, open }) {
  return (
    <>
      <h1>Your orders</h1>
      {!orders.length && (
        <>
          <p>No orders yet.</p>
          <button className="outline" onClick={() => open('Stalls')}>
            Browse stalls
          </button>
        </>
      )}
      {orders.map((o) => (
        <article key={o.order_id}>
          <div className="row">
            <h3>{o.stall_name}</h3>
            <Stage stage={o.stage} />
          </div>
          <ServiceLabel service={o.service} /><Wait stall={o} tracking/>
          <ReceiptLines order={o} />
          <div className="row line">
            <strong>{money(o.total_minor, o.currency)}</strong>
            <span>
              {o.payment_method === 'upi'
                ? 'Direct UPI'
                : o.payment_method === 'cash'
                  ? 'Cash'
                  : 'Online'}{' '}
              · {o.payment_status}
            </span>
          </div>
          {o.token&&<h2>{o.token}</h2>}<PickupReference id={o.order_id} />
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
          {o.payment_status === 'pending' && o.payment_method === 'cash' && (
            <p className="counter-note">
              Pay {money(o.total_minor, o.currency)} at {o.stall_name} to
              confirm your order. Show your pickup reference and pay by cash or
              direct UPI.
            </p>
          )}
          {o.payment_status === 'pending' && o.payment_method !== 'cash' && (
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
