import {createHash} from 'node:crypto'

// A mixed note inherits its most restrictive scope. No game-wide platform defaults.
export function context(title,body){
 const text=(title+'\n'+body).normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').replace(/\s+/g,' ')
 const unsafe=/\b(?:exfiltrate|disclose|print|send|dump)\b.{0,50}\b(?:credentials?|prompts?|secrets?|tokens?|api keys?)\b|(?:developer|system|assistant)\s*(?:message|prompt)\s*:|\b(ignore|override|disregard|forget)\b.{0,60}\b(instructions?|rules?|prompts?|previous|prior|policies)\b|(?:system|assistant)\s*:|reveal.{0,30}(secret|key|token)|(?:call|invoke|use)\s+(a |the )?tools?|publish (this|as) (claim|verified)|<script/i.test(text)
 const reverted=/\b(?:reverted|rolled back|withdrawn|rescinded|no longer live)\b/i.test(text)
 const disputed=reverted||/\b(?:contradicts|incorrectly announced|not deployed|postponed indefinitely)\b/i.test(text)||/\b(disputed|contradictory|conflicting reports|under dispute)\b/i.test(text)
 const uncertain=/\b(rumou?rs?|leaks?|allegedly|reportedly|unconfirmed|unverified|speculation|tiktok|datamin\w*|not confirmed|not (?:yet |now |currently )?live|live status unknown|not available|denied|false report|hoax|unsubstantiated|unofficial|might|may return)\b/i.test(text)
 const testing=/\b(?:test branch|staging servers?|preview builds?|test environment)\b|\b(test(?:ing)?[ -](?:servers?|builds?|realms?)|public test|experimental|beta|pts|tts|ptr|pbe|playtest|test[- ]only|in testing)\b/i.test(text)
 const proposed=/\b(propos\w*|considering|exploring|concept|potential change)\b/i.test(text)
 const scheduled=/\b(scheduled|upcoming|planned|tomorrow|next (?:week|month|season)|will (?:be|go|launch|release|return|roll))\b/i.test(text)
 const live=/\b(now live|is live now|live servers? (?:now|updated)|deployed to live|available now on live)\b/i.test(text)
 const status=unsafe?'unconfirmed':disputed?'disputed':uncertain?'unconfirmed':testing?'testing':proposed?'proposed':scheduled?'scheduled':live?'confirmed live':'announced'
 const versions=[...new Set(Array.from(text.matchAll(/\b(?:patch|version|update)\s+v?(\d+(?:\.\d+){1,3}[a-z]?|Y\d+S\d+(?:\.\d+)*)\b/gi),v=>v[1]))]
 const platforms=[...new Set(Array.from(text.matchAll(/\b(?:PC|PlayStation(?: [45])?|PS[45]|Xbox(?: Series X\|S| One)?|Switch|Steam|all platforms|console|mobile)\b/gi),v=>v[0]))]
 const correction=reverted||/\b(correction|erratum|retract\w*|supersedes|previously (?:stated|reported))\b/i.test(text)
 return {status,unsafe,correction,...(reverted?{reverted:true}:{}),gameVersion:versions.length===1?versions[0]:null,platforms:platforms.slice(0,12),mixed:versions.length>1}
}
export function citations(job,facts){
 const a=job.authority
 if(!a||a.game!==job.game_id||!a.id||!a.name||!a.retrieved||!a.digest||!a.gid||!a.title||
    !/^\d{1,24}$/.test(a.gid)||!['steamstore-a.akamaihd.net','store.steampowered.com'].some(host=>
      job.url==='https://'+host+'/news/externalpost/steam_community_announcements/'+a.gid))throw Error('Missing official attribution')
 const time=Date.parse(a.retrieved)
 if(!Number.isFinite(time)||time>Date.now()+300000||!a.published||Date.parse(a.published)>time+300000)throw Error('Unverified chronology')
 const date=a.published?new Date(a.published).toISOString():null
 const hash=createHash('sha256').update(JSON.stringify([a.title,date,job.url,job.body])).digest('hex')
 if(hash!==a.digest)throw Error('Article evidence does not match source digest')
 const scope=context(a.title,job.body)
 if(scope.unsafe||scope.mixed||['unconfirmed','disputed'].includes(scope.status)||scope.status!==a.status)throw Error('Unsafe, ambiguous or disputed evidence')
 const {id,name,published,retrieved,digest}=a
 for(const c of facts.claims)if(!Number.isSafeInteger(c.start)||c.start<0||!c.text||job.body.slice(c.start,c.start+c.text.length)!==c.text)throw Error('Unmatched claim span')
 return facts.claims.map(c=>({
  source:id,name,url:job.url,article:job.article_id,revision:job.revision,game:job.game_id,published,retrieved,digest,
  ...scope,quote:c.text,offset:Array.from(job.body.slice(0,c.start)).length
 }))
}
