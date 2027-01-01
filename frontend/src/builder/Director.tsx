import { useState } from 'react'
import {
  ArrowUp,
  ArrowDown,
  Download,
  Upload,
  Plus,
  MonitorPlay,
} from 'lucide-react'
import { moods, styles, statuses, type Stall, type Layout } from '../types'
import { defaults, parseLayout } from '../state/market'
type Props = {
  layout: Layout
  change: (l: Layout, index?: number) => void
  publish: () => void
  sound: boolean
  toggle: () => void
  initial: number
}
export default function Director({
  layout: l,
  change,
  publish,
  sound,
  toggle,
  initial,
}: Props) {
  const [i, select] = useState(initial),
    [error, report] = useState('')
  const s = l.stalls[i]
  function update(p: Partial<Layout>, index?: number) {
    change({ ...l, ...p }, index)
  }
  function edit(p: Partial<Stall>) {
    update(
      { stalls: l.stalls.map((a, j) => (i === j ? { ...s, ...p } : a)) },
      i,
    )
  }
  function move(d: number) {
    const stalls = l.stalls.slice()
    stalls.splice(i, 1)
    stalls.splice(i + d, 0, s)
    select(i + d)
    update({ stalls }, i + d)
  }
  function valid() {
    try {
      parseLayout(JSON.stringify(l))
      report('')
      return true
    } catch {
      report('Complete all stall fields before saving.')
      return false
    }
  }
  return (
    <div className="director grid gap-4">
      <button className="primary" onClick={() => valid() && publish()}>
        <MonitorPlay />
        Publish Kiosk View
      </button>
      <div className="pair">
        <button
          onClick={() => {
            if (valid()) {
              const a = document.createElement('a')
              a.download = 'food-court.json'
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(l, null, 2)], {
                  type: 'application/json',
                }),
              )
              a.click()
              setTimeout(() => URL.revokeObjectURL(a.href), 1000)
            }
          }}
        >
          <Download />
          Save JSON
        </button>
        <label className="file">
          <Upload />
          Load JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file)
                try {
                  const next = parseLayout(await file.text())
                  change(next, 0)
                  select(0)
                  report('Layout loaded')
                } catch {
                  report('Invalid layout. Your current stalls are unchanged.')
                }
            }}
          />
        </label>
      </div>
      {error && <p role="status">{error}</p>}
      <h3>Scene director</h3>
      <div className="pair">
        <select
          aria-label="Lighting"
          value={l.mood}
          onChange={(e) => update({ mood: +e.target.value })}
        >
          {moods.map((m, j) => (
            <option key={m} value={j}>
              {m}
            </option>
          ))}
        </select>
        <button onClick={toggle}>Ambience: {sound ? 'On' : 'Off'}</button>
      </div>
      <div className="pair">
        {(['fov', 'motion'] as const).map((k) => (
          <label key={k}>
            {k === 'fov' ? 'Field of view' : 'Motion'} · {l[k]}
            {k === 'fov' ? '°' : '%'}
            <input
              type="range"
              min={k === 'fov' ? 30 : 0}
              max={k === 'fov' ? 55 : 100}
              value={l[k]}
              onChange={(e) => update({ [k]: +e.target.value })}
            />
          </label>
        ))}
      </div>
      <label>
        Promo banner
        <input
          placeholder="Leave blank to hide"
          maxLength={120}
          value={l.promo}
          onChange={(e) => update({ promo: e.target.value })}
        />
      </label>
      <h3>Stalls & zones</h3>
      <div className="flex gap-2">
        <select
          aria-label="Edit stall"
          value={i}
          onChange={(e) => {
            select(+e.target.value)
            change(l, +e.target.value)
          }}
        >
          {l.stalls.map((a, j) => (
            <option key={a.id} value={j}>
              {j + 1}. {a.name}
            </option>
          ))}
        </select>
        <button title="Move earlier" disabled={!i} onClick={() => move(-1)}>
          <ArrowUp />
        </button>
        <button
          title="Move later"
          disabled={i === l.stalls.length - 1}
          onClick={() => move(1)}
        >
          <ArrowDown />
        </button>
      </div>
      <div className="pair">
        <label>
          Booth style
          <select
            value={s.style}
            onChange={(e) => edit({ style: +e.target.value })}
          >
            {styles.map((m, j) => (
              <option key={m} value={j}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Availability
          <select
            value={s.status}
            onChange={(e) => edit({ status: e.target.value })}
          >
            {statuses.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="fields">
        {(
          ['name', 'zone', 'dish', 'diet', 'extra', 'price', 'minutes'] as const
        ).map((key, j) => (
          <label key={key}>
            {
              [
                'Stall name',
                'Counter',
                'Featured dish',
                'Dietary tags',
                'Extra',
                'Price (₹)',
                'Prep (min)',
              ][j]
            }
            <input
              type={j > 4 ? 'number' : 'text'}
              min={1}
              max={j === 6 ? 180 : 99999}
              maxLength={80}
              value={s[key]}
              onChange={(e) =>
                edit({ [key]: j > 4 ? +e.target.value : e.target.value })
              }
            />
          </label>
        ))}
      </div>
      <button
        disabled={l.stalls.length >= 30}
        onClick={() => {
          const n = l.stalls.length
          select(n)
          update(
            {
              stalls: [
                ...l.stalls,
                {
                  ...defaults.stalls[0],
                  name: 'New stall',
                  id: crypto.randomUUID(),
                  zone: 'C' + (n + 1),
                },
              ],
            },
            n,
          )
        }}
      >
        <Plus />
        Add stall
      </button>
      <a href="/customer">Open connected ordering →</a>
    </div>
  )
}
