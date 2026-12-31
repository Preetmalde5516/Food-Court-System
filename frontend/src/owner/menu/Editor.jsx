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
      minutes:Number(data.get('minutes'))||null,name: data.get('name').trim(),
      price_minor,
      description: data.get('description').trim() || null,
      category: data.get('category') || null,
      available: data.has('available'),
    }
    const choices=data.getAll('prep')
    if(choices.length||stall.diet||Object.keys(edit.preparations||{}).length)
    changes.preparations=Object.fromEntries(choices.map(p=>[p,Number(minorUnits(data.get(p)||'0'))]))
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
        <label>Prep minutes (blank for default)<input name="minutes" type="number" min="1" max="240" defaultValue={edit.minutes}/></label><fieldset><legend>Preparations · extra charge (₹)</legend>
{['Regular','Jain','Swaminarayan',...(stall.diet==='veg'?[]:['Non-Veg'])].map(p=><label key={p}><input type="checkbox" name="prep" value={p} defaultChecked={edit.preparations?.[p]!=null}/>{p}<input type="number" aria-label={p+' extra'} name={p} step="0.01" min="0" max="9999999" defaultValue={(edit.preparations?.[p]||0)/100}/></label>)}
<small>Select Non-Veg alone, never with vegetarian options.</small></fieldset>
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
        <form className="edit" onSubmit={e=>{e.preventDefault();save('kitchen','PUT',Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,Number(v)])))}}>
<h3>Kitchen settings</h3>{[['minutes','Default minutes'],['capacity','Parallel dishes'],['delay','Extra minutes (set 0 to clear)']].map(([k,label])=><label key={k}>{label}<input name={k} type="number" required min={k==='delay'?0:1} max={k==='capacity'?100:240} defaultValue={stall.kitchen[k]}/></label>)}
<button disabled={busy}>Save kitchen</button></form>
<LogoEditor {...{ stall, save, busy }} />
      </section>
    </div>
  )
}
