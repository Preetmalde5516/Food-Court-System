import Extras from './Extras'
import React, { useState } from 'react'
import LogoEditor from './LogoEditor'
import { Plus, Pencil, Trash2, Check, X } from 'lucide-react'
import { money, minorUnits } from '../../shared/money'
function Category({ name, save, busy }) {
  const [editing, setEditing] = useState(!name)
  const path = 'categories' + (name ? '/' + encodeURIComponent(name) : '')
  return editing ? (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        save(
          path,
          name ? 'PATCH' : 'POST',
          { name: new FormData(form).get('name').trim() },
          () => {
            form.reset()
            if (name) setEditing(false)
          },
        )
      }}
    >
      <input
        required
        name="name"
        aria-label={name ? 'Rename ' + name : 'New category'}
        placeholder="New category"
        maxLength={100}
        defaultValue={name}
      />
      <button
        className="outline"
        aria-label={name ? 'Save category' : 'Add category'}
        disabled={busy}
      >
        {name ? <Check /> : <Plus />}
      </button>
      {name && (
        <button
          type="button"
          aria-label="Cancel rename"
          onClick={() => setEditing(false)}
        >
          <X />
        </button>
      )}
    </form>
  ) : (
    <div className="row line">
      <strong>{name}</strong>
      <div>
        <button aria-label={'Rename ' + name} onClick={() => setEditing(true)}>
          <Pencil />
        </button>
        <button
          aria-label={'Delete ' + name}
          disabled={busy}
          onClick={() =>
            confirm('Delete ' + name + '?') && save(path, 'DELETE')
          }
        >
          <Trash2 />
        </button>
      </div>
    </div>
  )
}
export default function Editor({ stall, save, busy }) {
  const [edit, setEdit] = useState(null),
    [query, setQuery] = useState('')
  const items = stall.items.filter((item) =>
    item.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const close = () => setEdit(null)
  function submit(e) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const price_minor = minorUnits(data.get('price'))
    const changes = {
      translations: Object.fromEntries(
        ['hi', 'gu'].map((k) => [
          k,
          { name: data.get(k + 'Name'), description: data.get(k + 'Desc') },
        ]),
      ),
      extras: JSON.parse(data.get('extras')),
      minutes: Number(data.get('minutes')) || null,
      name: data.get('name').trim(),
      price_minor,
      description: data.get('description').trim() || null,
      category: data.get('category') || null,
      available: data.has('available'),
    }
    const choices = data.getAll('prep')
    if (
      choices.length ||
      stall.diet ||
      Object.keys(edit.preparations || {}).length
    )
      changes.preparations = Object.fromEntries(
        choices.map((p) => [p, Number(minorUnits(data.get(p) || '0'))]),
      )
    if (edit.id)
      for (const key of Object.keys(changes))
        if (changes[key] === edit[key]) delete changes[key]
    if (!Object.keys(changes).length) return close()
    save(
      edit.id ? 'items/' + edit.id : 'items',
      edit.id ? 'PATCH' : 'POST',
      changes,
      close,
    )
  }
  if (edit)
    return (
      <form className="edit" onSubmit={submit}>
        <h2>{edit.id ? 'Edit item' : 'New menu item'}</h2>
        <details>
          <summary>Translations</summary>
          {['hi', 'gu'].map((k) => (
            <fieldset key={k}>
              <legend>{k === 'hi' ? 'Hindi' : 'Gujarati'}</legend>
              <label>
                Name
                <input
                  name={k + 'Name'}
                  defaultValue={edit.translations?.[k]?.name}
                />
              </label>
              <label>
                Description
                <input
                  name={k + 'Desc'}
                  defaultValue={edit.translations?.[k]?.description}
                />
              </label>
            </fieldset>
          ))}
        </details>
        <Extras initial={edit.extras} />
        <label>
          Prep minutes (blank for default)
          <input
            name="minutes"
            type="number"
            min="1"
            max="240"
            defaultValue={edit.minutes}
          />
        </label>
        <fieldset>
          <legend>Preparations · extra charge (₹)</legend>
          {[
            'Regular',
            'Jain',
            'Swaminarayan',
            ...(stall.diet === 'veg' ? [] : ['Non-Veg']),
          ].map((p) => (
            <label key={p}>
              <input
                type="checkbox"
                name="prep"
                value={p}
                defaultChecked={edit.preparations?.[p] != null}
              />
              {p}
              <input
                type="number"
                aria-label={p + ' extra'}
                name={p}
                step="0.01"
                min="0"
                max="9999999"
                defaultValue={(edit.preparations?.[p] || 0) / 100}
              />
            </label>
          ))}
          <small>Select Non-Veg alone, never with vegetarian options.</small>
        </fieldset>
        <label>
          Item name
          <input
            required
            maxLength={160}
            defaultValue={edit.name}
            name="name"
          />
        </label>
        <label>
          Price ({stall.currency})
          <input
            name="price"
            required
            inputMode="decimal"
            pattern="[0-9]+([.][0-9]{1,2})?"
            placeholder="0.00"
            defaultValue={
              edit.id
                ? edit.price_minor.padStart(3, '0').replace(/(..)$/, '.$1')
                : ''
            }
          />
        </label>
        <label>
          Category
          <select
            aria-label="Category"
            name="category"
            defaultValue={edit.category || ''}
          >
            <option value="">Uncategorized</option>
            {stall.categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Description
          <textarea
            name="description"
            maxLength={2000}
            defaultValue={edit.description || ''}
          />
        </label>
        <label>
          <input
            type="checkbox"
            name="available"
            defaultChecked={edit.available !== false}
          />{' '}
          Available to order
        </label>
        <div className="row line">
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save item
          </button>
        </div>
      </form>
    )
  return (
    <div className="editor">
      <section>
        <div className="row">
          <h2>Menu items</h2>
          <button
            className="primary"
            disabled={busy}
            onClick={() => setEdit({})}
          >
            <Plus />
            Add item
          </button>
        </div>
        <input
          type="search"
          aria-label="Search items"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search items"
        />
        {!items.length && <p>No items to show.</p>}
        {items.map((i) => (
          <article className="row" key={i.id}>
            <div>
              <small>{i.category || 'Uncategorized'}</small>
              <h3>{i.name}</h3>
              {money(i.price_minor, stall.currency)}
            </div>
            <div>
              <button
                className={i.available ? 'badge' : 'outline'}
                disabled={busy}
                aria-label={(i.available ? 'Hide ' : 'Show ') + i.name}
                onClick={() =>
                  save('items/' + i.id, 'PATCH', { available: !i.available })
                }
              >
                {i.available ? 'Available' : 'Sold out'}
              </button>
              <button
                aria-label={'Edit ' + i.name}
                disabled={busy}
                onClick={() => setEdit(i)}
              >
                <Pencil />
              </button>
            </div>
          </article>
        ))}
      </section>
      <section>
        <h2>Categories</h2>
        <article>
          <Category {...{ save, busy }} />
          {stall.categories.map((name) => (
            <Category key={name} {...{ name, save, busy }} />
          ))}
        </article>
        <form
          className="edit"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.target),
              get = (k) => data.get(k)
            const week = Array.from({ length: 7 }, (_, day) => ({
              day,
              from: get('from' + day),
              to: get('to' + day),
            })).filter((d) => d.from || d.to)
            const pause = Number(get('pause'))
            save('kitchen', 'PUT', {
              minutes: +get('minutes'),
              capacity: +get('capacity'),
              delay: +get('delay'),
              week,
              mode: get('mode'),
              until: pause
                ? new Date(Date.now() + (330 + pause) * 60000)
                    .toISOString()
                    .slice(0, 16)
                : get('until') || null,
            })
          }}
        >
          <h3>Kitchen settings</h3>
          {[
            ['minutes', 'Default minutes'],
            ['capacity', 'Parallel dishes'],
            ['delay', 'Extra minutes (set 0 to clear)'],
          ].map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                name={k}
                type="number"
                required
                min={k === 'delay' ? 0 : 1}
                max={k === 'capacity' ? 100 : 240}
                defaultValue={stall.kitchen[k]}
              />
            </label>
          ))}
          <label>
            Ordering
            <select name="mode" defaultValue={stall.kitchen.mode}>
              <option>Open</option>
              <option>Busy</option>
              <option>Closed</option>
            </select>
          </label>
          <label>
            Pause orders
            <select name="pause">
              <option value="0">Resume or use custom time</option>
              {[15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n} minutes
                </option>
              ))}
            </select>
          </label>
          <label>
            Reopen at (IST)
            <input type="datetime-local" name="until" />
          </label>
          <p>
            {stall.kitchen.until &&
              'Last reopening set: ' + stall.kitchen.until + ' IST · '}
            Saving without a pause resumes the schedule.
          </p>
          <details>
            <summary>Weekly hours · IST</summary>
            <p>
              All blank = always open. Otherwise blank days are closed. An
              earlier end means overnight.
            </p>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
              <div key={d}>
                {d}
                {['from', 'to'].map((k) => (
                  <input
                    key={k}
                    aria-label={d + ' ' + k}
                    type="time"
                    name={k + i}
                    defaultValue={
                      stall.kitchen.week?.find((x) => x.day === i)?.[k]
                    }
                  />
                ))}
              </div>
            ))}
          </details>
          <button disabled={busy}>Save kitchen</button>
        </form>
        <details>
          <summary>Recent reviews</summary>
          {stall.feedback.map((r) => (
            <form
              key={r.id}
              onSubmit={(e) => {
                e.preventDefault()
                save('reviews/' + r.id, 'PUT', {
                  reply: new FormData(e.target).get('reply'),
                })
              }}
            >
              <p>
                {r.name} · {r.stars} ★ {r.comment}
              </p>
              <input
                required
                aria-label="Reply"
                name="reply"
                maxLength={400}
                defaultValue={r.reply}
              />
              <button disabled={busy}>Reply</button>
            </form>
          ))}
        </details>
        <LogoEditor {...{ stall, save, busy }} />
      </section>
    </div>
  )
}
