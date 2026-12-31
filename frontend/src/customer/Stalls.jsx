import { t, language, selectLanguage } from './messages'
import Wait from './Wait'
import React from 'react'
import { MapPin } from 'lucide-react'
import StallLogo from '../shared/StallLogo'
import { ServiceOptions } from '../shared/Service'
import { money } from '../shared/money'
import './directory.css'

export default function Stalls({ stalls, location, choose, busy }) {
  return (
    <section className="directory" aria-label="Food stalls">
      <div className="row directory-title">
        <h1> {t('Choose a stall')} </h1>
        {stalls[0]?.diet === 'veg' && (
          <small className="badge">{t('100% Vegetarian')}</small>
        )}
        {location && (
          <span className="location">
            <MapPin />
            {location}
          </span>
        )}
      </div>
      {!stalls.length && <p> {t('No stalls are serving right now.')} </p>}
      <div className="storefronts">
        {stalls.map((stall) => (
          <article className="storefront" key={stall.stall_id}>
            <div className="store-summary">
              <StallLogo stall={stall} />
              <div>
                <h2>{stall.stall_name}</h2>
                <Wait stall={stall} />
                <p>
                  {' '}
                  {t('Starts at')}{' '}
                  <strong>{money(stall.starting_minor, stall.currency)}</strong>
                </p>
              </div>
            </div>
            <ServiceOptions {...{ stall, choose, busy }} />
          </article>
        ))}
      </div>
    </section>
  )
}
