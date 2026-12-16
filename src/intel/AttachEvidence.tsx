import {useState} from 'react'
import {useAuth} from '../context/AuthContext.tsx'
import {offer,type Item,type RecordCard} from './ecosystem.ts'
export function AttachEvidence({module,read}:{module:Item['module'];read:()=>RecordCard}){
 const {user}=useAuth()
 const [preview,set]=useState<{owner:string;card:RecordCard}>()
 const [status,say]=useState('Select for Ask Intel')
 if(!user)return null
 return <span className="block text-xs" onClick={e=>e.stopPropagation()}>
 {preview?.owner===user.id?<span className="block space-y-2 rounded-lg border border-line bg-card p-2">
 <span className="block whitespace-pre-wrap break-words">{preview.card.lines.join('\n')}</span>
 <span className="block">Only select your own records. Private context keeps a local snapshot for up to 30 minutes. No upload.</span>
 <button type="button" className="mr-3 text-accent-soft underline" onClick={()=>{
  try{offer(user.id,module,preview.card);say('Selected · Ask Intel → Private context')}catch{say('Snapshot unavailable')}
  set(undefined)
 }}>Include locally</button>
 <button type="button" onClick={()=>set(undefined)}>Cancel</button>
 </span>:<button type="button" className="text-accent-soft underline" onClick={()=>{
  try{set({owner:user.id,card:read()})}catch{say('Snapshot unavailable')}
 }}>{status}</button>}
 </span>
}
