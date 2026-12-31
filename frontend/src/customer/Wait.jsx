import React from 'react'
export default function Wait({stall:s,minutes,tracking=false}){
 if(!s||['ready','collected','cancelled'].includes(s.stage))return null
 const queue=Number(s.work)/s.capacity
 const estimate=s.delay+(tracking&&s.payment_status==='paid'?queue:queue+(minutes||s.minutes))
 const low=Math.max(5,Math.floor(estimate/5)*5)
 return <><strong>{s.hours?.status} {s.hours?.next&&' · Opens '+s.hours.next}</strong><p>Estimated preparation: {low}–{low+5} min</p></>
}