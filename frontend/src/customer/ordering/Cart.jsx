import Wait from '../Wait'
import Customize from './Customize'
import React, { useState } from 'react'
import { UserRound, Smartphone } from 'lucide-react'
import { money } from '../../shared/money'
import { Quantity } from './Menu'
import { choices } from '../../shared/Service'
export default function Cart({
  cart,
  change,
  busy,
  checkout,
  clear,
  open,
  stalls,
  choose,
}) {
  const service = (s) => stalls.find((i) => i.stall_id === s.stall_id)?.service
  const ready = cart.can_checkout && cart.stalls.every(service)
  const [confirming, setConfirming] = useState(false)
  const [methods, setMethods] = useState({})
  const methodFor = (s) => methods[s.stall_id] ?? 'online'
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
          <button className="primary" onClick={() => open('Stalls')}>
            Browse stalls
          </button>
        </>
      ) : (
        <>
          {cart.stalls.map((s) => (
            <article key={s.stall_id}>
              <div className="row">
                <h3>{s.stall_name}</h3><Wait stall={stalls.find(x=>x.stall_id===s.stall_id)}/>
                <strong>{price(s.subtotal_minor)}</strong>
              </div>
              <select
                className="cart-service"
                aria-label={'Service for ' + s.stall_name}
                value={service(s) || ''}
                disabled={busy}
                onChange={(e) => choose(s, e.target.value, false)}
              >
                <option value="" disabled>
                  Choose service
                </option>
                {Object.entries(choices).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <label>
                Payment for {s.stall_name}
                <select
                  value={methodFor(s)}
                  disabled={busy}
                  onChange={(event) =>
                    setMethods({ ...methods, [s.stall_id]: event.target.value })
                  }
                >
                  <option value="online">Online payment</option>
                  <option value="cash">Cash at the stall</option>
                </select>
              </label>
              {methodFor(s) === 'cash' && (
                <p className="counter-note">
                  Pay at {s.stall_name} to confirm your order. You can also pay
                  there by UPI.
                </p>
              )}
              {s.items.map((i) => (
                <div key={i.line_id} className="row line">
                  <div>
                    {i.item_name} {i.preparation}<p>{i.selections.map(x=>x.name).join(', ')} {i.note}</p><Customize edit item={i} {...{change,busy}}/>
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
          {confirming && ready ? (
            <form
              className="pickup-form"
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const name = data.get('name').trim()
                let phone = data.get('phone').replace(/[ ()-]/g, '')
                if (cart.currency === 'INR' && /^\d{10}$/.test(phone))
                  phone = '+91' + phone
                const fields = e.currentTarget.elements
                fields
                  .namedItem('name')
                  .setCustomValidity(name ? '' : 'Enter your name.')
                fields
                  .namedItem('phone')
                  .setCustomValidity(
                    /^\+[1-9]\d{6,14}$/.test(phone)
                      ? ''
                      : 'Enter a mobile number with its country code.',
                  )
                if (e.currentTarget.reportValidity())
                  checkout({
                    name,
                    phone,
                    payment_methods: Object.fromEntries(
                      cart.stalls.map((s) => [s.stall_id, methodFor(s)]),
                    ),
                  })
              }}
              onInput={(e) => e.target.setCustomValidity('')}
            >
              <h2>Pickup details</h2>
              <p>
                We’ll use these details to let you know when each stall is
                ready.
              </p>
              <label>
                Your name
                <div className="input">
                  <UserRound />
                  <input
                    name="name"
                    autoFocus
                    required
                    maxLength={120}
                    autoComplete="name"
                    placeholder="Enter your name"
                  />
                </div>
              </label>
              <label>
                Mobile number
                <div className="input">
                  <Smartphone />
                  <input
                    name="phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    maxLength={24}
                    placeholder={
                      cart.currency === 'INR'
                        ? '+91 98765 43210'
                        : 'Include country code'
                    }
                  />
                </div>
              </label>
              {cart.stalls.some((s) => methodFor(s) === 'cash') && (
                <p className="counter-note">
                  Pay at the selected stalls to confirm your order. Preparation
                  starts after payment.
                </p>
              )}
              <button className="primary full" disabled={busy}>
                Confirm order · {price(cart.total_minor)}
              </button>
              <button
                className="full"
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Back to cart
              </button>
            </form>
          ) : (
            <button
              className="primary full"
              disabled={busy || !ready}
              onClick={() => setConfirming(true)}
            >
              Place order
            </button>
          )}
        </>
      )}
    </>
  )
}
