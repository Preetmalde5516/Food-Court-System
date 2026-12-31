import React, { useState } from 'react'
import { ArrowRight, Store } from 'lucide-react'
import { api } from '../shared/api'
import Secret from '../shared/Secret'

export default function Access({ run, login, busy }) {
  const [claimed, setClaimed] = useState(null)
  const [invite, setInvite] = useState(false)
  const changing = invite === 'change'
  function submit(e) {
    e.preventDefault()
    const value = new FormData(e.currentTarget).get('access').trim()
    if (!invite) return login(value)
    if (changing !== value.startsWith('change_')) {
      return run(async () => {
        throw Error(
          changing
            ? 'Enter your key change code.'
            : 'Use Change lost key for a key change code.',
        )
      })
    }
    run(async () =>
      setClaimed(await api('owner/claim', 'POST', { invitation: value })),
    )
  }
  return (
    <main className="login">
      <Store />
      <div className="kicker">Stall workspace</div>
      <h1>
        {changing
          ? 'Change owner key'
          : invite
            ? 'Claim your stall'
            : 'Owner access'}
      </h1>
      {claimed ? (
        <Secret
          title={claimed.stall}
          label="Private owner key"
          value={claimed.key}
          onDone={() => login(claimed.key)}
        >
          Save this key in your password manager now. It won’t be shown again.
          Use it to sign in, and don’t share it with the court admin.
        </Secret>
      ) : (
        <>
          <form key={String(invite)} onSubmit={submit}>
            <label>
              {changing
                ? 'Key change code'
                : invite
                  ? 'Invitation code'
                  : 'Owner key or signed token'}
              <input
                name="access"
                type="password"
                required
                autoComplete="off"
              />
            </label>
            <button className="primary full" disabled={busy}>
              {changing
                ? 'Get new key'
                : invite
                  ? 'Claim stall'
                  : 'Open workspace'}{' '}
              <ArrowRight />
            </button>
          </form>
          <button
            className="full"
            disabled={busy}
            onClick={() => setInvite(!invite)}
          >
            {invite ? 'Back to sign in' : 'Use invitation code'}
          </button>
          {!invite && (
            <button
              className="full"
              disabled={busy}
              onClick={() => setInvite('change')}
            >
              Change lost key
            </button>
          )}
        </>
      )}
    </main>
  )
}
