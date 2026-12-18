import {available} from './release.ts'
import {AskEntry} from './AskEntry.tsx'
import {differences,impact,level,recent,period,plot,same,scale,trend,units,value,type Observation,type Patch} from './meta.ts'
import {safeLink} from './feed.ts'

const change=(a:Observation,b:Observation)=>{
 const diff=differences(a.value!,b.value!)
 return diff.points.toFixed(2)+' pp'+(units[a.metric]==='%'&&diff.relative!==null?' · '+diff.relative.toFixed(2)+'% relative':'')
}
function Link({url,title}:{url:string;title:string}){
 return safeLink(url)?<a className="text-accent-soft underline" target="_blank" rel="noopener noreferrer" href={safeLink(url)}>{title}</a>:null
}
export function HistoryChart({rows,links}:{rows:Observation[];links:Patch[]}){
 const {axis,x,dots}=plot(rows)
 const b=rows.at(-1)!
 if(rows.some(r=>!r.start||!r.end)||!b.end||rows.length<2)return <p>History unavailable · Two dated observations required.</p>
 const markers=links.filter(l=>l.game===b.game&&l.entity===b.entity&&l.platform===b.platform&&rows.some(p=>p.version===l.to&&p.start===l.date))
 return <figure className="my-3 rounded-xl border border-line bg-black/20 p-3">
  <figcaption>{b.metric} · {axis.min} to {axis.max} {axis.unit}</figcaption>
  <svg viewBox="0 0 540 160" className="w-full" role="img" aria-label={b.entity+' '+b.metric+' by period end. Exact values below.'}>
   {[0,50,100].map(t=><g key={t}><line x1="55" x2="530" y1={140-t*1.25} y2={140-t*1.25} stroke="currentColor" opacity=".18"/><text x="2" y={144-t*1.25} fontSize="11" fill="currentColor">{axis.min+(axis.max-axis.min)*t/100}</text></g>)}
   {markers.map(l=>{
    const at=x(l.date)
    return at===null||at<0||at>100?null:<line key={l.article+l.claim} x1={55+4.75*at} x2={55+4.75*at} y1={12} y2={144} stroke="white" strokeDasharray="4 4"><title>{l.date} · {l.to}</title></line>
   })}
   {dots.map((d,i)=>d.x===null||d.y===null?null:<g key={rows[i].batch}>
    {d.joined&&<line stroke="#e11d48" strokeWidth={2} x1={55+dots[i-1].x!*4.75} x2={55+d.x*4.75} y1={140-dots[i-1].y!*1.25} y2={140-d.y*1.25}/>}
    <circle cx={55+d.x*4.75} cy={140-d.y*1.25} r={4} fill="#fb7185"><title>{period(rows[i])} · {value(rows[i])}</title></circle>
   </g>)}
  </svg>
  <div className="flex justify-between"><span>{rows[0].start}</span><span>{b.end}</span></div>
  {markers.length>0&&<p>Dashed markers · {markers.map(l=>l.date+' (version '+l.to+')').join(', ')}</p>}
 </figure>
}
export function Comparison({a,b}:{a:Observation;b:Observation}){
 if(!same(a,b,true)||a.value===null||b.value===null||a.stale||b.stale)return <p>Comparison unavailable for these conditions.</p>
 const axis=scale([a,b])
 return <div className="space-y-2"><p>{a.metric} · {axis.min} to {axis.max} {axis.unit} · {period(a)}</p>
 {[a,b].map(p=><div key={p.entity}>{p.entity} · {value(p)}
  <div className="relative h-2 rounded bg-white/10"><div className="absolute h-2 rounded bg-accent" style={{left:Math.min(axis.position(0)!,axis.position(p.value)!)+'%',width:Math.abs(axis.position(p.value)!-axis.position(0)!)+'%'}}/></div>
  <Link url={p.url} title="Source"/> · Sample {p.sample??'unavailable'} · {p.limitations}
 </div>)}
 <AskEntry label="Compare these characters" seed={{game:a.game,question:'Compare '+a.entity+' vs '+b.entity+' '+a.metric}}/>
 <p>Observed values only. No statistical advantage established.</p></div>
}
export function PatchImpact({rows,link}:{rows:Observation[];link:Patch}){
 const i=rows.findIndex(r=>r.start===link.date&&r.version===link.to)
 const result=i>0?impact(rows[i-1],rows[i],link):null
 return <div className="my-2 border-l-2 border-accent pl-3">
  <Link url={link.url} title={'Official change · '+link.date+' · '+link.from+' → '+link.to+' · Claim '+(link.claim+1)}/>
  {recent(link.date)&&<p>Recently adjusted · verified live within seven days</p>}
  <blockquote>{link.quote}</blockquote>
  {result?<><p>{rows[i].metric} · Before {value(rows[i-1])} · After {value(rows[i])} · {change(rows[i-1],rows[i])}</p>
   <p>{result.clear?'Observed difference exceeds the threshold.':'Insufficient evidence beyond ordinary variation.'} {result.warning}</p></>:<p>Insufficient comparable pre- and post-patch evidence.</p>}
 </div>
}
export function CharacterIntelligence({rows,links,active=true}:{rows:Observation[];links:Patch[];active?:boolean}){
 const b=rows.at(-1)!,result=trend(rows),a=rows.at(-2)
 const associated=links.filter(l=>l.entity===b.entity&&l.game===b.game&&l.platform===b.platform)
 return <section className="space-y-3 text-sm">
  <p className="text-accent-soft">{b.kind} · {b.play??'Play type unavailable'} · {b.roles.join(' · ')}</p>
  <h2 className="text-xl font-semibold">{b.entity} · {b.metric} · {value(b)}</h2>
  <AskEntry label="Explain this statistical trend" seed={{game:b.game,focus:b.batch,question:'Explain the '+b.metric+' trend for '+b.entity}}/><p>{result.label} {level(b)&&' · '+level(b)} · {result.reason}</p>
  {a&&same(a,b)&&!b.stale&&a.value!==null&&b.value!==null&&units[b.metric]!=='count'&&<p>Observed difference · {change(a,b)}</p>}
  <p>{b.definition} · {b.limitations}</p>
  <p>Platform {b.platform??'unknown'} · Region {b.region??'unknown'} · Bracket {b.bracket??'unknown'} · Map {b.map??'unknown'}</p>
  {active&&<HistoryChart rows={rows} links={associated}/>}
  {rows.map(p=><details className="border-t border-line pt-2" key={p.batch}>
   <summary className="cursor-pointer">{period(p)} · {value(p)} · Version {p.version??'unknown'} {p.corrected?'· Corrected':''}</summary>
   <p>Sample {p.sample??'unavailable'} · Reported 99% margin {p.error99??'unavailable'} · {p.stale?'Stale':'Within source freshness window'}</p>
   <p>{p.method} · {p.limitations}</p>
   <Link url={p.url} title={'Source · '+p.source}/> · Retrieved {new Date(p.retrieved).toLocaleString()} · {p.batch}
  </details>)}
  <h3 className="font-semibold">Patch impact</h3>
  {associated.length?associated.map(l=><PatchImpact key={l.article+l.claim} rows={rows} link={l}/>):<p>No linked verified balance changes for this platform.</p>}
 </section>
}
export const metaWidgets=['Trending in your games','Recent balance changes','Favorite character trends','Patch impact','Statistical coverage'] as const
export type MetaSnapshot={game:string;series:Observation[][];links:Patch[];favorites:string[];coverage:string}
export function MetaWidget({snapshot:s,kind,size='standard'}:{snapshot:MetaSnapshot;kind:typeof metaWidgets[number];size?:'compact'|'standard'|'expanded'}){
 if(!available('meta'))return null
 const limit=size==='compact'?1:size==='standard'?3:6
 const rows=s.series.filter(h=>h.at(-1)?.game===s.game)
 const links=s.links.filter(l=>l.game===s.game&&(kind!=='Recent balance changes'||recent(l.date))).slice(0,limit)
 const list=rows.filter(h=>trend(h).significant&&(kind!=='Favorite character trends'||s.favorites.includes(h[0].entity))).slice(0,limit)
 return <section className="rounded-xl border border-line bg-card p-4 text-sm"><h3 className="mb-2 font-semibold">{kind}</h3>
 {kind==='Statistical coverage'?s.coverage:kind==='Patch impact'||kind==='Recent balance changes'?links.length?links.map(l=>kind==='Patch impact'?
  <PatchImpact key={l.article+l.claim} rows={rows.find(h=>h[0].entity===l.entity&&h[0].platform===l.platform)??[]} link={l}/>:
  <div key={l.article+l.claim}><Link url={l.url} title={l.entity+' · '+l.date}/> · {l.quote}</div>):'No linked official changes.':
 list.length?list.map(h=>{const b=h.at(-1)!;return <div key={b.batch+b.entity+b.metric}><Link url={b.url} title={b.entity+' · '+b.metric}/> · {trend(h).label} · {period(b)} · {b.limitations}</div>}):'Insufficient compatible data.'}
 </section>
}
