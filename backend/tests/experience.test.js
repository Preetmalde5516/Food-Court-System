import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createFixture, demoOwnerToken } from './fixture.js'

test('court policy and variant purchases',async t=>{
const {base,qr,secret,adminKey,db}=await createFixture(fn=>t.after(fn))
let cookie=''
async function api(path,method='GET',body,key,status=200){
 const res=await fetch(base+path,{method,headers:{'content-type':'application/json','idempotency-key':randomUUID(),...(key?{authorization:'Bearer '+key}:{cookie})},body:JSON.stringify(body)})
 if(path==='visits')cookie=res.headers.get('set-cookie').split(';')[0]
 assert.equal(res.status,status,path)
 return res.json()
}
await api('visits','POST',{qr_id:qr},null,201)
const menu=await api('menu')
const chef=await demoOwnerToken(secret,'Chula Dosa')
const policy=(diet,status)=>api('admin/court','PATCH',{diet},adminKey,status)
await policy('veg',409)
const classify=(i,preparations,key,status)=>api('owner/stalls/'+i.stall_id+'/items/'+i.item_id,'PATCH',{preparations},key,status)
const a=menu[0]
await classify(a,{'Non-Veg':0,Jain:0},chef,409)
for(const i of menu)await classify(i,{Regular:0,Jain:2000,Swaminarayan:1000},await demoOwnerToken(secret,i.stall_name))
await policy('mixed')
await classify(a,{'Non-Veg':0},chef)
await policy('veg',409)
await classify(a,{Regular:0,Jain:2000},chef)
await policy('veg')
await classify(a,{'Non-Veg':0},chef,409)
await api('owner/stalls/'+a.stall_id+'/kitchen','PUT',{minutes:12,capacity:3,delay:5},chef)
assert.equal((await api('stalls')).find(s=>s.stall_id===a.stall_id).minutes,12)
const add=(p,price,status)=>api('cart/items/'+a.item_id+'?preparation='+p,'PUT',{quantity:1,price_minor:price,currency:'INR'},null,status)
await add('Jain',a.price_minor,409)
await add('Jain',Number(a.price_minor)+2000)
await add('Regular',a.price_minor)
const {orders}=await api('cart/checkout','POST',{name:'Test',phone:'+12025550123'})
assert.equal(orders[0].work,'0'); assert.equal(orders[0].items.length,2)
assert.ok(orders[0].items.some(i=>i.preparation==='Jain'))
})
