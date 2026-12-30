import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createFixture, demoOwnerToken } from './fixture.js'
import { paymentTarget } from '../src/payments/service.js'

test('counter payments and FIFO kitchen queue',async t=>{
  const {base,qr,db,secret,paymentDb,adminKey}=await createFixture(fn=>t.after(fn))
  const start=await fetch(base+'visits',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({qr_id:qr})})
  const cookie=start.headers.get('set-cookie').split(';')[0]
  const chef=await demoOwnerToken(secret,'Chula Dosa')
  const bar=await demoOwnerToken(secret,'Mocktail Bar')
  async function call(path,token,body,status=200,key=randomUUID()){
    const res=await fetch(base+path,{method:body?'POST':'GET',headers:{
      'content-type':'application/json','idempotency-key':key,
      ...(token?{authorization:'Bearer '+token}:{cookie})
    },body:JSON.stringify(body)})
    assert.equal(res.status,status,path)
    return res.json()
  }
  const [dosa,drink]=await call('menu')
  const add=async item=>{
    const res=await fetch(base+'cart/items/'+item.item_id,{method:'PUT',headers:{cookie,'content-type':'application/json'},
      body:JSON.stringify({quantity:1,price_minor:item.price_minor,currency:item.currency})})
    assert.equal(res.status,200)
  }
  const contact={name:'Test',phone:'+12025550123'}
  const buy=(methods,status,key)=>call('cart/checkout',null,{...contact,payment_methods:methods},status,key)
  const cash={[dosa.stall_id]:'cash'}
  const queue=()=>call('owner/orders?stage=queue&stall_id='+dosa.stall_id,chef)
  const confirm=(order,method,owner=chef,status=200)=>call('owner/orders/'+order.order_id+'/payment',owner,{method},status)
  await add(dosa)
  await add(drink)
  await buy(cash,409)
  await buy({...cash,[drink.stall_id]:'upi'},400)
  const key=randomUUID()
  const purchase=await buy({...cash,[drink.stall_id]:'online'},200,key)
  const counter=purchase.orders.find(o=>o.stall_id===dosa.stall_id)
  const online=purchase.orders.find(o=>o.stall_id===drink.stall_id)
  assert.equal(counter.payment_method,'cash')
  assert.equal(online.payment_method,'online')
  assert.deepEqual(await buy({},200,key),purchase)
  assert.equal(await paymentTarget(paymentDb,counter.attempt_id),null)
  assert.equal((await paymentTarget(paymentDb,online.attempt_id)).amount_minor,'16000')
  const {rows:[result]}=await db.query("SELECT ordering.record_result($1,'test','Chula Dosa',25000,'INR','fake','paid') AS ok",[counter.attempt_id])
  assert.equal(result.ok,false)
  await confirm(counter,'cash',bar,404)
  await confirm(counter,'cash',adminKey,401)
  await confirm(online,'cash',bar,409)
  await confirm(counter,'other',chef,400)
  await call('owner/orders/'+counter.order_id+'/preparing',chef,{},409)
  await add(dosa)
  const later=(await buy(cash)).orders[0]
  const results=await Promise.all([confirm(later,'cash'),confirm(later,'cash')])
  assert.deepEqual(results[0],results[1])
  await confirm(later,'upi',chef,409)
  assert.deepEqual((await queue()).orders.map(o=>o.stage),['paid','pending'])
  const paid=await confirm(counter,'upi')
  assert.equal(paid.payment_method,'upi')
  assert.equal(paid.stage,'paid')
  const receipt=await call('checkouts/'+purchase.checkout_id)
  assert.equal(receipt.outstanding_minor,'16000')
  assert.equal(receipt.orders.find(o=>o.stall_id===dosa.stall_id).payment_method,'upi')
  assert.deepEqual((await queue()).orders.map(o=>o.order_id),[counter.order_id,later.order_id])
  await call('owner/orders/'+counter.order_id+'/preparing',chef,{})
  assert.deepEqual((await queue()).orders.map(o=>o.stage),['preparing','paid'])
})
