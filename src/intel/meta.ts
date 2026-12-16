import {matchTerms,type Effective} from './personal.ts'
export const kinds:Record<string,string[]>={siege:['Attacker','Defender','Weapon','Map'],cs2:['Weapon','Map','Team'],valorant:['Agent','Weapon','Map'],dota2:['Hero','Map']}
export const units={'Pick rate':'%','Ban rate':'%','Presence':'%','Win rate':'%','Win delta':'pp','Usage':'%','Competitive selection':'%','Pick count':'count','Ban count':'count','Win count':'count'} as const
export type Metric=keyof typeof units
export type Scope={start:string|null;end:string|null;version:string|null;platform:string|null;region:string|null;bracket:string|null;play:'Ranked'|'Professional'|'Public'|null;map:string|null}
export type Point={entity:string;kind:string;metric:Metric;definition:string;value:number|null;sample:number|null;error99:number|null;roles:string[]}
export type Data=Scope&{method:string;limitations:string;points:Point[]}
export type Source={id:string;game:string;owner:string;url:string;methodology:string;rights:string;hours:number;enabled:boolean;last_good:string|null;failure:string|null;official:boolean}
export type Batch={id:string;source:string;url:string;retrieved:string;data:Data;state:string;replaces:string|null}
export type Observation=Point&Scope&{batch:string;source:string;game:string;url:string;method:string;limitations:string;retrieved:string;stale:boolean;corrected:boolean}
export type Patch={article:string;revision:number;claim:number;game:string;entity:string;from:string;to:string;platform:string;date:string;quote:string;url:string}
const day=86400000
const stamp=(s:string|null)=>s?Date.parse(s):NaN
function check(ok:unknown):asserts ok{if(!ok)throw Error('Invalid statistical record')}
function label(v:unknown,max=100){
 check(typeof v==='string'&&v.length<=max&&v.trim().length>0&&v===v.trim()&&!/[<>\p{Cc}\p{Cf}]|https?:|ignore .*instructions?|system prompt|tool_call/iu.test(v))
}
const fields=(v:object,keys:string)=>check(Object.keys(v).sort().join(' ' )===keys.split(' ').sort().join(' '))
export function validate(game:string,d:Data,now=Date.now()){
 check(Object.hasOwn(kinds,game))
 fields(d,'start end version platform region bracket play map method limitations points')
 label(d.method,300);label(d.limitations,600)
 for(const v of [d.version,d.platform,d.region,d.bracket,d.map])if(v!==null)label(v)
 check([null,'Ranked','Professional','Public'].includes(d.play))
 for(const s of [d.start,d.end])if(s!==null)check(/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s).toISOString().slice(0,10)===s&&stamp(s)<=now)
 check((d.start===null&&d.end===null)||stamp(d.end)>stamp(d.start))
 check(Array.isArray(d.points)&&d.points.length>0&&d.points.length<=500)
 const seen=new Set()
 for(const p of d.points){
  fields(p,'entity kind metric definition value sample error99 roles')
  label(p.entity);label(p.definition,300)
  check(kinds[game].includes(p.kind)&&Object.hasOwn(units,p.metric))
  check(!['Win delta','Presence'].includes(p.metric)||game==='siege'&&['Attacker','Defender'].includes(p.kind))
  check(p.metric!=='Competitive selection'||d.play==='Professional')
  check(Array.isArray(p.roles)&&p.roles.length<=10)
  p.roles.forEach(v=>label(v))
  const unit=units[p.metric]
  check(p.sample===null||Number.isSafeInteger(p.sample)&&p.sample>0)
  check(p.error99===null||Number.isFinite(p.error99)&&p.error99>0&&p.error99<=100)
  check(p.value===null||Number.isFinite(p.value)&&(unit==='count'?Number.isSafeInteger(p.value)&&p.value>=0:p.value<=(100)&&p.value>=(unit==='pp'?-100:0)))
  const id=JSON.stringify([p.kind,p.entity.toLowerCase(),p.metric])
  check(!seen.has(id));seen.add(id)
 }
 return d
}
export function observations(s:Source,b:Batch,now=Date.now()):Observation[]{
 if(!s.enabled||s.id!==b.source||b.state!=='approved')return []
 const {points,...scope}=validate(s.game,b.data,now)
 const link=new URL(b.url),origin=new URL(s.url)
 check(link.protocol==='https:'&&link.origin===origin.origin&&!link.username&&!link.password&&!link.search&&!link.hash)
 check(Number.isFinite(stamp(b.retrieved))&&stamp(b.retrieved)<=now+300000)
 const ttl=s.hours*3600000
 const stale=!!s.failure||!s.last_good||!Number.isFinite(stamp(s.last_good))||now-stamp(s.last_good)>ttl||
   now-stamp(b.retrieved)>ttl||!!scope.end&&now-stamp(scope.end)>ttl
 return points.map(p=>({...scope,...p,source:s.id,batch:b.id,game:s.game,url:b.url,retrieved:b.retrieved,stale,corrected:!!b.replaces}))
}
export function same(a:Observation,b:Observation,character=false,patch=false){
 const keys:(keyof Observation)[]=['game','source','method','kind','metric','definition','play','platform','region','bracket']
 if(!character)keys.push('entity')
 if(!patch)keys.push('version')
 return keys.every(k=>!!a[k]&&a[k]===b[k])&&a.map===b.map&&!!a.map&&
  stamp(a.end)-stamp(a.start)===stamp(b.end)-stamp(b.start)&&
  (character?a.entity!==b.entity&&a.start===b.start&&a.end===b.end:a.end===b.start)
}
export function differences(a:number,b:number){
 return {points:b-a,relative:a===0?null:(b-a)/Math.abs(a)*100}
}
function margin(p:Observation){
 if(p.value===null||!p.sample||p.sample<1000||units[p.metric]==='count')return Infinity
 // Use provider uncertainty when required. Otherwise a conservative worst-case binomial 99% half-width.
 if(p.metric==='Win delta'&&!p.error99)return Infinity
 return Math.max(p.error99??0,129/Math.sqrt(p.sample))
}
function movement(a:Observation,b:Observation){
 if(b.value===null||a.value===null)return 0
 const delta=b.value-a.value
 return Math.abs(delta)>2+margin(a)+margin(b)?Math.sign(delta):0
}
export function trend(history:Observation[]){
 const b=history.at(-1),a=history.at(-2),prev=history.at(-3)
 const insufficient={label:'Insufficient data',reason:'Need adjacent equal windows, matching scope, current data and adequate samples.',significant:false}
 if(!a||!b||history.filter(r=>r.end===a.end||r.end===b.end).length!==2||!same(a,b)||b.stale||!Number.isFinite(margin(a)+margin(b)))return insufficient
 const direction=movement(a,b),delta=Math.abs(b.value!-a.value!)
 if(!direction)return delta+margin(a)+margin(b)<=2?{label:'Stable',reason:'The uncertainty range stays within ±2 percentage points.',significant:false}:
  {...insufficient,reason:'Observed difference does not clear the noise threshold.'}
 const emerging=direction>0&&prev&&same(prev,a)&&movement(prev,a)>0&&['Presence','Pick rate','Usage','Competitive selection'].includes(b.metric)
 const what=['Win rate','Win delta'].includes(b.metric)?'performance':b.metric==='Ban rate'?'ban frequency':'popularity'
 return {label:emerging?'Emerging':direction>0?'Rising':'Declining',reason:(direction>0?'Increasing ':'Decreasing ')+what+' beyond both uncertainty margins and 2 pp.'+(emerging?' Two consecutive increases.':''),significant:true}
}
export function level(p:Observation){
 if(p.stale||p.value===null||p.value-margin(p)<50)return null
 return p.metric==='Ban rate'?'Frequently banned':['Presence','Pick rate','Competitive selection'].includes(p.metric)?'Highly selected':null
}
export function impact(a:Observation,b:Observation,p:Patch){
 if(!same(a,b,false,true)||a.version!==p.from||b.version!==p.to||a.version===b.version||b.stale||
   b.game!==p.game||p.entity!==b.entity||b.platform!==p.platform||stamp(b.start)!==stamp(p.date)||
   !p.article||!p.quote||!p.url||!Number.isFinite(margin(a)+margin(b)))return null
 return {points:b.value!-a.value!,clear:movement(a,b)!==0,warning:'Observed across the patch boundary. This does not establish causation.'}
}
export function relevance(row:Observation,p:Effective,followed:string[]){
 const preferences=matchTerms(row.entity+' '+row.roles.join(' '),p)
 const competitive=row.play==='Professional'||row.play==='Ranked'
 return (followed.includes(row.game)?8:0)+(row.platform&&p.platforms.includes(row.platform)?5:0)+
  (preferences.length?10:0)+(competitive&&p.styles.includes('Competitive')?4:0)+(p.topics.includes(row.metric)?4:0)
}
export function scale(rows:Observation[]){
 const unit=units[rows[0].metric],min=unit==='pp'?-100:0,max=unit==='count'?Math.max(1,...rows.map(p=>p.value??0)):100
 return {min,max,unit,position:(v:number|null)=>v===null?null:(v-min)/(max-min)*100}
}
export function evidence(p:Observation){
 return Object.freeze({record:p.batch,game:p.game,kind:p.kind,error99:p.error99,corrected:p.corrected,source:p.source,url:p.url,entity:p.entity,metric:p.metric,unit:units[p.metric],definition:p.definition,
  value:p.value,sample:p.sample,start:p.start,end:p.end,version:p.version,region:p.region,platform:p.platform,bracket:p.bracket,play:p.play,map:p.map,
  retrieved:p.retrieved,method:p.method,limitations:p.limitations,stale:p.stale})
}
export const period=(p:Observation)=>p.start&&p.end?p.start+' – '+p.end+' (end exclusive)':'Collection period unavailable'
export const value=(p:Observation)=>p.value===null?'Unavailable':p.value+' '+units[p.metric]
export const timestamp=stamp
export const recent=(s:string)=>Date.now()-stamp(s)<7*day&&stamp(s)<=Date.now()


