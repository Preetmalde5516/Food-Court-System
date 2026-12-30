import React, { useState } from 'react'
import { Plus, Minus, Search, Store } from 'lucide-react'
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
export default function Menu({ menu, cart, change, busy }) {
  const [query, setQuery] = useState(''),
    [stall, setStall] = useState(''),
    [category, setCategory] = useState('')
  const stalls = new Map(menu.map((i) => [i.stall_id, i.stall_name]))
  const categories = [
    ...new Set(
      menu
        .filter((i) => !stall || i.stall_id === stall)
        .map((i) => i.category)
        .filter(Boolean),
    ),
  ]
  const visible = menu.filter(
    (i) =>
      (!stall || i.stall_id === stall) &&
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
      <h1>What’s cooking?</h1>
      <div className="filters">
        <div className="input">
          <Search />
          <input
            type="search"
            aria-label="Search menu"
            placeholder="Search dishes or stalls"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="Stall"
          value={stall}
          onChange={(e) => {
            setStall(e.target.value)
            setCategory('')
          }}
        >
          <option value="">All stalls</option>
          {[...stalls].map(([id, name]) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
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
      {!visible.length && (
        <p>
          {menu.length
            ? 'No matches. Try a different search or filter.'
            : 'No stalls are serving right now.'}
        </p>
      )}
      {[...stalls].map(([id, name]) => {
        const dishes = visible.filter((i) => i.stall_id === id)
        return (
          !!dishes.length && (
            <section key={id}>
              <h2>
                <Store />
                {name}
              </h2>
              <div className="grid">
                {dishes.map((i) => {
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
            </section>
          )
        )
      })}
    </>
  )
}
