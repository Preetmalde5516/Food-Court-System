import React, { useEffect, useState } from 'react'
import {
  Bell,
  LogOut,
  ReceiptText,
  ShoppingBag,
  ConciergeBell,
  Utensils,
  RefreshCw,
} from 'lucide-react'
import { api, money } from './api'
import Entry from './Entry'
import Menu from './ordering/Menu'
import Cart from './ordering/Cart'
import Orders from './ordering/Orders'

const qr = new URLSearchParams(location.search).get('qr') || __DEMO_QR__
const current = 'visits/current'
export default function Customer() {
  const [visit, setVisit] = useState(),
    [context, setContext] = useState(),
    [page, setPage] = useState('Menu')
  const [menu, setMenu] = useState([]),
    [cart, setCart] = useState({ stalls: [] }),
    [orders, setOrders] = useState([]),
    [feed, setFeed] = useState({ notifications: [] })
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true)
  function reset() {
    setVisit(null)
    setMenu([])
    setCart({ stalls: [] })
    setOrders([])
    setFeed({ notifications: [] })
    setPage('Menu')
    sessionStorage.removeItem('checkoutKey')
  }
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      if (e.status === 401) {
        reset()
        if (qr)
          setContext(
            await api('visits/qr/' + encodeURIComponent(qr)).catch(() => null),
          )
      }
      setError(e.message)
      if (e.status === 409) await refreshMenu().catch(() => {})
    } finally {
      setBusy(false)
      setLoading(false)
    }
  }
  async function refreshMenu() {
    const [items, basket] = await Promise.all([api('menu'), api('cart')])
    setMenu(items)
    setCart(basket)
  }
  async function load() {
    const existing = await api(current).catch((e) => {
      if (e.status !== 401) throw e
    })
    if (existing && (!qr || localStorage.getItem('courtQR') === qr)) {
      setVisit(existing)
      await refreshMenu()
    } else if (qr) setContext(await api('visits/qr/' + encodeURIComponent(qr)))
  }
  useEffect(() => {
    run(load)
  }, [])
  useEffect(() => {
    if (!visit) return
    let stopped = false,
      timer
    async function poll() {
      try {
        const [history, inbox] = await Promise.all([
          api('orders'),
          api('notifications'),
        ])
        if (!stopped) {
          setOrders(history.orders)
          setFeed(inbox)
        }
      } catch (e) {
        if (!stopped) {
          if (e.status === 401) reset()
          setError(e.message)
        }
      }
      if (!stopped) timer = setTimeout(poll, 10000)
    }
    poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [visit, page])
  const count = cart.stalls
    .flatMap((s) => s.items)
    .reduce((n, i) => n + i.quantity, 0)
  const change = (item, quantity) =>
    run(async () => {
      const body = quantity
        ? {
            quantity,
            price_minor: item.current_minor ?? item.price_minor,
            currency: visit.currency,
          }
        : undefined
      setCart(
        await api(
          'cart/items/' + item.item_id,
          quantity ? 'PUT' : 'DELETE',
          body,
        ),
      )
      sessionStorage.removeItem('checkoutKey')
    })
  const checkout = () =>
    run(async () => {
      const key = sessionStorage.getItem('checkoutKey') || crypto.randomUUID()
      sessionStorage.setItem('checkoutKey', key)
      const receipt = await api('cart/checkout', 'POST', null, {
        'Idempotency-Key': key,
      })
      sessionStorage.removeItem('checkoutKey')
      setCart({ stalls: [] })
      setOrders(receipt.orders)
      setPage('Orders')
    })
  const open = (p) => {
    setPage(p)
    setError('')
    if (['Cart', 'Menu'].includes(p)) run(refreshMenu)
  }
  const links = [
    ['Menu', Utensils],
    ['Orders', ReceiptText],
    ['Alerts', Bell, feed.unread],
    ['Cart', ShoppingBag, count],
  ]
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <ConciergeBell />
            Food Court
          </div>
          {visit && (
            <>
              <nav>
                {links.map(([p, Icon, n]) => (
                  <button
                    key={p}
                    disabled={busy}
                    aria-current={page === p ? 'page' : undefined}
                    onClick={() => open(p)}
                  >
                    <Icon />
                    {p}
                    {n > 0 && <b>{n}</b>}
                  </button>
                ))}
              </nav>
              <button
                disabled={busy}
                title="End visit"
                aria-label="End visit"
                onClick={() =>
                  confirm(
                    'End this visit? You will lose access to your cart and orders on this device.',
                  ) &&
                  run(async () => {
                    await api(current, 'DELETE')
                    reset()
                    if (qr)
                      setContext(
                        await api('visits/qr/' + encodeURIComponent(qr)),
                      )
                  })
                }
              >
                <LogOut />
              </button>
            </>
          )}
        </div>
      </header>
      {error && (
        <div className="wrap alert" role="alert">
          {error}
          <button onClick={() => location.reload()}>
            <RefreshCw />
            Reload
          </button>
        </div>
      )}
      {loading ? (
        <p className="wrap">Opening food court…</p>
      ) : !visit ? (
        <Entry
          context={context}
          qr={qr}
          busy={busy}
          start={(body) =>
            run(async () => {
              await api('visits', 'POST', body)
              localStorage.setItem('courtQR', qr)
              reset()
              await load()
            })
          }
        />
      ) : (
        <main className="wrap content">
          <div className="kicker">
            {visit.court_name} · {visit.customer_name}
          </div>
          {page === 'Menu' && <Menu {...{ menu, change, cart, busy }} />}
          {page === 'Cart' && (
            <Cart
              {...{ cart, change, checkout, busy, open }}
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
              {...{ orders, run, busy, open }}
              refresh={async () => setOrders((await api('orders')).orders)}
            />
          )}
          {page === 'Alerts' && (
            <>
              <h1>Pickup alerts</h1>
              {!feed.notifications.length && (
                <p>When a stall marks your order ready, you’ll see it here.</p>
              )}
              {feed.notifications.map((n) => (
                <article key={n.pickup_reference}>
                  <h3>{n.stall_name}</h3>
                  <p>{n.message}</p>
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
                      Mark as read
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
          {page === 'Menu' && count > 0 && (
            <button
              className="primary floating"
              disabled={busy}
              onClick={() => open('Cart')}
            >
              <ShoppingBag /> View cart · {count}{' '}
              <span>{money(cart.total_minor, cart.currency)}</span>
            </button>
          )}
        </main>
      )}
    </>
  )
}
