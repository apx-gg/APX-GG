import type {Article} from './feed.ts'

export function distinct<T extends Pick<Article,'id'|'revision'>>(items:T[]){
 const byId=new Map<string,T>()
 for(const a of items)if((byId.get(a.id)?.revision??-1)<a.revision)byId.set(a.id,a)
 return [...byId.values()]
}
export function published(value:string|null,now=Date.now()){
 const time=Date.parse(value??'')
 if(!Number.isFinite(time))return 'Date unavailable'
 const elapsed=now-time
 if(elapsed>=0&&elapsed<604800000){
  const step=elapsed<3600000?60000:elapsed<86400000?3600000:86400000
  return elapsed<60000?'Just now':new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}).format(-Math.floor(elapsed/step),step===60000?'minute':step===3600000?'hour':'day')
 }
 return new Date(time).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})
}
export function release(a:Article,live=false){
 if(a.scope.reverted)return 'Reverted'
 if(a.scope.correction||a.state==='corrected')return 'Correction'
 return a.scope.status==='confirmed live'?(live?'Confirmed live':'Announced'):a.scope.status
}
