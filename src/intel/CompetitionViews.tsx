import {available} from './release.ts'
import {AskEntry} from './AskEntry.tsx'
import {useState} from 'react'
import {chronological,followed,hiddenResult,localTime,professional,widgetNames,type Entry,type Pref} from './competitive.ts'
import {histories,type Observation} from './meta.ts'
import {CharacterIntelligence} from './MetaViews.tsx'
import {safeLink} from './feed.ts'

export function Evidence({item:d,p,game}:{item:Entry;p:Pref;game?:string}){
 const [reveal,set]=useState(false)
 if(hiddenResult(d,p)&&!reveal)return <button className="text-accent-soft" onClick={()=>set(true)}>Reveal {d.kind} · possible spoilers</button>
 return <div className="space-y-2 text-sm">
  <h3 className="text-base font-semibold">{d.name}</h3>
  <p>{d.kind} · {d.status} {d.replaces?'· Official revision':''}</p>
  {['Tournament','Stage','Match'].includes(d.kind)&&<p>{localTime(d.start)} · {d.status==='Completed'?'Historical':'Live scores unavailable'}</p>}
  {d.kind==='Rule'&&<p>Competition only · Region {d.region??'unavailable'} · Version {d.version??'unavailable'} · Effective {localTime(d.effective)}</p>}
  {Object.entries(d).filter(([k])=>!['key','name','excerpt','refs','published','proof','url','replaces','meta','start','kind','status','broadcast'].includes(k)).map(([k,v])=>
   <p key={k}><span className="capitalize text-muted">{k}</span> · {k==='effective'?localTime(String(v)):String(v)}</p>)}
  <AskEntry label="Ask about this competition" seed={{game,focus:d.key,question:'Summarize this '+(d.kind==='Team'?'team':d.kind==='Match'?'match':'tournament')+' '+d.name}}/>{d.broadcast&&<a href={safeLink(d.broadcast)} target="_blank" rel="noopener noreferrer" className="underline">Official broadcast</a>}
  <details><summary className="cursor-pointer">Inspect evidence · Published {localTime(d.published)}</summary>
   {d.excerpt&&<blockquote className="border-l-2 border-accent pl-3">{d.excerpt}</blockquote>}
   {Object.entries(d.proof).map(([key,text])=><p key={key} className="break-words">{key} · {text}</p>)}
   <a href={safeLink(d.url)} target="_blank" rel="noopener noreferrer" className="underline">Original source</a>
  </details>
 </div>
}
export type CompetitiveSnapshot={game:string;entries:Entry[];preferences:Pref;stats:Observation[]}
export function Professional({snapshot:s,active=true}:{snapshot:CompetitiveSnapshot;active?:boolean}){
 const [i,select]=useState(0)
 const ids=new Set(s.entries.flatMap(d=>d.meta&&d.tournament?[d.meta]:[]))
 const groups=[...new Set(s.entries.map(d=>d.tournament).filter(Boolean))].flatMap(t=>histories([...ids].filter(id=>s.entries.some(d=>d.tournament===t&&d.meta===id)).flatMap(id=>professional(s.stats,s.game,id))))
 const h=groups[i]??groups[0]
 if(!h)return <p>No reviewed tournament statistics available.</p>
 return <div><p>Professional competition only · {s.entries.find(d=>d.meta===h[0].batch)?.tournament}. No strategy recommendation.</p>
 <select aria-label="Professional metric" className="bg-card" value={groups.indexOf(h)} onChange={e=>select(Number(e.target.value))}>
 {groups.map(([r],index)=><option value={index} key={index}>{r.entity} · {r.metric}</option>)}</select>
 <CharacterIntelligence rows={h} links={[]} active={active}/></div>
}
export function CompetitiveWidget({snapshot:s,kind,size='standard'}:{snapshot:CompetitiveSnapshot;kind:string;size?:'compact'|'standard'|'expanded'}){
 if(!available('competitive'))return null
 const index=widgetNames.indexOf(kind)
 const rows=s.entries.filter(d=>[d.kind==='Match'&&d.status==='Confirmed'&&Date.parse(d.start??'')>Date.now(),d.kind==='Team'&&followed(d,s.preferences),
 d.kind==='Tournament'||d.kind==='Stage',['Announcement','Rule','Roster'].includes(d.kind),d.kind==='Match'&&d.status==='Completed'][index])
 if(index===0||index===2)rows.sort(chronological)
 return <section className="space-y-3 rounded-xl border border-line bg-card p-4 text-sm"><h3 className="font-semibold">{kind}</h3>
 {index===5?<Professional snapshot={s} active={size==='expanded'}/>:rows.length?rows.slice(0,{compact:1,standard:3,expanded:6}[size]).map(d=><Evidence game={s.game} key={d.key+d.published} item={d} p={s.preferences}/>):<p>No verified records available.</p>}</section>
}
