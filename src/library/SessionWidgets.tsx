import {duration,summary,type RecordRow} from './gaming.ts'
export const elapsed=(ms:number|null)=>ms===null?'Duration unavailable':ms>=3600000?Math.floor(ms/3600000)+'h '+Math.floor(ms%3600000/60000)+'m':Math.floor(ms/60000)+'m '+Math.floor(ms%60000/1000)+'s'
export const panels=['Recent session','Continue your game','Weekly activity','Recent highlights','Performance trends','Session recap'] as const
export type Panel=typeof panels[number]
export function SessionWidget({kind,rows,open,highlights,fps,size='Standard'}:{
 kind:Panel;rows:RecordRow[];open:(r:RecordRow,play:boolean)=>void;highlights:(r:RecordRow)=>number;fps:(r:RecordRow)=>number|undefined;size?:'Compact'|'Standard'|'Expanded'
}){
 const list=rows.filter(r=>r.state==='Completed')
 const head=kind==='Recent highlights'?list.find(r=>highlights(r)>0):list[0]
 if(!head)return null
 const samples=list.filter(r=>r.game===head.game&&r.installation===head.installation&&fps(r)!=null).slice(0,5)
 if(kind==='Performance trends'&&samples.length<2)return null
 const value=kind==='Weekly activity'?elapsed(summary(rows).week):
  kind==='Recent highlights'?highlights(head)+' highlights · '+head.name:
  kind==='Performance trends'?samples.reverse().map(r=>Math.round(fps(r)!)).join(' → ')+' FPS':
  kind==='Continue your game'?head.name:head.name+' · '+elapsed(duration(head))
 return <button className="rounded-xl bg-white/5 px-4 py-3 text-left hover:bg-white/10" onClick={()=>open(head,kind==='Continue your game')}>
 <small className="block text-muted">{kind}</small><strong className="block">{value}</strong>
 {size!=='Compact'&&<span className="text-xs text-muted">{kind==='Weekly activity'?'APX tracked · last 7 days':kind==='Performance trends'?'Recent averages · conditions may differ':new Date(head.start).toLocaleString()}</span>}
 {size==='Expanded'&&<span className="block text-sm">{head.launch} · {head.source}</span>}</button>
}
