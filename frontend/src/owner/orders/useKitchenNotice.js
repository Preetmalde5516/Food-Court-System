import { useEffect, useRef, useState } from 'react'

export function useKitchenNotice(stallId, tab, request, onExpiry) {
  const previous = useRef(new Map())
  const [counts, setCounts] = useState(null)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    previous.current = new Map()
    setCounts(null)
    setNotice(null)
  }, [stallId])

  function update(orders) {
    const next = new Map(orders.map(({ order_id, stage }) => [order_id, stage]))
    const pending = orders.filter((o) => o.stage === 'pending').length
    const arrived = orders.some(
      ({ order_id, stage }) =>
        !previous.current.has(order_id) ||
        (previous.current.get(order_id) === 'pending' && stage !== 'pending'),
    )
    previous.current = next
    setCounts({
      stallId,
      total: orders.length,
      active: orders.length - pending,
      pending,
    })
    if (!orders.length) setNotice(null)
    else if (arrived) setNotice({ stallId })
  }

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 8000)
    return () => clearTimeout(timer)
  }, [notice])

  // Kitchen already polls its own queue. Other tabs only need ticket IDs and stages.
  useEffect(() => {
    if (!stallId || tab === 'Kitchen') return
    let stopped = false,
      timer
    async function poll() {
      try {
        const data = await request('orders?stage=summary&stall_id=' + stallId)
        if (!stopped) update(data.orders)
      } catch (error) {
        if (!stopped && error.status === 401) onExpiry()
      }
      if (!stopped) timer = setTimeout(poll, 8000)
    }
    poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [stallId, tab])

  return {
    update,
    counts: counts?.stallId === stallId ? counts : null,
    visible: Boolean(stallId && notice?.stallId === stallId),
    dismiss: () => setNotice(null),
  }
}
