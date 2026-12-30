import React, { useState } from 'react'
import {
  ArrowRight,
  MapPin,
  ScanLine,
  UserRound,
  Smartphone,
} from 'lucide-react'
import Feast from './Feast'
export default function Entry({ context, qr, start, busy }) {
  const [code, setCode] = useState('')
  return (
    <main className="entry">
      <section className="poster">
        <div className="kicker">Order & collect</div>
        <h1>
          Good food,
          <br />
          <em>one scan.</em>
        </h1>
        <Feast />
      </section>
      <section className="formPanel">
        {context ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              start({ name: f.get('name'), phone: f.get('phone'), qr_id: qr })
            }}
          >
            <span className="location">
              <MapPin size={17} />
              {[context.court_name, context.location_label]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <h2>Welcome in!</h2>
            <p>
              Tell us who’s ordering so we can let you know when your food is
              ready.
            </p>
            <label>
              Your name
              <div className="input">
                <UserRound />
                <input
                  name="name"
                  required
                  maxLength={120}
                  autoComplete="given-name"
                  placeholder="Enter your name"
                />
              </div>
            </label>
            <label>
              Mobile number
              <div className="input">
                <Smartphone />
                <input
                  name="phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  defaultValue={context.currency === 'INR' ? '+91 ' : ''}
                  placeholder="+91 98765 43210"
                />
              </div>
            </label>
            <button className="primary full" disabled={busy}>
              Browse menu <ArrowRight />
            </button>
            <small>Order from multiple stalls and pay each separately.</small>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const value = code.trim()
              let id = value
              try {
                const url = new URL(value)
                id = url.searchParams.get('qr') || url.pathname.split('/').pop()
              } catch {}
              location.search = '?qr=' + encodeURIComponent(id)
            }}
          >
            <ScanLine size={40} />
            <h2>Find your menu</h2>
            <p>
              Scan the QR code at your table with your phone camera, or enter
              the code below.
            </p>
            <label>
              Food court QR link or ID
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Paste link or code"
                required
              />
            </label>
            <button className="primary full">
              Continue <ArrowRight />
            </button>
          </form>
        )}
      </section>
    </main>
  )
}
