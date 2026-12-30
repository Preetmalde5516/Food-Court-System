import React from 'react'
import { money } from '../../shared/money'
import { Quantity } from './Menu'
export default function Cart({ cart, change, busy, checkout, clear, open }) {
  const price = (n) => money(n, cart.currency)
  return (
    <>
      <div className="row">
        <h1>Your cart</h1>
        {!!cart.stalls.length && (
          <button disabled={busy} onClick={clear}>
            Clear cart
          </button>
        )}
      </div>
      {!cart.stalls.length ? (
        <>
          <p>Your cart is empty.</p>
          <button className="primary" onClick={() => open('Menu')}>
            Browse menu
          </button>
        </>
      ) : (
        <>
          {cart.stalls.map((s) => (
            <article key={s.stall_id}>
              <div className="row">
                <h3>{s.stall_name}</h3>
                <strong>{price(s.subtotal_minor)}</strong>
              </div>
              {s.items.map((i) => (
                <div key={i.item_id} className="row line">
                  <div>
                    {i.item_name}
                    <small>
                      {money(i.quoted_minor, i.currency)} each · {i.quantity} in
                      cart
                    </small>
                  </div>
                  {i.needs_review ? (
                    <div>
                      {i.available && (
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => change(i, i.quantity)}
                        >
                          Accept {price(i.current_minor)}
                        </button>
                      )}
                      <button disabled={busy} onClick={() => change(i, 0)}>
                        {!i.available && 'Sold out · '}Remove
                      </button>
                    </div>
                  ) : (
                    <Quantity
                      {...{ change, busy }}
                      item={i}
                      quantity={i.quantity}
                    />
                  )}
                </div>
              ))}
            </article>
          ))}
          <div className="row">
            <h2>Total</h2>
            <h2>{price(cart.total_minor)}</h2>
          </div>
          <p>
            {cart.needs_review
              ? 'Review the changed items before checkout.'
              : 'Each stall is paid separately. Placing an order does not charge you.'}
          </p>
          <button
            className="primary full"
            disabled={busy || !cart.can_checkout}
            onClick={checkout}
          >
            Place order
          </button>
        </>
      )}
    </>
  )
}
