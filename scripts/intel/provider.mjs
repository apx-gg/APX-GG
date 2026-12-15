import {context} from './integrity.mjs'
import {createHash} from 'node:crypto'

const rules = {
  'Patch notes': /patch|release notes|update notes/i,
  Hotfix: /hotfix/i, Balance: /balance|buffs?|nerfs?/i,
  Gameplay: /gameplay|mechanics/i, Ranked: /ranked|matchmaking/i,
  Competitive: /competitive|esports|tournament|major\b|championship/i,
  Maintenance: /maintenance|downtime/i, 'Known issues': /known issues|bugs?/i,
  Developer: /dev(eloper)? (blog|update|diary|letter)/i,
  Events: /\bevents?\b|festival/i, Security: /security|anti[- ]?cheat/i
}
export function endpoint(app){
  if (!Number.isSafeInteger(app)||app<=0) throw Error('Invalid Steam identity')
  return 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid='+app+'&count=20&maxlength=0&feeds=steam_community_announcements'
}
export function extract(payload,app,now=Date.now()){
  const data=payload?.appnews
  if(data?.appid!==app||!Array.isArray(data.newsitems)||data.newsitems.length>20) throw Error('Invalid news envelope')
  const seen=new Map()
  for(const item of data.newsitems){
    const {gid,title,date,url,contents}=item
    if(item.appid!==app||item.feedname!=='steam_community_announcements'||item.feed_type!==1||
      typeof gid!=='string'||!/^\d{1,24}$/.test(gid)||
      !['steamstore-a.akamaihd.net','store.steampowered.com'].some(host=>url==='https://'+host+'/news/externalpost/steam_community_announcements/'+gid)||
      typeof title!=='string'||!title.trim()||title.length>400||/[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(title)||
      typeof contents!=='string'||(date!=null&&(!Number.isSafeInteger(date)||date<=0||date>now/1000+300))) throw Error('Rejected article metadata')
    const clean=title.normalize('NFC').trim().replace(/\s+/g,' ')
    const categories=Object.keys(rules).filter(k=>rules[k].test(clean))
    const published=date==null?null:new Date(date*1000).toISOString()
    const digest=createHash('sha256').update(JSON.stringify([clean,published,url,contents])).digest('hex')
    if(seen.has(gid)&&seen.get(gid).digest!==digest) throw Error('Ambiguous revision')
    seen.set(gid,{gid,title:clean,published,url,digest,scope:context(clean,contents),categories:categories.length?categories:['Game news']})
  }
  return [...seen.values()]
}

export async function retrieve(source,request=fetch,includeEvidence=false){
  const url=endpoint(source.app_id)
  if(source.url!==url||source.method!=='steam'||!source.enabled||!source.verified)throw Error('Unapproved source')
  const headers={Accept:'application/json'}
  if(source.etag)headers['If-None-Match']=source.etag
  if(source.modified)headers['If-Modified-Since']=source.modified
  const res=await request(url,{headers,redirect:'error',signal:AbortSignal.timeout(12000)})
  if(res.status===304&&(source.etag||source.modified))return {unchanged:true,items:[]}
  const reader=res.body?.getReader()
  try{
    if(res.status!==200){
      const retry=res.headers.get('retry-after')
      const delay=retry&&(/^\d+$/.test(retry)?Number(retry):Math.ceil((Date.parse(retry)-Date.now())/1000))
      throw Object.assign(Error('HTTP '+res.status),{delay:Number.isFinite(delay)?delay:0})
    }
    if(!reader||!/^application\/json\b/i.test(res.headers.get('content-type')||''))throw Error('Unexpected media type')
    const chunks=[]
    let size=0
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      if((size+=value.length)>1048576)throw Error('Response too large')
      chunks.push(value)
    }
    const data=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)))
    const items=extract(data,source.app_id)
    if(includeEvidence)for(const item of items){
      const raw=data.appnews.newsitems.find(row=>row.gid===item.gid).contents
      item.evidence=Buffer.byteLength(raw)<=64000&&!raw.includes('\0')?raw:''
    }
    return {items,etag:res.headers.get('etag'),modified:res.headers.get('last-modified')}
  }finally{await reader?.cancel().catch(()=>{});reader?.releaseLock()}
}

export async function runBatch(jobs,finish,request=fetch,includeEvidence=false){
  const failures=[]
  for(const job of jobs){
    let result
    try{result=await retrieve(job,request,includeEvidence)}
    catch(error){
      result={failure:/^HTTP \d{3}$/.test(error.message)?error.message:'Transport or validation failure',delay:Math.max(0,error.delay||0)}
      failures.push(job.id)
    }
    try{await finish(job,result)}catch{
      if(!failures.includes(job.id))failures.push(job.id)
      // A lost acknowledgement cannot overwrite a completed lease.
      if(!result.failure)try{await finish(job,{failure:'Could not store batch',delay:0})}catch{/* lease expires */}
    }
  }
  return failures
}
