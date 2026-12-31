import { t,language,selectLanguage } from '../customer/messages'
import React from 'react'
import { money } from './money'
export function Stage({ stage }) {
  return (
    <span className={'badge stage-' + stage}>
      {stage === 'pending' ? t('Awaiting payment') : t(stage)}
    </span>
  )
}
export function ReceiptLines({ order, showPrices = true }) {
  return order.items.map((item, index) => (
    <div className="row line" key={index}>
      <strong>
        {item.quantity} × {item.name} {t(item.preparation)} {Number(item.extra_minor)>0 && '(+'+money(item.extra_minor,order.currency)+')'}
      {item.selections?.map(x=><small key={x.group+x.name}>{x.group}: {x.name} +{money(x.price,order.currency)} </small>)}<small>{item.note}</small></strong>
      {showPrices && (
        <span>
          {money(
            BigInt(item.unit_price_minor) * BigInt(item.quantity),
            order.currency,
          )}
        </span>
      )}
    </div>
  ))
}
export function PickupReference({ id }) {
  return (
    <details className="pickup">
      <summary> {t("Pickup reference:")} <strong>#{id.slice(0, 8).toUpperCase()}</strong>
      </summary>
      <small>{id}</small>
    </details>
  )
}
