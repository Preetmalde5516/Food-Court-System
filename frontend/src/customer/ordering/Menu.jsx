import { t, language, selectLanguage } from '../messages'
import Wait from '../Wait'
import Customize from './Customize'
import React, { useState } from 'react'
import { Plus, Minus, Search, ArrowLeft } from 'lucide-react'
import { ServiceLabel } from '../../shared/Service'
import { money } from '../../shared/money'
export function Quantity({ quantity, change, item, busy }) {
  return (
    <div className="quantity">
      {quantity > 0 && (
        <>
          <button
            aria-label={'Remove one ' + item.item_name}
            disabled={busy}
            onClick={() => change(item, quantity - 1)}
          >
            <Minus />
          </button>
          <strong>{quantity}</strong>
        </>
      )}
      <button
        aria-label={'Add ' + item.item_name}
        disabled={busy}
        onClick={() => change(item, quantity + 1)}
      >
        {!quantity && t('Add')}
        <Plus />
      </button>
    </div>
  )
}
function Rating({ data }) {
  return data ? (
    <details>
      <summary>
        ★ {data.average} ({data.count})
      </summary>
      {data.recent.map((r, i) => (
        <p key={i}>
          {r.stars} ★ {r.comment}{' '}
          {r.reply && (
            <small>
              {t('Owner')}: {r.reply}
            </small>
          )}
        </p>
      ))}
    </details>
  ) : (
    <small> {t('No ratings yet')} </small>
  )
}
export default function Menu({ menu, stall, cart, change, busy, back }) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('')
  // Stall UUIDs are globally unique and belong to a single court.
  const key = 'favourites:' + stall.stall_id
  const [saved, update] = useState(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(key))
      return Array.isArray(ids) ? ids : []
    } catch {
      return []
    }
  })
  const [only, show] = useState(false)
  function remember(ids) {
    update(ids)
    try {
      localStorage.setItem(key, JSON.stringify(ids))
    } catch {
      /* memory only */
    }
  }
  const [chosen, setFilter] = useState(
    sessionStorage.getItem('filter:' + stall.stall_id) || 'All',
  )
  const veg = menu[0]?.diet === 'veg'
  const filters = [
    'All',
    ...(veg ? ['Regular'] : ['Veg', 'Non-Veg']),
    ...['Jain', 'Swaminarayan'].filter(
      (p) => veg || menu.some((i) => p in i.preparations),
    ),
  ]
  const filter = filters.includes(chosen) ? chosen : 'All'
  const categories = [...new Set(menu.map((i) => i.category).filter(Boolean))]
  const visible = menu.filter(
    (i) =>
      (!only || saved.includes(i.item_id)) &&
      (filter === 'All' ||
        (filter === 'Veg'
          ? Object.keys(i.preparations).length && !('Non-Veg' in i.preparations)
          : filter in i.preparations)) &&
      (!category || i.category === category) &&
      [i.item_name, i.stall_name, i.description]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const lines = new Map(
    cart.stalls.flatMap((s) =>
      s.items
        .filter((i) => !i.selections.length && !i.note)
        .map((i) => [i.item_id + i.preparation, i]),
    ),
  )
  return (
    <>
      <div className="row">
        <button onClick={back} disabled={busy}>
          <ArrowLeft /> {t('All stalls')}{' '}
        </button>
        <ServiceLabel service={stall.service} />
      </div>
      <h1>{stall.stall_name}</h1>
      <Rating data={menu[0]?.stallRating} />
      {veg && <small> {t('100% Vegetarian')} </small>}
      <div className="diet-filters">
        {filters.map((p) => (
          <button
            key={p}
            aria-pressed={filter === p}
            className={filter === p ? 'primary' : ''}
            onClick={() => {
              setFilter(p)
              sessionStorage.setItem('filter:' + stall.stall_id, p)
            }}
          >
            {t(p)}
          </button>
        ))}
        <button
          onClick={() => {
            setQuery('')
            setCategory('')
            setFilter('All')
            sessionStorage.removeItem('filter:' + stall.stall_id)
          }}
        >
          {' '}
          {t('Clear filters')}{' '}
        </button>
      </div>
      <button aria-pressed={only} onClick={() => show(!only)}>
        {t(only ? 'All dishes' : 'Favourites')}
      </button>
      {only && saved.length > 0 && (
        <button
          onClick={() =>
            confirm(t('Clear favourites for this stall?')) && remember([])
          }
        >
          {' '}
          {t('Clear favourites')}{' '}
        </button>
      )}
      {only && !visible.length && (
        <p> {t('No available favourites match.')} </p>
      )}
      <div className="filters">
        <div className="input">
          <Search />
          <input
            type="search"
            aria-label="Search menu"
            placeholder={t('Search this menu')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {!!categories.length && (
          <select
            aria-label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value=""> {t('All categories')} </option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      {!only && !!menu.length && !visible.length && (
        <p> {t('No matches. Try a different search or filter.')} </p>
      )}
      <div className="grid">
        {visible.map((i) => {
          const choices = Object.keys(i.preparations)
          return (
            <article key={i.item_id}>
              <div>
                <small
                  className={
                    'Non-Veg' in i.preparations ? 'nonveg' : 'vegetarian'
                  }
                >
                  {!veg &&
                    choices.length > 0 &&
                    ('Non-Veg' in i.preparations
                      ? '▲ ' + t('Non-Veg') + ' · '
                      : '● ' + t('Veg') + ' · ')}
                  {i.category}
                </small>
                <button
                  className="heart"
                  aria-label={'Favourite ' + i.item_name}
                  aria-pressed={saved.includes(i.item_id)}
                  onClick={() =>
                    remember(
                      saved.includes(i.item_id)
                        ? saved.filter((x) => x !== i.item_id)
                        : [...saved, i.item_id],
                    )
                  }
                >
                  {saved.includes(i.item_id) ? '♥' : '♡'}
                </button>
                <h3>{i.item_name}</h3>
                <Rating data={i.rating} />
                <Wait stall={stall} minutes={i.minutes} />
                {i.description && <p>{i.description}</p>}
              </div>
              {(choices.length ? choices : [''])
                .filter((p) => ['All', 'Veg'].includes(filter) || filter === p)
                .map((preparation) => {
                  const line = lines.get(i.item_id + preparation)
                  const price_minor = String(
                    BigInt(i.price_minor) +
                      BigInt(i.preparations[preparation] || 0),
                  )
                  return (
                    <div className="row prep-line" key={preparation}>
                      <strong>
                        {t(preparation)} {money(price_minor, i.currency)}
                      </strong>
                      <Customize
                        item={{ ...i, preparation }}
                        {...{ change, busy }}
                      />
                      {i.extras.some(
                        (g) => g.min > 0,
                      ) ? null : line?.needs_review ? (
                        <small>{t('Review in cart')}</small>
                      ) : (
                        <Quantity
                          item={{ ...i, preparation, price_minor }}
                          quantity={line?.quantity || 0}
                          {...{ change, busy }}
                        />
                      )}
                    </div>
                  )
                })}
            </article>
          )
        })}
      </div>
    </>
  )
}
