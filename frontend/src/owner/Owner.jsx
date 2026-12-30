import React, { useState } from 'react'
import Header from '../shared/Header'
import { useAction } from '../shared/useAction'
import { api } from '../shared/api'
import { ChefHat, BookOpen, History, Store, ArrowRight } from 'lucide-react'
import Kitchen from './orders/Kitchen'
import Editor from './menu/Editor'
import './owner.css'

export default function Owner() {
  const [session, setSession] = useState(null),
    [active, setActive] = useState(''),
    [tab, setTab] = useState('Kitchen')
  const { error, setError, busy, run } = useAction((e) => {
    if (e.status === 401) logout()
  })
  const stall = session?.stalls.find((s) => s.stall_id === active)
  function logout() {
    setSession(null)
    setActive('')
    setTab('Kitchen')
    setError('')
  }

  const request = (path, method, body, token = session?.token) =>
    api('owner/' + path, method, body, { Authorization: 'Bearer ' + token })
  const login = (token, demo) =>
    run(async () => {
      if (demo) {
        const res = await fetch('/__demo/owner/' + demo, { method: 'POST' })
        if (!res.ok) throw Error('Demo unavailable')
        token = await res.text()
      }
      const { stalls } = await request('menu', 'GET', null, token)
      if (!stalls.length) throw Error('No stalls assigned to this account.')
      await request('orders', 'GET', null, token)
      setSession({ token, stalls })
      setActive(stalls[0].stall_id)
    })
  const save = (path, method, body, done) =>
    run(async () => {
      await request('stalls/' + active + '/' + path, method, body)
      const { stalls } = await request('menu')
      setSession({ ...session, stalls })
      done?.()
    })
  return (
    <div className="owner">
      <Header
        links={
          session && [
            ['Kitchen', ChefHat],
            ['Menu', BookOpen],
            ['History', History],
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
      {!stall ? (
        <main className="login">
          <Store />
          <div className="kicker">Stall workspace</div>
          <h1>Owner access</h1>
          {__DEMO_QR__ ? (
            <>
              <p>Choose a sample stall to manage its menu and orders.</p>
              <button
                disabled={busy}
                className="primary full"
                onClick={() => login(null, 'dosa')}
              >
                Chula Dosa <ArrowRight />
              </button>
              <button
                disabled={busy}
                className="outline full"
                onClick={() => login(null, 'bar')}
              >
                Mocktail Bar <ArrowRight />
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                login(new FormData(e.currentTarget).get('token').trim())
              }}
            >
              <p>Enter your signed access token for menu and kitchen access.</p>
              <label>
                Owner token
                <input
                  required
                  type="password"
                  autoComplete="off"
                  name="token"
                />
              </label>
              <button className="primary full" disabled={busy}>
                Open workspace <ArrowRight />
              </button>
            </form>
          )}
          <a href="/">Customer ordering</a>
        </main>
      ) : (
        <main className="wrap workspace">
          <div className="row stall-head">
            <div>
              <div className="kicker">Stall workspace</div>
              <h1>{stall.stall_name}</h1>
            </div>
            {session.stalls.length > 1 ? (
              <select
                aria-label="Switch stall"
                value={active}
                disabled={busy}
                onChange={(e) => {
                  setActive(e.target.value)
                  setError('')
                }}
              >
                {session.stalls.map((s) => (
                  <option key={s.stall_id} value={s.stall_id}>
                    {s.stall_name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="badge">
                {stall.accepting_orders ? '● Open' : 'Closed'}
              </span>
            )}
          </div>
          {tab === 'Menu' ? (
            <Editor key={active} {...{ stall, save, busy }} />
          ) : (
            <Kitchen
              key={active + tab}
              {...{ request, run, busy, stall }}
              history={tab === 'History'}
              onExpiry={() => {
                logout()
                setError('Session expired. Sign in again.')
              }}
            />
          )}
        </main>
      )}
    </div>
  )
}
