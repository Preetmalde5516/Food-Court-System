import { t, language, selectLanguage } from '../messages'
import Group from './Group'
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
  group,
  qr,
  refresh,
  run,
}) {
  const service = (s) => stalls.find((i) => i.stall_id === s.stall_id)?.service
  const ready =
    (!group?.members || (group.host && group.locked)) &&
    cart.can_checkout &&
    cart.stalls.every(
      (s) =>
        service(s) &&
        ['Open', 'Busy'].includes(
          stalls.find((x) => x.stall_id === s.stall_id)?.hours?.status,
        ),
    )
  const [confirming, setConfirming] = useState(false)
  const [methods, setMethods] = useState({})
  const methodFor = (s) => methods[s.stall_id] ?? 'online'
  const price = (n) => money(n, cart.currency)
  return (
    <>
      <div className="row">
        <h1> {t('Your cart')} </h1>
        {!!cart.stalls.length && (
          <button disabled={busy || group?.locked} onClick={clear}>
            {' '}
            {t('Clear cart')}{' '}
          </button>
        )}
      </div>
      <Group {...{ group, qr, refresh, run, busy }} />
      {!cart.stalls.length ? (
        <>
          <p> {t('Your cart is empty.')} </p>
          <button className="primary" onClick={() => open('Stalls')}>
            {' '}
            {t('Browse stalls')}{' '}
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
              <Wait
                items={s.items}
                stall={stalls.find((x) => x.stall_id === s.stall_id)}
              />
              <select
                className="cart-service"
                aria-label={'Service for ' + s.stall_name}
                value={service(s) || ''}
                disabled={busy}
                onChange={(e) => choose(s, e.target.value, false)}
              >
                <option value="" disabled>
                  {' '}
                  {t('Choose service')}{' '}
                </option>
                {Object.entries(choices).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
              <label>
                {' '}
                {t('Payment for')} {s.stall_name}
                <select
                  value={methodFor(s)}
                  disabled={busy}
                  onChange={(event) =>
                    setMethods({ ...methods, [s.stall_id]: event.target.value })
                  }
                >
                  <option value="online"> {t('Online payment')} </option>
                  <option value="cash"> {t('Cash at the stall')} </option>
                </select>
              </label>
              {methodFor(s) === 'cash' && (
                <p className="counter-note">
                  {language === 'en'
                    ? 'Pay at ' +
                      s.stall_name +
                      ' to confirm your order. You can also pay there by UPI.'
                    : s.stall_name +
                      ' · ' +
                      t('Pay at the stall to confirm your order.')}
                </p>
              )}
              {s.items.map((i) => (
                <div key={i.line_id} className="row line">
                  <div>
                    {i.item_name} {t(i.preparation)}
                    <p>
                      {i.selections.map((x) => x.name).join(', ')} {i.note}
                    </p>
                    {!group?.locked && (
                      <Customize edit item={i} {...{ change, busy }} />
                    )}
                    <small>
                      {money(i.quoted_minor, i.currency)} {t('each')} ·{' '}
                      {i.quantity} {t('in cart')}
                    </small>
                  </div>
                  {group?.locked ? null : i.needs_review ? (
                    <div>
                      {i.available && (
                        <button
                          className="outline"
                          disabled={busy}
                          onClick={() => change(i, i.quantity)}
                        >
                          {t('Accept')} {price(i.current_minor)}
                        </button>
                      )}
                      <button disabled={busy} onClick={() => change(i, 0)}>
                        {!i.available && t('Sold out') + ' · '}{' '}
                        {t('Remove')}{' '}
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
            <h2> {t('Total')} </h2>
            <h2>{price(cart.total_minor)}</h2>
          </div>
          <p>
            {cart.needs_review
              ? t('Review the changed items before checkout.')
              : t(
                  'Each stall is paid separately. Placing an order does not charge you.',
                )}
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
                  .setCustomValidity(name ? '' : t('Enter your name.'))
                fields
                  .namedItem('phone')
                  .setCustomValidity(
                    /^\+[1-9]\d{6,14}$/.test(phone)
                      ? ''
                      : t('Enter a mobile number with its country code.'),
                  )
                if (e.currentTarget.reportValidity())
                  checkout({
                    group_id: group?.group_id,
                    name,
                    phone,
                    payment_methods: Object.fromEntries(
                      cart.stalls.map((s) => [s.stall_id, methodFor(s)]),
                    ),
                  })
              }}
              onInput={(e) => e.target.setCustomValidity('')}
            >
              <h2> {t('Pickup details')} </h2>
              <p>
                {' '}
                {t(
                  'We’ll use these details to let you know when each stall is ready.',
                )}{' '}
              </p>
              <label>
                {' '}
                {t('Your name')}{' '}
                <div className="input">
                  <UserRound />
                  <input
                    name="name"
                    autoFocus
                    required
                    maxLength={120}
                    autoComplete="name"
                    placeholder={t('Enter your name')}
                  />
                </div>
              </label>
              <label>
                {' '}
                {t('Mobile number')}{' '}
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
                        : t('Include country code')
                    }
                  />
                </div>
              </label>
              {cart.stalls.some((s) => methodFor(s) === 'cash') && (
                <p className="counter-note">
                  {' '}
                  {t(
                    'Pay at the selected stalls to confirm your order. Preparation starts after payment.',
                  )}{' '}
                </p>
              )}
              <button className="primary full" disabled={busy}>
                {' '}
                {t('Confirm order')} · {price(cart.total_minor)}
              </button>
              <button
                className="full"
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {' '}
                {t('Back to cart')}{' '}
              </button>
            </form>
          ) : (
            <button
              className="primary full"
              disabled={busy || !ready}
              onClick={() => setConfirming(true)}
            >
              {' '}
              {t('Place order')}{' '}
            </button>
          )}
        </>
      )}
    </>
  )
}
