import { t, language, selectLanguage } from './messages'
import React, { useEffect, useState } from 'react'
import Header from '../shared/Header'
import { useAction } from '../shared/useAction'
import { api } from '../shared/api'
import { Bell, ReceiptText, ShoppingBag, Store } from 'lucide-react'
import { money } from '../shared/money'
import Entry from './Entry'
import Stalls from './Stalls'
import Menu from './ordering/Menu'
import { hasInvite } from './ordering/Group'
import Cart from './ordering/Cart'
import Orders from './ordering/Orders'

const qr = new URLSearchParams(location.search).get('qr') || __DEMO_QR__
const current = 'visits/current'
export default function Customer() {
  const [vibrate, enable] = useState(false)
  const notified = React.useRef(new Set())
  const [locale, switchTo] = useState(language)
  const [group, setGroup] = useState(null)
  const [stalls, setStalls] = useState([])
  const [selected, setSelected] = useState('')
  const [visit, setVisit] = useState(),
    [page, setPage] = useState('Stalls')
  const [menu, setMenu] = useState([]),
    [cart, setCart] = useState({ stalls: [] }),
    [orders, setOrders] = useState([]),
    [feed, setFeed] = useState({ notifications: [] })
  const [loading, setLoading] = useState(true)
  const { busy, error, setError, run } = useAction(
    async (e) => {
      if (e.status === 401) reset()
      if (e.status === 409) await refreshMenu(true).catch(() => {})
    },
    () => setLoading(false),
  )
  function reset(stall = '') {
    setSelected(stall)
    setGroup(null)
    setStalls([])
    setVisit(null)
    setMenu([])
    setCart({ stalls: [] })
    setOrders([])
    setFeed({ notifications: [] })
    setPage('Stalls')
    sessionStorage.removeItem('checkoutKey')
  }

  async function refreshMenu(refreshSelected = false) {
    const [directory, basket] = await Promise.all([api('stalls'), api('cart')])
    setStalls(directory)
    if (
      refreshSelected &&
      selected &&
      directory.some((s) => s.stall_id === selected)
    ) {
      setMenu(await api('menu?stall_id=' + selected))
    }
    if (selected && !directory.some((s) => s.stall_id === selected))
      setSelected('')
    setCart(basket)
    setGroup(await api('group'))
  }
  async function load() {
    let existing = await api(current).catch((e) => {
      if (e.status !== 401) throw e
    })
    if (qr && (!existing || localStorage.getItem('courtQR') !== qr)) {
      await api('visits', 'POST', { qr_id: qr })
      localStorage.setItem('courtQR', qr)
      sessionStorage.removeItem('checkoutKey')
      existing = await api(current)
    }
    if (existing) {
      setVisit(existing)
      if (hasInvite()) setPage('Cart')
      await refreshMenu()
    }
  }
  useEffect(() => {
    run(load)
  }, [])
  useEffect(() => {
    if (!visit) return
    let stopped = false,
      timer,
      running = false,
      again = false,
      live = false
    const events =
      typeof EventSource === 'function' ? new EventSource('/api/events') : null
    if (events) {
      events.onmessage = () => {
        live = true
        poll()
      }
      events.onerror = () => {
        live = false
        poll()
      }
      events.addEventListener('expired', () => {
        events.close()
        reset()
      })
    }
    async function poll() {
      if (stopped) return
      if (running) {
        again = true
        return
      }
      running = true
      clearTimeout(timer)
      try {
        const [history, inbox] = await Promise.all([
          api('orders'),
          api('notifications'),
        ])
        if (!stopped) {
          setOrders(history.orders)
          setFeed(inbox)
          for (const n of inbox.notifications) {
            if (
              vibrate &&
              !n.read_at &&
              !notified.current.has(n.pickup_reference)
            )
              navigator.vibrate?.(200)
            notified.current.add(n.pickup_reference)
          }
          const directory = await api('stalls')
          if (!stopped)
            setStalls((previous) =>
              directory.map((s) => ({
                ...s,
                service:
                  previous.find((x) => x.stall_id === s.stall_id)?.service ??
                  s.service,
              })),
            )
        }
      } catch (e) {
        if (!stopped) {
          if (e.status === 401) reset()
          setError(e.message)
        }
      }
      running = false
      if (!stopped) timer = setTimeout(poll, again ? 0 : live ? 45000 : 10000)
      again = false
    }
    poll()
    return () => {
      events?.close()
      stopped = true
      clearTimeout(timer)
    }
  }, [visit, page, vibrate])
  const count = cart.stalls
    .flatMap((s) => s.items)
    .reduce((n, i) => n + i.quantity, 0)
  const change = (item, quantity) =>
    run(async () => {
      if (item.adding) {
        const existing = cart.stalls
          .flatMap((s) => s.items)
          .find(
            (line) =>
              line.item_id === item.item_id &&
              line.preparation === item.preparation &&
              line.note === item.note.trim() &&
              line.selections.length === item.selections.length &&
              line.selections.every((a) =>
                item.selections.some(
                  (b) =>
                    a.name === b.name &&
                    a.group === b.group &&
                    a.price === b.price,
                ),
              ),
          )
        if (existing) quantity += existing.quantity
      }
      const body = quantity
        ? {
            quantity,
            selections: item.selections,
            note: item.note,
            price_minor: item.current_minor ?? item.price_minor,
            currency: visit.currency,
          }
        : undefined
      setCart(
        await api(
          'cart/items/' +
            item.item_id +
            '?preparation=' +
            encodeURIComponent(item.preparation || '') +
            (item.line_id ? '&line=' + item.line_id : ''),
          quantity ? 'PUT' : 'DELETE',
          body,
        ),
      )
      sessionStorage.removeItem('checkoutKey')
    })
  const choose = (stall, choice, showMenu = true) =>
    run(async () => {
      await api('stalls/' + stall.stall_id + '/service', 'PUT', { choice })
      setStalls((list) =>
        list.map((s) =>
          s.stall_id === stall.stall_id ? { ...s, service: choice } : s,
        ),
      )
      if (showMenu) {
        const items = await api('menu?stall_id=' + stall.stall_id)
        if (!items.length) {
          await refreshMenu()
          throw new Error('This stall is no longer serving.')
        }
        setMenu(items)
        setSelected(stall.stall_id)
        window.scrollTo(0, 0)
      }
    })
  const checkout = (contact) =>
    run(async () => {
      const key = sessionStorage.getItem('checkoutKey') || crypto.randomUUID()
      sessionStorage.setItem('checkoutKey', key)
      const receipt = await api('cart/checkout', 'POST', contact, {
        'Idempotency-Key': key,
      })
      sessionStorage.removeItem('checkoutKey')
      setCart({ stalls: [] })
      setVisit((v) => ({ ...v, customer_name: contact.name.trim() }))
      setGroup(null)
      setOrders(receipt.orders)
      setPage('Orders')
    })
  const open = (p) => {
    setSelected('')
    setPage(p)
    window.scrollTo(0, 0)
    setError('')
    if (['Cart', 'Stalls'].includes(p)) run(refreshMenu)
  }
  const links = [
    ['Stalls', Store],
    ['Orders', ReceiptText],
    ['Alerts', Bell, feed.unread],
    ['Cart', ShoppingBag, count],
  ]
  const activeStall = stalls.find((s) => s.stall_id === selected)
  return (
    <>
      <Header
        title={visit?.court_name}
        links={visit && links}
        active={page}
        onSelect={open}
        busy={busy}
        error={t(error)}
        onDismiss={() => setError('')}
        exitLabel="End visit"
        onExit={() => {
          if (
            confirm(
              t(
                'End this visit? You will lose access to your cart and orders on this device.',
              ),
            )
          )
            run(async () => {
              await api(current, 'DELETE')
              reset()
              localStorage.removeItem('courtQR')
            })
        }}
      />
      <div className="wrap">
        <select
          style={{ width: 'auto' }}
          aria-label="Language"
          value={locale}
          onChange={(e) => {
            selectLanguage(e.target.value)
            switchTo(language)
          }}
        >
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
          <option value="gu">ગુજરાતી</option>
        </select>
      </div>
      {loading ? (
        <p className="wrap">{t('Opening food court…')}</p>
      ) : !visit ? (
        <Entry restart={qr ? () => run(load) : null} busy={busy} />
      ) : (
        <main className="wrap content">
          {page !== 'Stalls' && visit.customer_name && (
            <div className="kicker">{visit.customer_name}</div>
          )}
          {page === 'Stalls' && !activeStall && (
            <Stalls
              stalls={stalls}
              location={visit.location_label}
              choose={choose}
              busy={busy}
            />
          )}
          {page === 'Stalls' && activeStall && (
            <Menu
              key={activeStall.stall_id}
              back={() => open('Stalls')}
              stall={activeStall}
              {...{ change, cart, busy }}
              menu={menu.map((i) => ({
                ...i,
                item_name: i.translations?.[language]?.name || i.item_name,
                description:
                  i.translations?.[language]?.description || i.description,
              }))}
            />
          )}
          {page === 'Cart' && (
            <Cart
              {...{
                cart,
                change,
                checkout,
                busy,
                open,
                stalls,
                choose,
                group,
                run,
              }}
              qr={qr || localStorage.getItem('courtQR')}
              refresh={() => refreshMenu(true)}
              clear={() =>
                run(async () => {
                  setCart(await api('cart', 'DELETE'))
                  sessionStorage.removeItem('checkoutKey')
                })
              }
            />
          )}
          {page === 'Orders' && (
            <Orders
              court={visit.court_name}
              {...{ orders, run, busy, open }}
              refresh={async () => setOrders((await api('orders')).orders)}
            />
          )}
          {page === 'Alerts' && (
            <>
              {navigator.vibrate && (
                <label>
                  <input
                    type="checkbox"
                    checked={vibrate}
                    onChange={(e) => enable(e.target.checked)}
                  />
                  {t('Ready alerts')}
                </label>
              )}
              <h1> {t('Pickup alerts')} </h1>
              {!feed.notifications.length && (
                <p>
                  {' '}
                  {t(
                    'When a stall marks your order ready, you’ll see it here.',
                  )}{' '}
                </p>
              )}
              {feed.notifications.map((n) => (
                <article key={n.pickup_reference}>
                  <h3>{n.stall_name}</h3>
                  <p>
                    {language === 'en'
                      ? n.message
                      : n.token +
                        ' · ' +
                        t(n.stage) +
                        ' · ' +
                        n.pickup_reference}
                  </p>
                  {!n.read_at && (
                    <button
                      className="outline"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api(
                            'notifications/' + n.pickup_reference + '/read',
                            'POST',
                          )
                          setFeed(await api('notifications'))
                        })
                      }
                    >
                      {' '}
                      {t('Mark as read')}{' '}
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
          {page === 'Stalls' && count > 0 && (
            <button
              className="primary floating"
              disabled={busy}
              onClick={() => open('Cart')}
            >
              <ShoppingBag /> {t('View cart')} · {count}{' '}
              <span>{money(cart.total_minor, cart.currency)}</span>
            </button>
          )}
        </main>
      )}
    </>
  )
}
