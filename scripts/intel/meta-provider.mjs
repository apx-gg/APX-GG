import {validate} from '../../src/intel/meta.ts'
export const dotaURL='https://api.opendota.com/api/heroStats'
export function parseHeroes(data){
 if(!Array.isArray(data)||data.length<1||data.length>166)throw Error('Unsupported hero response')
 const metrics=[['pro_pick','Pick count'],['pro_win','Win count'],['pro_ban','Ban count']]
 const points=data.flatMap(hero=>{
  if(!Number.isSafeInteger(hero.id)||hero.id<=0||hero.pro_win>hero.pro_pick)throw Error('Invalid hero identity or counts')
  return metrics.map(([field,metric])=>({entity:hero.localized_name,kind:'Hero',metric,definition:'OpenDota heroStats · '+field+' as supplied for recent professional matches',
    roles:[],value:hero[field]??null,error99:null,sample:null}))
 })
 return validate('dota2',{start:null,end:null,version:null,platform:null,region:null,bracket:null,play:'Professional',map:null,
  method:'OpenDota heroStats professional counts',limitations:'Recent matches only. Exact period, version, coverage and match denominator unavailable. Counts cannot establish rates or trends.',points})
}
export async function fetchHeroes(request=fetch){
 const response=await request(dotaURL,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}})
 const reader=response.body?.getReader()
 try{
  if(!reader||!response.ok||!response.headers.get('content-type')?.startsWith('application/json'))throw Error('OpenDota unavailable')
  let size=0
  const chunks=[]
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   if((size+=value.length)>2000000)throw Error('Response too large')
   chunks.push(value)
  }
  return parseHeroes(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))))
 }finally{await reader?.cancel().catch(()=>{});reader?.releaseLock()}
}
