import React, { useState } from 'react'
export default function Extras({ initial = [] }) {
  const [groups, set] = useState(initial)
  function mutate(fn) {
    const copy = structuredClone(groups)
    fn(copy)
    set(copy)
  }
  return (
    <fieldset>
      <legend>Add-ons · prices in paise</legend>
      <input type="hidden" name="extras" value={JSON.stringify(groups)} />
      {groups.map((g, i) => (
        <fieldset key={i}>
          <label>
            Group
            <input
              required
              maxLength={50}
              value={g.name}
              onChange={(e) => mutate((a) => (a[i].name = e.target.value))}
            />
          </label>
          {['min', 'max'].map((k) => (
            <label key={k}>
              {k} selections
              <input
                type="number"
                min={k === 'min' ? 0 : 1}
                max={g.options.length}
                value={g[k]}
                onChange={(e) => mutate((a) => (a[i][k] = +e.target.value))}
              />
            </label>
          ))}
          {g.options.map((x, j) => (
            <div key={j}>
              <label>
                Option
                <input
                  required
                  maxLength={50}
                  value={x.name}
                  onChange={(e) =>
                    mutate((a) => (a[i].options[j].name = e.target.value))
                  }
                />
              </label>
              <label>
                Extra paise
                <input
                  type="number"
                  min="0"
                  value={x.price}
                  onChange={(e) =>
                    mutate((a) => (a[i].options[j].price = +e.target.value))
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={x.available}
                  onChange={(e) =>
                    mutate(
                      (a) => (a[i].options[j].available = e.target.checked),
                    )
                  }
                />
                Available
              </label>
              {j > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    mutate((a) => {
                      const list = a[i].options
                      list.splice(j - 1, 0, ...list.splice(j, 1))
                    })
                  }
                >
                  Move option up
                </button>
              )}
              <button
                type="button"
                onClick={() => mutate((a) => a[i].options.splice(j, 1))}
              >
                Remove option
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              mutate((a) =>
                a[i].options.push({ name: '', price: 0, available: true }),
              )
            }
          >
            Add option
          </button>
          {i > 0 && (
            <button
              type="button"
              onClick={() =>
                mutate((a) => a.splice(i - 1, 0, ...a.splice(i, 1)))
              }
            >
              Move group up
            </button>
          )}
          <button type="button" onClick={() => mutate((a) => a.splice(i, 1))}>
            Remove group
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() =>
          set([...groups, { name: '', options: [], min: 0, max: 1 }])
        }
      >
        Add group
      </button>
    </fieldset>
  )
}
