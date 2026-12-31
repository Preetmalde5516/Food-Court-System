import { t } from './messages'
import React, { useState } from 'react'
import { ArrowRight, ScanLine } from 'lucide-react'
import Feast from './Feast'
export default function Entry({ restart, busy }) {
  const [code, setCode] = useState('')
  return (
    <main className="entry">
      <section className="poster">
        <div className="kicker"> {t('Order & collect')} </div>
        <h1>
          {' '}
          {t('Good food,')} <br />
          <em> {t('one scan.')} </em>
        </h1>
        <Feast />
      </section>
      <section className="formPanel">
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
          <h2> {t('Find your menu')} </h2>
          <p>
            {' '}
            {t(
              'Scan the QR code at your table with your phone camera, or enter the code below.',
            )}{' '}
          </p>
          <label>
            {' '}
            {t('Food court QR link or ID')}{' '}
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('Paste link or code')}
              required
            />
          </label>
          <button className="primary full">
            {' '}
            {t('Continue')} <ArrowRight />
          </button>
        </form>
        {restart && (
          <button className="outline full" disabled={busy} onClick={restart}>
            {' '}
            {t('Start a new visit')}{' '}
          </button>
        )}
      </section>
    </main>
  )
}
