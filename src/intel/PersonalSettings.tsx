import {useState} from 'react'
import {card,secondaryButton} from '../styles/ui.ts'
import {identities,presets,presetOf} from './experience.ts'
import {depths,effective,modes,normalize,platforms,schemas,split,type Defaults,type GameChoice,type Settings} from './personal.ts'
import type {Game} from './feed.ts'

const field='rounded-lg border border-line bg-card p-2 text-sm'
function Choices({label,options,values,set}:{label:string;options:string[];values:string[];set:(values:string[])=>void}){
 return <fieldset><legend className="mb-2 text-muted">{label}</legend><div className="flex flex-wrap gap-2">
 {options.map(x=><button key={x} aria-pressed={values.includes(x)} className={secondaryButton+(values.includes(x)?' bg-accent/15 border-accent':'')} onClick={()=>set(values.includes(x)?values.filter(v=>v!==x):[...values,x])}>{x}</button>)}
 </div></fieldset>
}
function Menu({label,value,options,set}:{label:string;value:string;options:readonly string[];set:(v:string)=>void}){
 return <label className="flex flex-wrap items-center gap-2">{label}<select className={field} value={value} onChange={e=>set(e.target.value)}>{options.map(x=><option key={x}>{x}</option>)}</select></label>
}
export function PersonalSettings({initial,defaults,games,tags,save,reset,feedback,clear}:{initial:Settings;defaults:Defaults;games:Game[];tags:string[];save:(v:Settings)=>void;reset:(all:boolean)=>void;feedback:{article_id:string;choice:string;intel_articles:{title:string}|null}[];clear:(id:string)=>void}){
 const [p,edit]=useState(initial),[id,select]=useState('')
 const g=effective(p,defaults,id)
 const schema=schemas[id]
 function patch(v:Partial<Settings>){edit({...p,...v})}
 function game(v:GameChoice){
  const next={...p.games,[id]:{...p.games[id],...v}}
  if(v.tier==='Primary')for(const key of Object.keys(next))if(key!==id&&next[key].tier==='Primary')next[key]={...next[key],tier:'Secondary'}
  patch({games:next})
 }
 const update=(v:GameChoice)=>id?game(v):patch(v as Partial<Settings>)
 return <div className={card+' space-y-4 p-5 text-sm'}>
  <h2 className="font-semibold">Intelligence profile</h2>
  <p className="text-muted">APX onboarding · {[...defaults.styles,...defaults.platforms].join(' · ')||'No preferences supplied'}. Your experience changes ranking. All Intel features stay available.</p>
  <label className="block"><input type="checkbox" checked={p.inherit} onChange={()=>patch({inherit:!p.inherit})}/> Use APX games, interests and platforms when not overridden</label>
  <label>Editing <select className={field} value={id} onChange={e=>select(e.target.value)}><option value="">Global defaults</option>{games.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select></label>
  {id&&<Menu label="Game priority" value={g.tier} options={['Primary','Secondary','Regular']} set={tier=>game({tier})}/>}
  <fieldset><legend className="mb-2 text-muted">Experience</legend>
   <div className="flex flex-wrap gap-2">{presets.map(x=><button key={x} aria-pressed={presetOf(g.styles)===x} className={secondaryButton+(presetOf(g.styles)===x?' border-accent bg-accent/15':'')} onClick={()=>update({styles:identities(x,g.styles.includes('Creating content'))})}>{x}</button>)}</div>
  </fieldset>
  <label className="block"><input type="checkbox" checked={g.styles.includes('Creating content')} onChange={e=>update({styles:identities(presetOf(g.styles),e.target.checked)})}/> Include creator interests</label>
  <Choices label="Preferred platforms" options={platforms} values={g.platforms} set={platforms=>update({platforms})}/>
  <Choices label="Topics · Ranked and Competitive include esports coverage" options={tags} values={g.topics} set={topics=>update({topics})}/>
  <Menu label="Reading depth" options={depths} value={g.depth} set={depth=>update({depth:depth as Settings['depth']})}/>
  {id&&<div key={id} className="space-y-3">
   {schema?<Choices label="Preferred roles" options={schema.roles} values={g.roles} set={roles=>game({roles})}/>:<label>Roles <input className={field} maxLength={300} defaultValue={g.roles.join(', ')} onChange={e=>game({roles:split(e.target.value)})}/></label>}
   <p className="text-muted">Separate names with commas. Matches use literal mentions in verified changes.</p>
   <label className="block">{schema?.character??'Characters'} <input className={field} maxLength={300} defaultValue={g.favorites.join(', ')} onChange={e=>game({favorites:split(e.target.value)})}/></label>
   <label className="block">{id==='siege'?'Preferred weapons':'Equipment or items'} <input className={field} maxLength={300} defaultValue={g.equipment.join(', ')} onChange={e=>game({equipment:split(e.target.value)})}/></label>
  </div>}
  <button className={secondaryButton} onClick={()=>{if(id){const games={...p.games};delete games[id];patch({games});select('')}else patch({styles:undefined,platforms:undefined,topics:[]})}}>Clear {id?'game overrides':'global interests and platforms'}</button>
  <h3>Briefing and notices</h3>
  <Menu label="Frequency" options={['Daily','Weekly','Major updates only','Manual','Off']} value={p.frequency} set={frequency=>patch({frequency})}/>
  <Menu label="Delivery" options={['In Intel','In Intel with reminder']} value={p.delivery} set={delivery=>patch({delivery})}/>
  <Choices label="Meta Watch · optional in-view reminders for All followed game updates or Competitive announcements" options={['Trend','Emerging','Report','Correction','Balance']} values={p.metaAlerts} set={metaAlerts=>patch({metaAlerts})}/>
  <label>Reminder time zone (IANA, blank for device) <input className="rounded bg-card p-2" maxLength={64} value={p.zone??''} onChange={e=>patch({zone:e.target.value.trim()})}/></label>
  {(['quietStart','quietEnd','briefHour'] as const).map((k,i)=><label key={k}>{['Quiet from','Quiet until','Briefing after'][i]} <select className="rounded bg-card p-2" value={p[k]??0} onChange={e=>patch({[k]:Number(e.target.value)})}>{Array.from({length:24},(_,n)=><option key={n} value={n}>{n}:00</option>)}</select></label>)}
  <p>Equal quiet hours disable the interval. Invalid zones suppress reminders. Scheduling is checked in Intel when you visit or refresh.</p>
  <Menu label="Notice eligibility" options={modes} value={p.mode} set={mode=>patch({mode})}/>
  <label className="block"><input type="checkbox" checked={p.queue} onChange={()=>patch({queue:!p.queue})}/> Queue in-app reminders until gameplay ends</label>
  <p className="text-muted">Reminders appear only when opening or refreshing Intel. Reviewed live updates only. Local timezone · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
  <details><summary className="cursor-pointer">Customize For You</summary>{p.order.map((s,i)=><div key={s} className="mt-2 flex flex-wrap items-center gap-2">
   <label className="flex-1"><input type="checkbox" checked={!p.hidden.includes(s)} onChange={()=>patch({hidden:p.hidden.includes(s)?p.hidden.filter(x=>x!==s):[...p.hidden,s]})}/> {s}</label>
   {[-1,1].map(delta=><button key={delta} className={secondaryButton} disabled={!p.order[i+delta]} aria-label={'Move '+s+(delta<0?' up':' down')} onClick={()=>{
    const order=[...p.order];order.splice(i,1);order.splice(i+delta,0,s);patch({order})
   }}>{delta<0?'↑':'↓'}</button>)}
  </div>)}</details>
  <label className="block"><input type="checkbox" checked={p.history} onChange={()=>patch({history:!p.history})}/> Remember opened articles for Continue reading</label>
  <label className="block"><input type="checkbox" checked={p.learning} onChange={()=>patch({learning:!p.learning})}/> Adjust ranking using explicit more / less votes. Hidden and irrelevant articles stay excluded.</label>
  <button className={secondaryButton+' bg-accent'} onClick={()=>save(normalize(p))}>Save intelligence preferences</button>
  <details><summary className="cursor-pointer">Review feedback and delete preferences</summary>
   <p className="my-2 text-muted">Up to 100 choices. Votes also raise or lower other updates sharing a game and category. No watch-time scoring. Reset clears votes and hidden articles. Delete also clears follows, reading history, briefing and notice history. Saved articles and APX onboarding remain.</p>
   {feedback.map(f=><div key={f.article_id} className="my-2">{f.intel_articles?.title??'Unavailable article'} · {f.choice} <button className={secondaryButton} onClick={()=>clear(f.article_id)}>Remove</button></div>)}
   <button className={secondaryButton} onClick={()=>reset(false)}>Reset feedback</button> <button className={secondaryButton} onClick={()=>reset(true)}>Delete Intel personalization</button>
  </details>
 </div>
}
