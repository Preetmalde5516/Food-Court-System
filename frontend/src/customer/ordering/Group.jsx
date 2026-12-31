import React,{useState} from 'react'
import {api} from '../../shared/api'
const pending=location.hash.slice(1)
let invitation=/^group_[\w-]{43}$/.test(pending)?pending:null
if(invitation)history.replaceState(null,'',location.pathname+location.search)
export function hasInvite(){return Boolean(invitation)}
export default function Group({group,run,busy,refresh,qr}){
 const [link,setLink]=useState('')
 function act(action,target){
  if(['join','create'].includes(action)&&!confirm('Share your current cart items with the group? Only the host will pay and receive the orders.'))return
  if(['remove','cancel','lock','leave','revoke'].includes(action)&&!confirm('Confirm: '+action+'?'))return
  run(async()=>{
   const result=await api('group','POST',{action,target,invitation})
   invitation=null
   if(result.invitation)setLink(location.origin+'/?qr='+encodeURIComponent(qr)+'#'+result.invitation)
   else setLink('')
   await refresh()
  })
 }
 if(!group)return null
 if(!group.members)return <button disabled={busy} onClick={()=>act(invitation?'join':'create')}>{invitation?'Join group':'Create group cart'}</button>
 return <section><h2>Group cart · {group.locked?'Locked':'Open'}</h2>
 <p>Expires {new Date(group.expires).toLocaleTimeString()}. Only the host chooses service and pays. Your items are shared; contact and payment details stay private.</p>
 {link&&<label>Private invite<input readOnly value={link} onFocus={e=>e.target.select()}/><button onClick={()=>navigator.clipboard.writeText(link)}>Copy invitation</button></label>}
 {group.members.map((m,i)=><div key={m.id}><b>{m.host?'Host':'Guest '+i}{m.self?' (you)':''}</b>
 <p>{m.items.map(x=>x.quantity+' × '+x.name+' '+x.preparation+' '+x.selections.map(s=>s.name).join(', ')).join(' · ')||'Empty'}</p>
 {group.host&&!m.host&&!group.locked&&<button disabled={busy} onClick={()=>act('remove',m.id)}>Remove guest</button>}</div>)}
 <button disabled={busy} onClick={()=>run(refresh)}>Refresh group</button>
 {group.host?<>{!group.locked&&<><button disabled={busy} onClick={()=>act('revoke')}>Revoke link</button><button className="primary" disabled={busy} onClick={()=>act('lock')}>Lock and review</button></>}
 <button disabled={busy} onClick={()=>act('cancel')}>Cancel group</button></>:!group.locked&&<button disabled={busy} onClick={()=>act('leave')}>Leave group</button>}
 </section>
}