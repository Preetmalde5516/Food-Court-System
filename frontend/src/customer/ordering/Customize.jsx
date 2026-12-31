import { t } from '../messages'
import React, { useState, useRef } from 'react'
import { money } from '../../shared/money'
export default function Customize({ item: i, change, busy, edit = false }) {
  const ref = useRef(),
    [p, setP] = useState(i.preparation || ''),
    [picks, set] = useState(i.selections || []),
    [qty, count] = useState(i.quantity || 1)
  const groups = i.extras || []
  const price =
    BigInt(i.base_minor ?? i.price_minor) +
    BigInt(i.preparations[p] || 0) +
    picks.reduce((s, x) => s + BigInt(x.price), 0n)
  const valid = groups.every((g) => {
    const n = picks.filter((x) => x.group === g.name).length
    return n >= g.min && n <= g.max
  })
  return (
    <>
      <button
        disabled={busy}
        onClick={() => {
          setP(
            i.preparations[i.preparation] != null
              ? i.preparation
              : Object.keys(i.preparations)[0] || '',
          )
          set(
            (i.selections || []).filter((x) =>
              groups.some(
                (g) =>
                  g.name === x.group &&
                  g.options.some(
                    (o) =>
                      o.name === x.name && o.available && o.price === x.price,
                  ),
              ),
            ),
          )
          count(i.quantity || 1)
          ref.current.querySelector('[name=note]').value = i.note || ''
          ref.current.showModal()
        }}
      >
        {t(edit ? 'Edit' : 'Customise')}
      </button>
      <dialog
        ref={ref}
        style={{
          width: 'min(94vw,420px)',
          borderRadius: 18,
          border: '1px solid',
          color: 'inherit',
          maxHeight: '88dvh',
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            change(
              {
                ...i,
                preparation: p,
                adding: !edit,
                selections: picks,
                note: new FormData(e.target).get('note'),
                current_minor: String(price),
              },
              qty,
            )
            ref.current.close()
          }}
        >
          <h2>
            {' '}
            {t('Customise')} {i.item_name}
          </h2>
          {Object.keys(i.preparations).length > 0 && (
            <label>
              {' '}
              {t('Preparation')}{' '}
              <select required value={p} onChange={(e) => setP(e.target.value)}>
                {Object.keys(i.preparations).map((k) => (
                  <option key={k} value={k}>
                    {t(k)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {groups.map((g) => (
            <fieldset key={g.name}>
              <legend>
                {g.name} · {t('choose')} {g.min}–{g.max}
              </legend>
              {g.options.map((x) => {
                const match = (y) => y.group === g.name && y.name === x.name
                return (
                  <label style={{ display: 'block' }} key={x.name}>
                    <input
                      type="checkbox"
                      disabled={!x.available}
                      checked={picks.some(match)}
                      onChange={(e) =>
                        set(
                          e.target.checked
                            ? [
                                ...picks.filter(
                                  (y) => g.max !== 1 || y.group !== g.name,
                                ),
                                { group: g.name, name: x.name, price: x.price },
                              ]
                            : picks.filter((y) => !match(y)),
                        )
                      }
                    />
                    {x.name} +{money(x.price, i.currency)}
                  </label>
                )
              })}
            </fieldset>
          ))}
          <label>
            {' '}
            {t('Special instructions')}{' '}
            <input name="note" maxLength={160} defaultValue={i.note} />
          </label>
          <label>
            {' '}
            {t('Quantity')}{' '}
            <input
              type="number"
              required
              min="1"
              max="999"
              value={qty}
              onChange={(e) => count(Math.trunc(+e.target.value))}
            />
          </label>
          <button type="button" onClick={() => ref.current.close()}>
            {' '}
            {t('Cancel')}{' '}
          </button>
          <button className="primary" disabled={busy || !valid || qty < 1}>
            {' '}
            {t('Save')} · {money(price * BigInt(qty), i.currency)}
          </button>
        </form>
      </dialog>
    </>
  )
}
