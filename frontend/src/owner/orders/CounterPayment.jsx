import React, { useState } from 'react'
import { money } from '../../shared/money'

export default function CounterPayment({ order, busy, onConfirm }) {
  const [method, setMethod] = useState('cash')
  const amount = money(order.total_minor, order.currency)
  const reference = order.order_id.slice(0, 8).toUpperCase()
  function confirmReceived() {
    const prompt =
      method === 'cash'
        ? 'Have you received ' + amount + ' in cash?'
        : 'Have you verified ' + amount + ' in your UPI account?'
    if (
      window.confirm(
        'Order #' +
          reference +
          '\n' +
          prompt +
          ' This records payment and cannot be changed.',
      )
    )
      onConfirm(method)
  }
  return (
    <div className="counter-payment">
      <label>
        Payment received via
        <select
          disabled={busy}
          value={method}
          onChange={(event) => setMethod(event.target.value)}
        >
          <option value="cash">Cash</option>
          <option value="upi">Direct UPI</option>
        </select>
      </label>
      <button className="gold full" disabled={busy} onClick={confirmReceived}>
        Confirm payment
      </button>
    </div>
  )
}
