import { RequestError, validId } from '../http.js'
import { ownerTransaction } from '../auth/owner.js'

const amounts = ['cash_minor','upi_minor','gateway_minor','online_minor','total_minor']

export function salesReport(owner, subject, params) {
  const stall = params.get('stall_id')
  const month = params.get('month')
  if (!validId(stall) || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new RequestError(400,'Expected a stall ID and month (YYYY-MM)')
  }
  return ownerTransaction(owner.pool, subject, async db => {
    const {rows:[owned]} = await db.query('SELECT currency FROM ordering.menu_stalls() WHERE stall_id=$1',[stall])
    if (!owned) throw new RequestError(404,'Stall not found')
    const {rows:days} = await db.query('SELECT * FROM ordering.stall_sales($1,$2)',[stall,month+'-01'])
    const currencies = new Set([owned.currency,...days.map(day => day.currency)])
    const totals = [...currencies].map(currency => {
      const rows = days.filter(day => day.currency === currency)
      const result = {currency, sales_count: rows.reduce((n,d) => n+d.sales_count,0)}
      for (const key of amounts) result[key] = String(rows.reduce((n,d) => n+BigInt(d[key]),0n))
      return result
    })
    return { month, time_zone:'Asia/Kolkata', totals, days }
  })
}
