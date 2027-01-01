import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion, MotionConfig } from 'framer-motion'
import { ClocheMark } from './storefront/Mark'
import {
  Utensils,
  Compass,
  ReceiptText,
  ShoppingBag,
  VolumeX,
  Volume2,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoonStar,
  Sunrise,
  Sun,
  Sunset,
  Video,
  Pause,
  Play,
  X,
  Flame,
  ArrowUpRight,
  Clock3,
  Maximize,
  Minimize,
  MapPin,
} from 'lucide-react'
import {
  moods,
  shots,
  type Panel,
  type Layout,
  type Line,
  type Ticket,
} from './types'
import { load, phase, parseLayout } from './state/market'
import { toggleAudio } from './state/sound'
import Director from './builder/Director'
import { Card, Menu, Orders, Tray } from './storefront/Food'
import '@fontsource-variable/dm-sans'
import './market.css'
const Stage = lazy(() => import('./scene/Viewport'))
document.title = 'BiteScene · Food Court'
const narrow = matchMedia('(max-width: 720px)')
function Market() {
  const [layout, setLayout] = useState(load),
    [mobile, size] = useState(narrow.matches)
  const [index, select] = useState(0),
    [shot, camera] = useState(0),
    [paused, pause] = useState(false),
    [sound, audio] = useState(false),
    [full, expand] = useState(false)
  const [panel, show] = useState<Panel>(''),
    [popup, drop] = useState(''),
    [published, publish] = useState(false)
  const [lines, cart] = useState<Line[]>([]),
    [tickets, board] = useState<Ticket[]>(() =>
      JSON.parse(sessionStorage.getItem('court.orders') || '[]'),
    ),
    [now, tick] = useState(Date.now)
  const [offset, scroll] = useState(0),
    [notice, notify] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const { stalls, mood } = layout,
    n = stalls.length,
    per = mobile ? 1 : 3,
    page = Math.floor(index / per),
    start = page * per,
    row = stalls.slice(start, start + per),
    s = stalls[index]
  const pages = Math.ceil(n / per),
    Mood = [Sunrise, Sun, Sunset, MoonStar][mood]
  const pickups = tickets.flatMap((ticket) =>
    [...new Set(ticket.lines.map((l) => l.stall.id))].map((id) => ({
      ticket,
      stall: ticket.lines.find((l) => l.stall.id === id)!.stall,
    })),
  )
  const current = pickups[Math.floor(now / 4000) % pickups.length]
  const active = current?.ticket,
    first = current?.stall
  const toggle = () => {
    toggleAudio(!sound)
    audio(!sound)
  }
  function change(next: Layout, i?: number) {
    setLayout(next)
    if (i !== undefined) select(i)
    try {
      const raw = JSON.stringify(next)
      parseLayout(raw)
      localStorage.setItem('court.layout', raw)
    } catch {
      /* keep incomplete edits in memory */
    }
  }
  function close() {
    if (panel === 'Menu' || panel === 'Orders') camera(0)
    show('')
    drop('')
  }
  function pick(i: number) {
    select(i)
    camera(1)
    show('Menu')
    drop('')
  }
  function angle(j: number) {
    camera(j)
    drop('')
    show(j === 1 ? 'Menu' : '')
  }
  function turn(d: number) {
    select(((page + d + pages) % pages) * per)
    drop('')
  }
  function builder() {
    if (!published) {
      camera(0)
      show(panel === 'Builder' ? '' : 'Builder')
      drop('')
    }
  }
  function submit(g: Line[]) {
    if (
      g.some((l) => {
        const v = stalls.find((a) => a.id === l.stall.id)
        return (
          !v ||
          v.status === 'Sold out' ||
          JSON.stringify(v) !== JSON.stringify(l.stall)
        )
      })
    ) {
      notify('A stall changed. Remove its items and add them again.')
      return
    }
    const created = Date.now()
    tick(created)
    board([
      { number: Math.floor(created / 100) % 100000, created, lines: g },
      ...tickets,
    ])
    cart(lines.filter((l) => !g.includes(l)))
    show('Orders')
  }
  useEffect(() => {
    sessionStorage.setItem('court.orders', JSON.stringify(tickets))
    if (!tickets.length) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [tickets])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    const resize = () => size(narrow.matches),
      screen = () => expand(!!document.fullscreenElement)
    narrow.addEventListener('change', resize)
    document.addEventListener('fullscreenchange', screen)
    return () => {
      narrow.removeEventListener('change', resize)
      document.removeEventListener('fullscreenchange', screen)
    }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        (e.target as HTMLElement).matches('input,textarea,select') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      if (e.key === 'Escape') close()
      if (e.key.toLowerCase() === 'e') builder()
      if (/^[1-4]$/.test(e.key)) angle(+e.key - 1)
      if (e.code === 'Space') {
        e.preventDefault()
        pause(!paused)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal()
      dialog.current?.scrollTo(0, 0)
    } else dialog.current?.close()
  }, [panel])
  const card = (i: number) => (
    <Card key={stalls[i].id} s={stalls[i]} open={() => pick(i)} />
  )
  return (
    <MotionConfig reducedMotion="user">
      <main className={paused ? 'halt' : ''} onClick={() => drop('')}>
        <header>
          <button className="brand" onClick={() => angle(0)}>
            <ClocheMark />
            Bite<span>Scene</span>
          </button>
          <nav>
            <button className="active" onClick={() => angle(0)}>
              <Compass />
              Explore
            </button>
            <button onClick={() => show('Orders')}>
              <ReceiptText />
              Orders{tickets.length > 0 && ' · ' + tickets.length}
            </button>
          </nav>
          <div className="actions">
            <button
              className="circle"
              title={sound ? 'Mute ambience' : 'Enable ambience'}
              onClick={toggle}
            >
              {sound ? <Volume2 /> : <VolumeX />}
            </button>
            <button
              className="build"
              title="Builder (E)"
              onClick={() => (published ? publish(false) : builder())}
            >
              <SlidersHorizontal />
              <span>{published ? 'Exit preview' : 'Builder'}</span>
            </button>
            <button
              className="primary"
              aria-label="My tray"
              onClick={() => show('My tray')}
            >
              <ShoppingBag />
              <span>My Tray</span>
              <b>{lines.reduce((a, l) => a + l.qty, 0)}</b>
            </button>
          </div>
        </header>
        <div className="stage">
          <Suspense fallback={<div className="loading" />}>
            <Stage
              layout={layout}
              row={row}
              shot={shot}
              focus={index - start}
              paused={paused}
              mobile={mobile}
              pick={(i) => pick(start + i)}
            />
          </Suspense>
          <div className="tools" onClick={(e) => e.stopPropagation()}>
            <div className="relative">
              <button
                className="glass"
                onClick={() => drop(popup === 'mood' ? '' : 'mood')}
              >
                <Mood className="gold" />
                {moods[mood]}
                <ChevronDown />
              </button>
              {popup === 'mood' && (
                <div className="options">
                  {moods.map((m, j) => (
                    <button
                      key={m}
                      onClick={() => {
                        change({ ...layout, mood: j })
                        drop('')
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="relative ml-auto">
              <button
                className="glass"
                title="Camera angles (1–4)"
                onClick={() => drop(popup === 'cam' ? '' : 'cam')}
              >
                <Video />
                <span>{shots[shot]}</span>
                <ChevronDown />
              </button>
              {popup === 'cam' && (
                <div className="options right-0">
                  {shots.map((m, j) => (
                    <button key={m} onClick={() => angle(j)}>
                      {j + 1} · {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              className="glass circle"
              title="Pause / orbit (Space)"
              onClick={() => pause(!paused)}
            >
              {paused ? <Play /> : <Pause />}
            </button>
            {document.fullscreenEnabled && (
              <button
                className="glass circle"
                title="Fullscreen"
                onClick={() =>
                  full
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                }
              >
                {full ? <Minimize /> : <Maximize />}
              </button>
            )}
          </div>
          {layout.promo && <div className="promo">{layout.promo}</div>}
          {shot === 0 && (
            <div className="pins">
              {row.map((v, i) => (
                <div key={v.id}>
                  <motion.button
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: 'spring' }}
                    className="pin"
                    onClick={() => pick(start + i)}
                  >
                    <div>
                      <strong>{v.name}</strong>
                      <small>
                        <i className={'dot ' + v.status} />
                        {v.status}
                        <span>·</span>
                        <Clock3 />
                        {v.minutes} min
                      </small>
                    </div>
                    <ChevronRight />
                  </motion.button>
                </div>
              ))}
            </div>
          )}
          {shot === 3 && (
            <div className="pins radar">
              {row.map((v) => {
                const order = tickets.find((t) =>
                  t.lines.some((l) => l.stall.id === v.id),
                )
                const item = order?.lines.find((l) => l.stall.id === v.id)
                return (
                  <div key={v.id}>
                    <button className="pin" onClick={() => show('Orders')}>
                      <MapPin />
                      <div>
                        <strong>Counter {v.zone}</strong>
                        <small>
                          {order && item
                            ? '#' +
                              order.number +
                              ' · ' +
                              ['Queued', 'Prepping', 'Ready'][
                                phase(order.created, item.stall.minutes, now)
                              ]
                            : v.name}
                        </small>
                      </div>
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          {pages > 1 && (
            <>
              <button
                title="Previous zone"
                className="glass arrow prev"
                onClick={() => turn(-1)}
              >
                <ChevronLeft />
              </button>
              <button
                title="Next zone"
                className="glass arrow next"
                onClick={() => turn(1)}
              >
                <ChevronRight />
              </button>
              <div className="pages">
                {Array.from({ length: pages }, (_, j) => (
                  <button
                    title={'Zone ' + (j + 1)}
                    key={j}
                    className={page === j ? 'lit' : ''}
                    onClick={() => turn(j - page)}
                  />
                ))}
              </div>
            </>
          )}
          {active && (
            <motion.button
              key={active.number + first.id}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: 1 }}
              className="ticker"
              onClick={() => show('Orders')}
            >
              #{active.number} · {first.name} ·{' '}
              {
                ['Queued', 'Prepping', 'Ready at Counter ' + first.zone][
                  phase(active.created, first.minutes, now)
                ]
              }
            </motion.button>
          )}
        </div>
        <footer>
          <div className="heading">
            <Flame />
            <h1>Featured bites</h1>
            <button className="all" onClick={() => show('All stalls')}>
              All stalls <ArrowUpRight />
            </button>
            <button
              className="circle"
              title="Previous dishes"
              onClick={() => scroll((offset + n - 1) % n)}
            >
              <ChevronLeft />
            </button>
            <button
              className="circle"
              title="Next dishes"
              onClick={() => scroll((offset + 1) % n)}
            >
              <ChevronRight />
            </button>
          </div>
          <motion.div
            key={offset}
            initial={{ opacity: 0.6, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="rail"
          >
            {Array.from({ length: Math.min(n, 4) }, (_, i) =>
              card((offset + i) % n),
            )}
          </motion.div>
        </footer>
        <dialog
          ref={dialog}
          aria-label={panel}
          onCancel={close}
          onClick={(e) => {
            if (e.target === dialog.current) close()
          }}
        >
          <AnimatePresence mode="wait">
            {panel && (
              <motion.div
                className="sheet"
                key={panel + (panel === 'Menu' ? index : '')}
                initial={{ opacity: 0, x: 36 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ type: 'spring', damping: 28, stiffness: 290 }}
              >
                <div className="title">
                  <Utensils />
                  <h2>{panel === 'Menu' ? 'Stall menu' : panel}</h2>
                  <button
                    className="circle ml-auto"
                    title="Close"
                    onClick={close}
                  >
                    <X />
                  </button>
                </div>
                {notice && <p role="alert">{notice}</p>}
                {panel === 'Builder' && (
                  <Director
                    initial={index}
                    layout={layout}
                    change={change}
                    publish={() => {
                      publish(true)
                      close()
                    }}
                    sound={sound}
                    toggle={toggle}
                  />
                )}
                {panel === 'All stalls' && (
                  <div className="grid gap-3">
                    {stalls.map((_, i) => card(i))}
                  </div>
                )}
                {panel === 'Menu' && (
                  <Menu
                    s={s}
                    add={(l) => {
                      cart([...lines, l])
                      camera(0)
                      show('My tray')
                    }}
                  />
                )}
                {panel === 'My tray' && (
                  <Tray
                    lines={lines}
                    submit={submit}
                    remove={(l) => cart(lines.filter((a) => a !== l))}
                    browse={() => show('All stalls')}
                  />
                )}
                {panel === 'Orders' && (
                  <Orders
                    tickets={tickets}
                    now={now}
                    done={(id) => board(tickets.filter((t) => t.number !== id))}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </dialog>
      </main>
    </MotionConfig>
  )
}
createRoot(document.getElementById('root')!).render(<Market />)
