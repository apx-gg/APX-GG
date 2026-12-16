import {AskEntry} from './AskEntry.tsx'
import {CompetitiveWidget,type CompetitiveSnapshot} from './CompetitionViews.tsx'
import type {ReactNode} from 'react'
import {widgetRows,gameIntel,emptyBrief,type Channel,type Snapshot,type Widget,type WidgetSize} from './experience.ts'
import type {Ranked} from './personal.ts'

type Action={onArticle:(articleId:string,gameId:string)=>void}
const headings:Record<Widget,string>={
 'Daily briefing':'Daily briefing','Recently published':'Latest verified updates','Main game spotlight':'Your main game',
 'Important updates':'Important announcements','Continue reading':'Continue reading','Saved articles':'Saved intelligence'
}
function List({title,size,rows,onArticle,empty,children}:{title:string;size:WidgetSize;rows:Ranked[];empty:string;children?:ReactNode}&Action){
 return <section className="rounded-xl border border-line bg-card p-4" data-size={size}>
  <h3 className="mb-2 font-semibold">{title}</h3>
  {children}
  {!rows.length&&<p className="text-sm text-muted">{empty}</p>}
  {rows.map(({a,live,reasons})=><button key={a.id} className="block w-full border-t border-line py-2 text-left hover:text-accent-soft" onClick={()=>onArticle(a.id,a.game_id)}>
   {size!=='compact'&&<span className="block text-xs text-muted">{live?'Confirmed live':a.scope.status==='confirmed live'?'Official announcement':a.scope.status} · Revision {a.revision}</span>}
   {a.title}
   {size==='expanded'&&<span className="block text-xs text-muted">{reasons.join(' · ')}</span>}
  </button>)}
 </section>
}
// Both views take the same caller-owned snapshot. Neither opens a subscription or starts a request.
export function IntelWidget({snapshot,section,size='standard',onArticle}:{snapshot:Snapshot;section:Widget;size?:WidgetSize}&Action){
 const daily=section==='Daily briefing'
 if(snapshot.settings.hidden.includes(section)||daily&&snapshot.settings.frequency==='Off'||section==='Continue reading'&&!snapshot.settings.history)return null
 const rows=widgetRows(snapshot,section,size)
 return <List rows={rows} title={daily&&snapshot.settings.frequency==='Weekly'?'Weekly briefing':headings[section]} size={size} onArticle={onArticle}
  empty={daily?emptyBrief(snapshot.ready,snapshot.unavailable,snapshot.followed):'No matching updates.'}>
  {daily&&!!rows.length&&snapshot.unavailable>0&&<p>Some official sources are unavailable or stale.</p>}
 </List>
}
export function GameIntelligence({snapshot,gameId,channel,onArticle,competition}:{snapshot:Snapshot;gameId:string;channel:Channel;competition?:CompetitiveSnapshot}&Action){
 return <><List title={channel} size="expanded" rows={gameIntel(snapshot.rows,gameId,channel)} onArticle={onArticle} empty="No applicable verified updates."/>
 <AskEntry seed={{game:gameId,question:'Explain latest update'}}/>{channel==='Competitive'&&competition?.game===gameId&&<CompetitiveWidget snapshot={competition} kind="Upcoming matches" size="expanded"/>}</>
}
