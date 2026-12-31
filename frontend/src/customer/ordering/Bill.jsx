import React, { useState, useRef } from 'react'
import { t, language } from '../messages'
import { ReceiptLines } from '../../shared/Receipt'
import { ServiceLabel } from '../../shared/Service'
import StallLogo from '../../shared/StallLogo'
import { money } from '../../shared/money'
export default function Bill({ order: o, court }) {
  const dialog = useRef(),
    paper = useRef(),
    [visible, show] = useState(false),
    [busy, set] = useState(false)
  const title = t(o.payment_status === 'paid' ? 'Receipt' : 'Order summary')
  async function download(share) {
    set(true)
    try {
      const { receiptPdf } = await import('./pdf')
      const file = await receiptPdf(paper.current.innerText, o.logo)
      if (share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title })
          return
        } catch (e) {
          if (e.name === 'AbortError') return
        }
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } finally {
      set(false)
    }
  }
  return (
    <>
      <button
        onClick={() => {
          show(true)
          dialog.current.showModal()
        }}
      >
        {title}
      </button>
      <dialog className="bill" ref={dialog} onClose={() => show(false)}>
        {visible && (
          <>
            <section ref={paper}>
              <StallLogo stall={o} />
              <h3>
                {court} · {o.stall_name}
              </h3>
              <h2>
                {title} {o.token}
              </h2>
              <p>{o.order_id}</p>
              <p>
                {new Date(o.created_at).toLocaleString(language + '-IN', {
                  timeZone: 'Asia/Kolkata',
                })}{' '}
                IST
              </p>
              <ServiceLabel service={o.service} />
              <ReceiptLines order={o} />
              <h3>
                {t('Total')} {money(o.total_minor, o.currency)}
              </h3>
              <p>
                {t(
                  o.payment_method === 'upi'
                    ? 'Direct UPI'
                    : o.payment_method === 'cash'
                      ? 'Cash'
                      : 'Online',
                )}{' '}
                · {t(o.payment_status)}
              </p>
            </section>
            <button disabled={busy} onClick={() => download(false)}>
              PDF ↓
            </button>
            <button onClick={() => window.print()}>{t('Print')}</button>
            <button disabled={busy} onClick={() => download(true)}>
              {t('Share')}
            </button>
            <button onClick={() => dialog.current.close()}>{t('Close')}</button>
          </>
        )}
      </dialog>
    </>
  )
}
