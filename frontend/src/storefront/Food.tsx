import { useState } from 'react'
import { Clock3, Plus, Minus, MapPin, Check } from 'lucide-react'
import { motion } from 'framer-motion'
import type { Stall, Line, Ticket } from '../types'
import { groups, phase, total } from '../state/market'
export function Photo({ s }: { s: Stall }) {
  return (
    <div
      className="photo"
      style={{
        backgroundPosition:
          (s.style % 3) * 50 + '% ' + (s.style < 3 ? 0 : 100) + '%',
      }}
    />
  )
}
export function Card({ s, open }: { s: Stall; open: () => void }) {
  return (
    <motion.button
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.98 }}
      className="dish"
      onClick={open}
    >
      <Photo s={s} />
      <div className="min-w-0">
        <small>{s.name}</small>
        <strong>{s.dish}</strong>
        <div className="price">
          ₹{s.price}{' '}
          <span>
            <Clock3 />
            {s.minutes} min
          </span>
        </div>
      </div>
      <i>{s.status === 'Sold out' ? '×' : <Plus />}</i>
    </motion.button>
  )
}
export function Menu({ s, add }: { s: Stall; add: (l: Line) => void }) {
  const [extra, set] = useState(false),
    [qty, count] = useState(1),
    [note, type] = useState('')
  const line = { stall: s, qty, extra, note }
  return (
    <div className="grid gap-5">
      <Photo s={s} />
      <div>
        <small>
          {s.name} · {s.status}
        </small>
        <h2>{s.dish}</h2>
        <p>
          {s.diet} · {s.minutes} min
        </p>
      </div>
      <p className="flex gap-2">
        <MapPin />
        Pickup at Counter {s.zone}
      </p>
      <label className="addon">
        <input type="checkbox" checked={extra} onChange={() => set(!extra)} />
        {s.extra} <b>+₹40</b>
      </label>
      <label>
        Kitchen notes
        <input
          value={note}
          maxLength={120}
          placeholder="Any special requests?"
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <div className="flex gap-3 items-center">
        <button
          title="Decrease"
          disabled={qty === 1}
          onClick={() => count(qty - 1)}
        >
          <Minus />
        </button>
        {qty}
        <button
          title="Increase"
          disabled={qty === 20}
          onClick={() => count(qty + 1)}
        >
          <Plus />
        </button>
        <button
          className="primary grow"
          disabled={s.status === 'Sold out'}
          onClick={() => add(line)}
        >
          {s.status === 'Sold out'
            ? 'Sold out'
            : 'Add to tray · ₹' + total([line])}
        </button>
      </div>
    </div>
  )
}
export function Tray({
  lines,
  remove,
  submit,
  browse,
}: {
  lines: Line[]
  remove: (l: Line) => void
  submit: (g: Line[]) => void
  browse: () => void
}) {
  return (
    <div className="grid gap-4">
      {!lines.length && <h3>Your tray is empty</h3>}
      {groups(lines).map((g) => (
        <section key={g[0].stall.id}>
          <h3>{g[0].stall.name}</h3>
          <small>
            Counter {g[0].stall.zone} · {g[0].stall.minutes} min
          </small>
          {g.map((l, i) => (
            <div className="item" key={i}>
              <Photo s={l.stall} />
              <div className="grow">
                {l.qty} × {l.stall.dish}
                <small>
                  {l.extra && l.stall.extra} {l.note}
                </small>
                <button className="link" onClick={() => remove(l)}>
                  Remove
                </button>
              </div>
              ₹{total([l])}
            </div>
          ))}
          {g.length < lines.length && (
            <button onClick={() => submit(g)}>
              Order separately · ₹{total(g)}
            </button>
          )}
        </section>
      ))}
      {lines.length > 0 && (
        <>
          <p>Demo checkout · No payment required</p>
          <button className="primary" onClick={() => submit(lines)}>
            Place order · ₹{total(lines)}
          </button>
        </>
      )}
      <button onClick={browse}>Explore stalls</button>
    </div>
  )
}
export function Orders({
  tickets,
  now,
  done,
}: {
  tickets: Ticket[]
  now: number
  done: (n: number) => void
}) {
  return (
    <div className="grid gap-4">
      <p>Demo kitchen · 1 second per prep minute</p>
      {!tickets.length && <h3>No active orders</h3>}
      {tickets.map((t) => (
        <section key={t.number}>
          <h3>
            Order #{t.number} · ₹{total(t.lines)}
          </h3>
          {groups(t.lines).map((g) => {
            const s = g[0].stall,
              k = phase(t.created, s.minutes, now)
            return (
              <div className="ticket" key={s.id}>
                <strong>{s.name}</strong>
                <small>
                  {g.map((l) => l.qty + ' × ' + l.stall.dish).join(', ')}
                </small>
                <motion.p
                  key={k}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  {['Queued', 'Prepping', 'Ready at Counter ' + s.zone][k]}
                </motion.p>
                <div className="track">
                  <motion.div animate={{ width: ((k + 1) * 100) / 3 + '%' }} />
                </div>
              </div>
            )
          })}
          {t.lines.every(
            (l) => phase(t.created, l.stall.minutes, now) === 2,
          ) && (
            <button onClick={() => done(t.number)}>
              <Check />
              Collected
            </button>
          )}
        </section>
      ))}
    </div>
  )
}
