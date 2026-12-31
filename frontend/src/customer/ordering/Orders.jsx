import { t, language, selectLanguage } from '../messages'
import StallLogo from '../../shared/StallLogo'
import Bill from './Bill'
import Wait from '../Wait'
import React from 'react'
import { Stage, ReceiptLines, PickupReference } from '../../shared/Receipt'
import { money } from '../../shared/money'
import { api } from '../../shared/api'
import { ServiceLabel } from '../../shared/Service'
function Balance({ orders }) {
  const balances = new Map()
  for (const o of orders) {
    const bucket = balances.get(o.currency) ?? {
      total: 0n,
      paid: 0n,
      remaining: 0n,
    }
    const value = BigInt(o.total_minor)
    bucket.total += value
    if (o.payment_status === 'paid') bucket.paid += value
    else if (o.stage === 'pending' && o.payment_status !== 'refunded')
      bucket.remaining += value
    balances.set(o.currency, bucket)
  }
  return (
    <section aria-label="Order totals">
      <strong>
        {orders.length} {t('Orders')} ·{' '}
        {orders.filter((o) => o.stage === 'ready').length} {t('ready')}
      </strong>
      {[...balances].map(([currency, x]) => (
        <div className="row" key={currency} style={{ flexWrap: 'wrap' }}>
          <span>
            {t('Total')} {money(x.total, currency)}
          </span>
          <span>
            {t('Paid')} {money(x.paid, currency)}
          </span>
          <span>
            {t('Remaining')} {money(x.remaining, currency)}
          </span>
        </div>
      ))}
    </section>
  )
}
export default function Orders({ court, orders, run, refresh, busy, open }) {
  return (
    <>
      <h1> {t('Your orders')} </h1>
      {orders.length > 0 && <Balance orders={orders} />}
      {!orders.length && (
        <>
          <p> {t('No orders yet.')} </p>
          <button className="outline" onClick={() => open('Stalls')}>
            {' '}
            {t('Browse stalls')}{' '}
          </button>
        </>
      )}
      {orders.map((o) => (
        <article key={o.order_id}>
          <div className="row">
            <StallLogo stall={o} />
            <h3>{o.stall_name}</h3>
            <Stage stage={o.stage} />
          </div>
          <ServiceLabel service={o.service} />
          <Wait stall={o} tracking />
          <ReceiptLines order={o} />
          <div className="row line">
            <strong>{money(o.total_minor, o.currency)}</strong>
            <span>
              {o.payment_method === 'upi'
                ? t('Direct UPI')
                : o.payment_method === 'cash'
                  ? t('Cash')
                  : t('Online')}{' '}
              · {t(o.payment_status)}
            </span>
          </div>
          {o.token && <h2>{o.token}</h2>}
          <PickupReference id={o.order_id} />
          <Bill order={o} court={court} />
          {o.stage === 'ready' && o.payment_status === 'paid' && (
            <details>
              <summary> {t('Write or edit a review')} </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const data = new FormData(e.target),
                    out = e.target.querySelector('output')
                  run(async () => {
                    await api('reviews', 'PUT', {
                      order_id: o.order_id,
                      item_id: data.get('dish') || null,
                      stars: +data.get('stars'),
                      comment: data.get('comment'),
                    })
                    out.textContent = t('Review saved')
                  })
                }}
              >
                <select aria-label="Rate" name="dish">
                  <option value="">{t('Stall')}</option>
                  {[...new Map(o.items.map((i) => [i.item_id, i.name]))].map(
                    ([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ),
                  )}
                </select>
                <select required name="stars" aria-label="Stars">
                  <option value=""> {t('Choose stars')} </option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} ★
                    </option>
                  ))}
                </select>
                <input
                  name="comment"
                  maxLength={400}
                  placeholder={t('Public review · avoid personal details')}
                />
                <button disabled={busy}> {t('Save review')} </button>
                <output />
              </form>
            </details>
          )}
          {o.stage === 'pending' &&
            o.payment_method === 'online' &&
            o.payment_status === 'failed' && (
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
                {' '}
                {t('Retry payment')}{' '}
              </button>
            )}
          {o.payment_status === 'pending' && o.payment_method === 'cash' && (
            <p className="counter-note">
              {language === 'en'
                ? 'Pay ' +
                  money(o.total_minor, o.currency) +
                  ' at ' +
                  o.stall_name +
                  ' to confirm your order. Show your pickup reference and pay by cash or direct UPI.'
                : t('Pay at the stall to confirm your order.')}
            </p>
          )}
          {o.payment_status === 'pending' && o.payment_method !== 'cash' && (
            <p>
              {' '}
              {t(
                'Online payment isn’t connected yet. Preparation starts after payment is confirmed.',
              )}{' '}
            </p>
          )}
        </article>
      ))}
    </>
  )
}
