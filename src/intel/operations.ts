type Slot={controller:AbortController;promise:Promise<unknown>;readers:number;until:number;ready:boolean}
export class RevisionCache{
 private slots=new Map<string,Slot>()
 hits=0;misses=0;ttl=60000
 private max:number
 constructor(max=16){this.max=max}
 cached(scope:string,key:string){
  const slot=this.slots.get(JSON.stringify([scope,key]))
  return slot?.ready&&slot.until>Date.now()?slot.promise:undefined
 }
 get size(){return this.slots.size}
 clear(){
  for(const s of this.slots.values())s.controller.abort()
  this.slots.clear()
 }
 async read<T>(scope:string,key:string,signal:AbortSignal,load:(signal:AbortSignal)=>Promise<T>):Promise<T>{
  signal.throwIfAborted()
  const id=JSON.stringify([scope,key])
  let slot=this.slots.get(id)
  if(slot&&slot.ready&&slot.until<=Date.now()){this.slots.delete(id);slot=undefined}
  if(!slot){
   if(this.slots.size>=this.max){
    const first=[...this.slots].find(([,s])=>s.ready)
    if(!first)throw Error('Cache busy')
    this.slots.delete(first[0])
   }
   const controller=new AbortController()
   const next:Slot={controller,readers:0,ready:false,until:0,promise:Promise.resolve()}
   this.misses++
   next.promise=Promise.resolve().then(()=>{controller.signal.throwIfAborted();return load(controller.signal)}).then(data=>{
    controller.signal.throwIfAborted();next.ready=true;next.until=Date.now()+this.ttl;return data
   }).catch(e=>{if(this.slots.get(id)===next)this.slots.delete(id);throw e})
   slot=next;this.slots.set(id,slot)
  }else this.hits++
  const s=slot
  s.readers++
  return new Promise<T>((resolve,reject)=>{
   let done=false
   const release=()=>{
    if(done)return
    done=true;signal.removeEventListener('abort',abort);s.controller.signal.removeEventListener('abort',abort)
    if(--s.readers===0&&!s.ready){
     if(this.slots.get(id)===s)this.slots.delete(id)
     s.controller.abort()
    }
   }
   function abort(){release();reject(new DOMException('Cancelled','AbortError'))}
   signal.addEventListener('abort',abort,{once:true});s.controller.signal.addEventListener('abort',abort,{once:true})
   s.promise.then(data=>{release();resolve(data as T)},e=>{release();reject(e)})
  })
 }
}
export const intelligence=new RevisionCache()
export function suspended(p:{game:boolean;optional:boolean;profile?:string}){
 return p.game||!p.optional||p.profile==='Gaming Priority'||p.profile==='Low Resource'
}
export type Clock={zone?:string;quietStart?:number;quietEnd?:number;briefHour?:number}
export function windowOpen(c:Clock,now=new Date(),brief=false,last?:string|null,weekly=false){
 try{
  const fmt=new Intl.DateTimeFormat('en-US',{timeZone:c.zone||undefined,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',hourCycle:'h23'})
  const parts=(d:Date)=>Object.fromEntries(fmt.formatToParts(d).map(p=>[p.type,Number(p.value)]))
  const local=parts(now),h=local.hour,start=c.quietStart??0,end=c.quietEnd??0
  if(start<end?h>=start&&h<end:h>=start&&start!==end||h<end&&start!==end)return false
  if(!brief)return true
  if(h<(c.briefHour??0))return false
  const day=(p:Record<string,number>)=>Date.UTC(p.year,p.month-1,p.day)
  return !last||day(local)-day(parts(new Date(last)))>=(weekly?7:1)*86400000
 }catch{return false}
}
export type Health={enabled:boolean;authorized:boolean;attempted?:string;success?:string;failures:number;ttl:number;last_error?:string;paused?:boolean}
export function health(s:Health,now=Date.now()){
 if(!s.enabled)return 'Disabled'
 if(!s.authorized||s.last_error==='authorization')return 'Unauthorized'
 if(s.last_error==='rate limited')return 'Rate limited'
 if(!s.success||!Number.isFinite(Date.parse(s.success)))return 'Unavailable'
 if(s.failures||s.paused)return 'Degraded'
 const age=now-Date.parse(s.success)
 return age>s.ttl*120000?'Stale':age>s.ttl*60000?'Delayed':'Healthy'
}
export const fields=['daily active %','conversations per active user','tokens per conversation','research %','research token multiplier','price per million tokens','shared articles per day','tokens per article','cache hit %','infrastructure per month','external services per month'] as const
export function project(users:number,v:string[]){
 if(!Number.isSafeInteger(users)||users<=0||v.length!==fields.length||v.some((x,i)=>!x.trim()||!Number.isFinite(+x)||+x<0||([0,3,8].includes(i)&&+x>100)))return null
 const [active,average,tokens,research,mult,price,articles,shared,hits,infra,services]=v.map(Number)
 const dau=users*active/100,chats=dau*average,processed=articles*(1-hits/100)
 const daily=(infra+services)/30+(processed*shared+chats*tokens*(1+research/100*(mult-1)))*price/1e6
 return Number.isFinite(daily*30)?[daily,daily*30,dau?daily/dau:null,chats?daily/chats:null,processed?daily/processed:null]:null
}