export function histories(rows:Observation[]){
 const groups=new Map<string,Observation[]>()
 for(const p of rows){
  const key=JSON.stringify([p.source,p.game,p.entity,p.kind,p.metric,p.map,p.platform,p.region,p.bracket,p.play,p.definition,p.method])
  if(!groups.has(key))groups.set(key,[])
  groups.get(key)!.push(p)
 }
 return [...groups.values()].map(series=>series.sort((a,b)=>stamp(a.end??a.retrieved)-stamp(b.end??b.retrieved)))
}
export function plot(rows:Observation[]){
 const axis=scale(rows)
 const start=stamp(rows[0].start),end=stamp(rows.at(-1)!.end)
 const x=(date:string|null)=>date&&Number.isFinite(start)&&end>start?(stamp(date)-start)/(end-start)*100:null
 const dots=rows.map((r,i)=>({x:x(r.end),y:axis.position(r.value),joined:i>0&&r.value!==null&&rows[i-1].value!==null&&same(rows[i-1],r)}))
 return {axis,x,dots}
}
export const alertTypes=['Trend','Emerging','Report','Correction','Balance']
export function alerts(series:Observation[],s:Source,p:Effective,links:Patch[],enabled:string[]){
 const b=series.at(-1)
 if(!b||b.stale||!s.enabled||s.failure||b.value===null||b.source!==s.id||!b.platform||!p.platforms.includes(b.platform)||!b.version||!b.end||!recent(b.retrieved))return []
 const result=trend(series)
 return enabled.filter(type=>{
  if(type==='Trend')return result.significant&&result.label!=='Emerging'
  if(type==='Emerging')return result.label==='Emerging'&&matchTerms(b.entity,{...p,roles:[],equipment:[]}).length>0
  if(type==='Correction')return b.corrected
  if(type==='Report')return s.official
  return type==='Balance'&&links.some(l=>l.game===b.game&&l.entity===b.entity&&l.to===b.version&&l.platform===b.platform&&recent(l.date))
 })
}
