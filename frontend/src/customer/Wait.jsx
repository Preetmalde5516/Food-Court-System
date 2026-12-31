import { t, language, selectLanguage } from './messages'
import React from 'react'
export default function Wait({ stall: s, minutes, items, tracking = false }) {
  if (!s || ['ready', 'collected', 'cancelled'].includes(s.stage)) return null
  const queue = Number(s.work) / s.capacity
  const workload =
    items?.reduce((n, i) => n + (i.minutes || s.minutes) * i.quantity, 0) || 0
  const longest = items
    ? Math.max(...items.map((i) => i.minutes || s.minutes))
    : minutes || s.minutes
  const estimate =
    tracking && s.estimate != null
      ? Number(s.estimate)
      : s.delay +
        Math.max(longest, queue + (items ? workload / s.capacity : longest))
  const low = Math.max(5, Math.floor(estimate / 5) * 5)
  return (
    <>
      <strong>
        {t(s.hours?.status)}{' '}
        {s.hours?.next && ' · ' + t('Opens') + ' ' + s.hours.next}
      </strong>
      <p>
        {' '}
        {t('Estimated preparation:')} {low}–{low + 5} {t('min')}{' '}
      </p>
    </>
  )
}
