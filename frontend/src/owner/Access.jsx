import React, { useState } from 'react'
import { ArrowRight, Store } from 'lucide-react'
import { api } from '../shared/api'
import Secret from '../shared/Secret'

export default function Access({ run, login, busy }) {
  const [claimed, setClaimed] = useState(null)
  const [invite, setInvite] = useState(false)
  function submit(e) {
    e.preventDefault()
    const value = new FormData(e.currentTarget).get('access').trim()
    if (!invite) return login(value)
    run(async () =>
      setClaimed(await api('owner/claim', 'POST', { invitation: value })),
    )
  }
  return (
    <main className="login">
      <Store />
      <div className="kicker">Stall workspace</div>
      <h1>{invite ? 'Claim your stall' : 'Owner access'}</h1>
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
          {__DEMO_QR__ && !invite && (
            <>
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
          )}
          <form key={String(invite)} onSubmit={submit}>
            <label>
              {invite ? 'Invitation code' : 'Owner key or signed token'}
              <input
                name="access"
                type="password"
                required
                autoComplete="off"
              />
            </label>
            <button className="primary full" disabled={busy}>
              {invite ? 'Claim stall' : 'Open workspace'} <ArrowRight />
            </button>
          </form>
          <button
            className="full"
            disabled={busy}
            onClick={() => setInvite(!invite)}
          >
            {invite ? 'Back to sign in' : 'Use invitation code'}
          </button>
          <a href="/">Customer ordering</a>
        </>
      )}
    </main>
  )
}
