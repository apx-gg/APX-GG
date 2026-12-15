import {createHash} from 'node:crypto'

// A mixed note inherits its most restrictive scope. No game-wide platform defaults.
export function context(title,body){
 const text=(title+'\n'+body).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\s+/g,' ')
 const unsafe=/\b(ignore|override|disregard|forget)\b.{0,60}\b(instructions?|rules?|prompts?|previous|prior|policies)\b|(?:system|assistant)\s*:|reveal.{0,30}(secret|key|token)|(?:call|invoke|use)\s+(a |the )?tools?|publish (this|as) (claim|verified)|<script/i.test(text)
 const disputed=/\b(disputed|contradictory|conflicting reports|under dispute)\b/i.test(text)
 const uncertain=/\b(rumou?rs?|leaks?|allegedly|reportedly|unconfirmed|unverified|speculation|tiktok|datamin\w*|not confirmed|not (?:yet |now |currently )?live|live status unknown|not available|denied|false report|hoax|unsubstantiated|unofficial|might|may return)\b/i.test(text)
 const testing=/\b(test(?:ing)?[ -](?:servers?|builds?|realms?)|public test|experimental|beta|pts|tts|ptr|pbe|playtest|test[- ]only|in testing)\b/i.test(text)
 const proposed=/\b(propos\w*|considering|exploring|concept|potential change)\b/i.test(text)
 const scheduled=/\b(scheduled|upcoming|planned|tomorrow|next (?:week|month|season)|will (?:be|go|launch|release|return|roll))\b/i.test(text)
 const live=/\b(now live|is live now|live servers? (?:now|updated)|deployed to live|available now on live)\b/i.test(text)
 const status=unsafe?'unconfirmed':disputed?'disputed':uncertain?'unconfirmed':testing?'testing':proposed?'proposed':scheduled?'scheduled':live?'confirmed live':'announced'
 const versions=[...new Set(Array.from(text.matchAll(/\b(?:patch|version|update)\s+v?(\d+(?:\.\d+){1,3}[a-z]?|Y\d+S\d+(?:\.\d+)*)\b/gi),v=>v[1]))]
 const platforms=[...new Set(Array.from(text.matchAll(/\b(?:PC|PlayStation(?: [45])?|PS[45]|Xbox(?: Series X\|S| One)?|Switch|Steam|all platforms|console|mobile)\b/gi),v=>v[0]))]
 const correction=/\b(correction|erratum|retract\w*|supersedes|previously (?:stated|reported))\b/i.test(text)
 return {status,unsafe,correction,gameVersion:versions.length===1?versions[0]:null,platforms:platforms.slice(0,12),mixed:versions.length>1}
}
export function citations(job,facts){
 const a=job.authority
 if(!a||a.game!==job.game_id||!a.id||!a.name||!a.retrieved||!a.digest||!a.gid||!a.title||
    !/^\d{1,24}$/.test(a.gid)||!['steamstore-a.akamaihd.net','store.steampowered.com'].some(host=>
      job.url==='https://'+host+'/news/externalpost/steam_community_announcements/'+a.gid))throw Error('Missing official attribution')
 const date=a.published?new Date(a.published).toISOString():null
 const hash=createHash('sha256').update(JSON.stringify([a.title,date,job.url,job.body])).digest('hex')
 if(hash!==a.digest)throw Error('Article evidence does not match source digest')
 const scope=context(a.title,job.body)
 if(scope.unsafe||scope.mixed||['unconfirmed','disputed'].includes(scope.status)||scope.status!==a.status)throw Error('Unsafe, ambiguous or disputed evidence')
 const {id,name,published,retrieved,digest}=a
 return facts.claims.map(c=>({
  source:id,name,url:job.url,article:job.article_id,revision:job.revision,game:job.game_id,published,retrieved,digest,
  ...scope,quote:c.text,offset:Array.from(job.body.slice(0,c.start)).length
 }))
}
