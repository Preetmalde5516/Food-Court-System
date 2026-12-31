import React, { useState } from 'react'
import {
  Building2,
  Plus,
  RefreshCw,
  Store,
  LogOut,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react'
import { api } from '../shared/api'
import { useAction } from '../shared/useAction'
import Secret from '../shared/Secret'
import './admin.css'

const statuses = {
  vacant: 'No owner',
  invited: 'Invitation pending',
  assigned: 'Owner assigned',
  suspended: 'Access suspended',
  removed: 'Removed',
}
const actions = {
  vacant: [['invite', 'Create invitation']],
  invited: [
    ['invite', 'Replace invitation'],
    ['cancel', 'Cancel invitation'],
  ],
  assigned: [
    ['change-key', 'Change owner key'],
    ['suspend', 'Suspend access'],
  ],
  suspended: [['resume', 'Restore access']],
  removed: [['restore', 'Restore stall']],
}
export default function Admin() {
  const [key, setKey] = useState('')
  const [court, setCourt] = useState(null)
  const [invite, setInvite] = useState(null)
  const [removed, setRemoved] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const { run, busy, error, setError } = useAction((e) => {
    if (e.status === 401) logout()
  })
  function logout() {
    setCourt(null)
    setKey('')
    setInvite(null)
    setRemoved(false)
    setRenaming(false)
    setError('')
  }
  function request(path, method = 'GET', body, credential = key) {
    return api('admin/' + path, method, body, {
      Authorization: 'Bearer ' + credential,
    })
  }
  function login(credential) {
    run(async () => {
      const data = await request('court', 'GET', null, credential)
      setKey(credential)
      setCourt(data)
    })
  }
  function save(e, rename) {
    e.preventDefault()
    const form = e.currentTarget
    const name = new FormData(form).get('name').trim()
    run(async () => {
      setCourt(
        await request(rename ? 'court' : 'stalls', rename ? 'PATCH' : 'POST', {
          name,
        }),
      )
      if (rename) setRenaming(false)
      else {
        form.reset()
        setRemoved(false)
      }
    })
  }
  function update(stall, action) {
    const warnings = {
      'change-key':
        'Create a private key-change code for ' +
        stall.name +
        '? Only give it to the verified owner. Their current key works until the code is used. No stall data will change.',
      remove:
        'Remove this stall? It will close, owner access will stop, and any active invitation will be cancelled. Existing orders are preserved.',
      suspend:
        'Suspend this owner and close the stall? They will not be able to manage any pending pickups.',
      invite: 'Replace the current invitation? The old code will stop working.',
    }
    if (
      warnings[action] &&
      (action !== 'invite' || stall.access === 'invited') &&
      !confirm(warnings[action])
    )
      return
    run(async () => {
      const { invitation, change_code, ...data } = await request(
        'stalls/' + stall.id + '/' + action,
        'POST',
      )
      setCourt(data)
      setInvite(
        change_code
          ? { name: stall.name, code: change_code, stall }
          : invitation
            ? { name: stall.name, code: invitation }
            : null,
      )
      if (action === 'restore') setRemoved(false)
    })
  }
  const visible = court?.stalls.filter(
    (s) => (s.access === 'removed') === removed,
  )
  return (
    <div className="owner admin">
      <header>
        <div className="wrap bar">
          <div className="brand">
            <Building2 />
            Court admin
          </div>
          {court && (
            <button onClick={logout} disabled={busy}>
              <LogOut /> Sign out
            </button>
          )}
        </div>
      </header>
      {error && (
        <div role="alert" className="wrap alert">
          {error}
          <button onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      {!court ? (
        <main className="login">
          <ShieldCheck />
          <div className="kicker">Super admin</div>
          <h1>Court access</h1>
          <p>Manage your court’s name, stall slots and owner access.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              login(new FormData(e.currentTarget).get('key').trim())
            }}
          >
            <label>
              Admin key
              <input name="key" required type="password" autoComplete="off" />
            </label>
            <button disabled={busy} className="primary full">
              Manage court <ArrowRight />
            </button>
          </form>
        </main>
      ) : (
        <main className="wrap workspace">
          <h2>Food Court Settings</h2>
          <label>
            Dietary policy
            <select
              disabled={busy}
              value={court.diet || ''}
              onChange={(e) => {
                const diet = e.target.value
                run(async () =>
                  setCourt(await request('court', 'PATCH', { diet })),
                )
              }}
            >
              <option disabled value="">
                Classify all dishes before enabling
              </option>
              <option value="veg">100% Vegetarian</option>
              <option value="mixed">Vegetarian and Non-Vegetarian</option>
            </select>
          </label>
          {renaming ? (
            <form className="row edit-name" onSubmit={(e) => save(e, true)}>
              <input
                name="name"
                aria-label="Court name"
                required
                maxLength={100}
                defaultValue={court.name}
                autoFocus
              />
              <button disabled={busy} className="primary">
                Save name
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setRenaming(false)}
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="row court-title">
              <h1>{court.name}</h1>
              <button
                disabled={busy}
                className="outline"
                onClick={() => setRenaming(true)}
              >
                Rename court
              </button>
            </div>
          )}
          <form className="add-slot" onSubmit={(e) => save(e, false)}>
            <label htmlFor="slot-name">New stall slot</label>
            <input
              id="slot-name"
              placeholder="Stall name"
              name="name"
              required
              maxLength={100}
            />
            <button className="primary" disabled={busy}>
              <Plus />
              Add stall
            </button>
          </form>
          {invite?.stall ? (
            <Secret
              title={'Change owner key · ' + invite.name}
              label="Key change code"
              value={invite.code}
              onDone={() => setInvite(null)}
            >
              Give this code only to the verified owner. In Owner access, choose
              Change lost key and enter it within 30 minutes. The old key stops
              working only when the new one is issued. All stall data stays
              intact.
              <button
                type="button"
                disabled={busy}
                onClick={() => update(invite.stall, 'cancel-change')}
              >
                Cancel key change
              </button>
            </Secret>
          ) : (
            invite && (
              <Secret
                title={'Invite the owner of ' + invite.name}
                value={invite.code}
                label="Invitation code"
                onDone={() => setInvite(null)}
              >
                Send this one-time code privately. The owner has 24 hours to
                enter it at {location.origin}/owner to create their own private
                key.
              </Secret>
            )
          )}
          <div className="row switcher">
            <div>
              <button aria-pressed={!removed} onClick={() => setRemoved(false)}>
                Stalls
              </button>
              <button aria-pressed={removed} onClick={() => setRemoved(true)}>
                Removed
              </button>
            </div>
            <button
              aria-label="Refresh stalls"
              disabled={busy}
              onClick={() => run(async () => setCourt(await request('court')))}
            >
              <RefreshCw />
            </button>
          </div>
          {!visible.length && (
            <p>
              {removed ? 'No removed stalls.' : 'Add a stall to get started.'}
            </p>
          )}
          {visible.map((s) => (
            <article className="slot" key={s.id}>
              <div className="row">
                <Store />
                <div>
                  <h3>{s.name}</h3>
                  <small>
                    {statuses[s.access]} · {s.open ? 'Open' : 'Closed'}
                  </small>
                </div>
              </div>
              <div className="slot-actions">
                {s.access === 'assigned' && (
                  <button
                    disabled={busy}
                    className="outline"
                    onClick={() => update(s, s.open ? 'close' : 'open')}
                  >
                    {s.open ? 'Close stall' : 'Open stall'}
                  </button>
                )}
                {actions[s.access].map(([action, label], index) => (
                  <button
                    disabled={busy}
                    className={
                      !index && s.access !== 'assigned' ? 'primary' : ''
                    }
                    key={action}
                    onClick={() => update(s, action)}
                  >
                    {label}
                  </button>
                ))}
                {!removed && (
                  <button
                    disabled={busy}
                    className="remove"
                    onClick={() => update(s, 'remove')}
                  >
                    Remove
                  </button>
                )}
              </div>
            </article>
          ))}
        </main>
      )}
    </div>
  )
}
