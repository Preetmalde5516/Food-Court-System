import React, { useState } from 'react'
import Header from '../shared/Header'
import { useAction } from '../shared/useAction'
import { api } from '../shared/api'
import { ChefHat, BookOpen, History, ChartColumn, Bell, X } from 'lucide-react'
import { useKitchenNotice } from './orders/useKitchenNotice'
import Sales from './sales/Sales'
import Access from './Access'
import Kitchen from './orders/Kitchen'
import Editor from './menu/Editor'
import './owner.css'

export default function Owner() {
  const [session, setSession] = useState(null),
    [tab, setTab] = useState('Kitchen')
  const { error, setError, busy, run } = useAction((e) => {
    if (e.status === 401) logout()
  })
  const stall = session?.stall
  const active = stall?.stall_id
  function logout() {
    setSession(null)
    setTab('Kitchen')
    setError('')
  }
  function onExpiry() {
    logout()
    setError('Session expired. Sign in again.')
  }

  const request = (path, method, body, token = session?.token) =>
    api('owner/' + path, method, body, { Authorization: 'Bearer ' + token })
  const kitchen = useKitchenNotice(stall?.stall_id, tab, request, onExpiry)
  const counts = kitchen.counts
  const login = (token) =>
    run(async () => {
      const { stalls } = await request('menu', 'GET', null, token)
      if (stalls.length !== 1)
        throw Error('A single assigned stall is required.')
      await request('orders', 'GET', null, token)
      setSession({ token, stall: stalls[0] })
    })
  const save = (path, method, body, done) =>
    run(async () => {
      await request('stalls/' + active + '/' + path, method, body)
      const { stalls } = await request('menu')
      if (stalls.length !== 1 || stalls[0].stall_id !== active) return logout()
      setSession({ ...session, stall: stalls[0] })
      done?.()
    })
  return (
    <div className="owner">
      <Header
        links={
          session && [
            ['Kitchen', ChefHat, counts?.total],
            ['Menu', BookOpen],
            ['History', History],
            ['Sales', ChartColumn],
          ]
        }
        active={tab}
        onSelect={(name) => {
          setTab(name)
          setError('')
        }}
        busy={busy}
        error={error}
        onDismiss={() => setError('')}
        exitLabel="Sign out"
        onExit={logout}
      />
      {kitchen.visible && counts?.total > 0 && (
        <aside className="kitchen-notice" aria-label="Kitchen notification">
          <Bell aria-hidden="true" />
          <div role="status" aria-live="polite">
            <strong>
              {counts.total} {counts.total === 1 ? 'order' : 'orders'} in
              kitchen
            </strong>
            <small>
              {counts.active} active · {counts.pending} awaiting payment
            </small>
          </div>
          <button
            aria-label="Dismiss kitchen notification"
            onClick={kitchen.dismiss}
          >
            <X />
          </button>
        </aside>
      )}
      {!stall ? (
        <Access {...{ run, login, busy }} />
      ) : (
        <main
          className={'wrap workspace' + (tab === 'Kitchen' ? ' kitchen' : '')}
        >
          <div className="row stall-head">
            <div>
              <div className="kicker">Stall workspace</div>
              <h1>{stall.stall_name}</h1>
            </div>
            <span className="badge">
              {stall.accepting_orders ? '● Open' : 'Closed'}
            </span>
          </div>
          {tab === 'Menu' ? (
            <Editor key={active} {...{ stall, save, busy }} />
          ) : tab === 'Sales' ? (
            <Sales key={active} {...{ stall, request, onExpiry }} />
          ) : (
            <Kitchen
              key={active + tab}
              {...{ request, run, busy, stall }}
              history={tab === 'History'}
              onQueue={kitchen.update}
              onExpiry={onExpiry}
            />
          )}
        </main>
      )}
    </div>
  )
}
