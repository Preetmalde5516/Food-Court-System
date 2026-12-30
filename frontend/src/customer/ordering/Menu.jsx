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
        {!quantity && 'Add'}
        <Plus />
      </button>
    </div>
  )
}
export default function Menu({ menu, stall, cart, change, busy, back }) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('')
  const categories = [...new Set(menu.map((i) => i.category).filter(Boolean))]
  const visible = menu.filter(
    (i) =>
      (!category || i.category === category) &&
      [i.item_name, i.stall_name, i.description]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const lines = new Map(
    cart.stalls.flatMap((s) => s.items.map((i) => [i.item_id, i])),
  )
  return (
    <>
      <div className="row">
        <button onClick={back} disabled={busy}>
          <ArrowLeft />
          All stalls
        </button>
        <ServiceLabel service={stall.service} />
      </div>
      <h1>{stall.stall_name}</h1>
      <div className="filters">
        <div className="input">
          <Search />
          <input
            type="search"
            aria-label="Search menu"
            placeholder="Search this menu"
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
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </div>
      {!!menu.length && !visible.length && (
        <p>No matches. Try a different search or filter.</p>
      )}
      <div className="grid">
        {visible.map((i) => {
          const line = lines.get(i.item_id)
          return (
            <article className="row" key={i.item_id}>
              <div>
                <small>{i.category}</small>
                <h3>{i.item_name}</h3>
                {i.description && <p>{i.description}</p>}
                <strong>{money(i.price_minor, i.currency)}</strong>
              </div>
              {line?.needs_review ? (
                <small>Review in cart</small>
              ) : (
                <Quantity
                  item={i}
                  quantity={line?.quantity || 0}
                  {...{ change, busy }}
                />
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}
