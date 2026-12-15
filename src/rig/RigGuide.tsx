import {useState} from 'react'
import {checkEvidence,checklist,parseProgress,type Evidence,type Item,type Progress} from './readiness.ts'
const steps=[
 ['Hardware detection','Rig reads Windows and available vendor sensors. Open Hardware to check the detected components and refresh after a change.'],
 ['Simple and Advanced','Simple summarizes the system. Advanced adds measurements, live graphs and editable dashboard cards.'],
 ['Game discovery','Open Games to scan installed launchers or choose an executable. Confirm the game rather than a launcher.'],
 ['Performance targets','Choose a global objective or a per-game target in Games. Targets measure progress and never impose a frame cap.'],
 ['Game Boost','Review every proposed adjustment and how it will be restored. Previously authorized actions can run during gameplay.'],
 ['Optimization Lab','Start with a baseline. Use repeated comparable runs to assess a change and review restoration afterward.'],
 ['Adaptive Performance','Use Observe to see decisions. Review authorizations separately. Changed conditions can require new evidence.'],
 ['Hardware compatibility','Unavailable readings stay unknown. Unsupported tuning and stress workloads remain locked. Check Stability Lab for compatibility.']
]
const key='apx.rig.readiness.v1'
const button='rounded-lg border border-line px-3 py-1.5 text-xs disabled:opacity-50'
function initial(){
 try{return {value:parseProgress(localStorage.getItem(key)),message:''}}
 catch{return {value:parseProgress(null),message:'Local progress could not be read. Reset to start again.'}}
}
export function RigGuide(){
 const [store,update]=useState(initial),[step,go]=useState(store.value.seen?-1:0)
 const [item,select]=useState<Item>('gameplay'),[busy,wait]=useState(false),[error,fail]=useState('')
 function persist(value:Progress){
  try{
   const raw=JSON.stringify(value)
   const checked=parseProgress(raw)
   localStorage.setItem(key,raw);update({value:checked,message:''});fail('')
  }catch{fail('Progress could not be saved. Check local storage and evidence details.')}
 }
 function close(){
  if(!store.message)persist({...store.value,seen:true})
  go(-1)
 }
 async function record(form:HTMLFormElement){
  const fields=new FormData(form),file=fields.get('proof')
  wait(true);fail('')
  try{
   if(!(file instanceof File)||file.size>4*1024*1024||!file.size||!fields.has('attest'))throw Error('Choose an evidence file of up to 4 MiB and confirm your review.')
   const bytes=await file.arrayBuffer()
   const result=fields.get('result')==='pass'?'Operator pass':'Failed'
   if(result==='Operator pass')checkEvidence(item,new TextDecoder('utf-8',{fatal:true}).decode(bytes))
   const hash=await crypto.subtle.digest('SHA-256',bytes)
   const digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
   const evidence:Evidence={digest,result,note:String(fields.get('note')).trim(),at:Date.now(),attested:true}
   persist({...store.value,items:{...store.value.items,[item]:evidence}})
  }catch(e){fail(e instanceof SyntaxError?'Choose a valid competitive report JSON.':String(e))}
  finally{wait(false)}
 }
 const {items}=store.value
 return <section className="mb-3 grid gap-2 text-sm" aria-label="My Rig guide">
  {step>=0?<div className="grid gap-2 rounded-xl border border-line p-4">
   <strong aria-live="polite">{step+1} / {steps.length} · {steps[step][0]}</strong>
   <p>{steps[step][1]}</p>
   <div className="flex gap-2">
    <button className={button} onClick={close}>Skip walkthrough</button>
    {step>0&&<button className={button} onClick={()=>go(step-1)}>Back</button>}
    <button className={button} onClick={()=>step===steps.length-1?close():go(step+1)}>{step===steps.length-1?'Finish walkthrough':'Next tip'}</button>
   </div>
  </div>:<button className={button+' justify-self-start'} onClick={()=>go(0)}>Revisit walkthrough</button>}
  {(store.message||error)&&<p role="alert">{store.message||error}</p>}
  {store.message?<button className={button} onClick={()=>{if(window.confirm('Replace unreadable local checklist?'))persist(parseProgress(null))}}>Reset local checklist</button>:
  <details><summary className="cursor-pointer text-xs text-muted">Physical validation checklist · {Object.values(items).filter(v=>v.result==='Operator pass').length} / {Object.keys(checklist).length} operator passes</summary>
   <div className="grid gap-3 rounded-xl border border-line p-4">
    <p>This device only. Attach supporting evidence and review it yourself. No automatic certification or permissions. Keep the original file. Only the file hash, result, date and note are saved.</p>
    {(Object.keys(checklist) as Item[]).map(id=><div key={id}>
      <strong>{items[id]?.result??'Pending'}</strong> · {checklist[id]}
      {items[id]&&<p>{new Date(items[id].at).toLocaleString()} · {items[id].note} · SHA-256 {items[id].digest}</p>}
    </div>)}
    <label>Review item <select disabled={busy} className={button} value={item} onChange={e=>{select(e.target.value as Item);fail('')}}>{Object.entries(checklist).map(([id,title])=><option key={id} value={id}>{title.split(' · ')[0]}</option>)}</select></label>
    <form key={item} className="grid gap-2" onSubmit={e=>{e.preventDefault();void record(e.currentTarget)}}>
     <label>{item==='gameplay'||item==='overhead'?'Competitive report JSON for pass':'Physical observation log'} <input required name="proof" type="file" accept=".json,.csv,.log,.txt"/></label>
     <label>Observed results and limitations <textarea name="note" className="block w-full rounded border border-line bg-surface p-2" required minLength={20} maxLength={500}/></label>
     <label>Outcome <select required className={button} name="result" defaultValue=""><option value="">Choose outcome</option><option value="failed">Failed</option><option value="pass">Operator pass</option></select></label>
     <label><input required name="attest" type="checkbox"/> I performed this physical check and reviewed its evidence.</label>
     <button className={button} disabled={busy}>Save reviewed result</button>
     {items[item]&&<button type="button" disabled={busy} className={button} onClick={()=>{if(window.confirm('Remove this local result?')){const next={...items};delete next[item];persist({...store.value,items:next})}}}>Remove local result</button>}
    </form>
   </div>
  </details>}
 </section>
}
