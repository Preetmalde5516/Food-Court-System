import { t, language, selectLanguage } from '../customer/messages'
import React from 'react'
import { Utensils, ShoppingBag } from 'lucide-react'
export const choices = { dine_in: 'Dine in', take_away: 'Take away' }
export function ServiceOptions({ stall, choose, busy }) {
  return (
    <div
      className="service-options"
      role="group"
      aria-label={'Order from ' + stall.stall_name}
    >
      {Object.entries(choices).map(([code, label]) => {
        const Icon = code === 'dine_in' ? Utensils : ShoppingBag
        return (
          <button
            key={code}
            className={code === 'dine_in' ? 'primary' : 'outline'}
            disabled={busy}
            onClick={() => choose(stall, code)}
          >
            <Icon />
            {t(label)}
          </button>
        )
      })}
    </div>
  )
}
export function ServiceLabel({ service }) {
  return choices[service] ? (
    <span className="badge service-label">{t(choices[service])}</span>
  ) : null
}
