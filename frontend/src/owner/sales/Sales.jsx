import React, { useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { money } from '../../shared/money'
import './sales.css'

const columns = [
  ['cash_minor', 'Cash'],
  ['upi_minor', 'Direct UPI'],
  ['gateway_minor', 'Gateway'],
  ['online_minor', 'Online'],
  ['total_minor', 'Total'],
]
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
    new Date(),
  )

function exportMonth(report) {
  const decimal = (v) => String(v).padStart(3, '0').replace(/(..)$/, '.$1')
  const rows = [
    ['Day (IST)', 'Currency', 'Orders', ...columns.map(([, label]) => label)],
  ]
  for (const row of [...report.days, ...report.totals]) {
    rows.push([
      row.day || 'Month total',
      row.currency,
      row.sales_count,
      ...columns.map(([key]) => decimal(row[key])),
    ])
  }
  const file = new Blob([rows.map((row) => row.join(',')).join('\r\n')], {
    type: 'text/csv',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'sales-' + report.month + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Summary({ row, currency }) {
  const amount = (field) => money(row?.[field] ?? 0, currency)
  return (
    <div className="sales-summary">
      <article>
        <strong>Total sales</strong>
        <h3>{amount('total_minor')}</h3>
        <small>{row?.sales_count || 0} paid orders</small>
      </article>
      <article>
        <strong>Cash</strong>
        <h3>{amount('cash_minor')}</h3>
        <small>Received at the stall</small>
      </article>
      <article>
        <strong>Online</strong>
        <h3>{amount('online_minor')}</h3>
        <small>
          Direct UPI {amount('upi_minor')} · Gateway {amount('gateway_minor')}
        </small>
      </article>
    </div>
  )
}

export default function Sales({ request, stall, onExpiry }) {
  const [date, setDate] = useState(today)
  const [report, setReport] = useState(null)
  const [reload, setReload] = useState(0)
  const [failed, setFailed] = useState(false)
  const month = date.slice(0, 7)
  useEffect(() => {
    let active = true
    setFailed(false)
    setReport(null)
    request('orders/sales?stall_id=' + stall.stall_id + '&month=' + month)
      .then((result) => {
        if (active) setReport(result)
      })
      .catch((error) => {
        if (active) {
          if (error.status === 401) onExpiry()
          else setFailed(true)
        }
      })
    return () => {
      active = false
    }
  }, [month, stall.stall_id, reload])
  const title = new Date(month + '-01T00:00:00Z').toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
  return (
    <section className="sales">
      <div className="row sales-tools">
        <h2>Sales report</h2>
        <div className="row">
          <button onClick={() => setDate(today())}>Today</button>
          <input
            aria-label="Sales date"
            type="date"
            min="1000-01-01"
            max="9999-12-31"
            value={date}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setDate(e.target.value)
            }}
          />
          <button
            aria-label="Refresh sales"
            onClick={() => setReload((n) => n + 1)}
          >
            <RefreshCw />
          </button>
        </div>
      </div>
      <small>
        Confirmed payments only · India Standard Time. Online includes direct
        UPI and gateway payments.
      </small>
      {failed ? (
        <p role="alert">Unable to load sales. Refresh to retry.</p>
      ) : !report || report.month !== month ? (
        <p>Loading sales…</p>
      ) : (
        <>
          <h2>{date === today() ? 'Today’s sales' : 'Daily sales'}</h2>
          {report.totals.map((total) => (
            <Summary
              key={total.currency}
              currency={total.currency}
              row={report.days.find(
                (day) => day.day === date && day.currency === total.currency,
              )}
            />
          ))}
          <div className="row sales-tools">
            <h2>{title}</h2>
            <button className="outline" onClick={() => exportMonth(report)}>
              <Download />
              Export month
            </button>
          </div>
          {report.totals.map((total) => (
            <Summary
              key={total.currency}
              currency={total.currency}
              row={total}
            />
          ))}
          {!report.days.length ? (
            <p>No confirmed payments this month.</p>
          ) : (
            <div
              className="sales-table"
              role="region"
              aria-label="Daily breakdown"
              tabIndex={0}
            >
              <table>
                <caption>Daily breakdown</caption>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Orders</th>
                    {columns.map(([key, label]) => (
                      <th key={key}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.days.map((day) => (
                    <tr
                      key={day.day + day.currency}
                      className={day.day === date ? 'selected' : ''}
                    >
                      <th scope="row">
                        <button onClick={() => setDate(day.day)}>
                          {day.day}
                        </button>
                      </th>
                      <td>{day.sales_count}</td>
                      {columns.map(([key]) => (
                        <td key={key}>{money(day[key], day.currency)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
