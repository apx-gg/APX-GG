import {citations,context} from './integrity.mjs'
export const version='patch-1.rules-1'
export const terms={
 siege:{Operator:/\b(operator|attacker|defender|entry fragging|support|roaming|anchoring|site execution|utility|breach|reinforcement)s?\b/i},
 cs2:{Economy:/\b(buy round|eco round|loss bonus|defuse kit|bombsite|terrorist|counter-terrorist)s?\b/i},
 valorant:{Agent:/\b(agent|controller|initiator|sentinel|duelist|ultimate|spike plant)s?\b/i}
}
const general={
 Character:/\b(character|hero|heroes|champion)s?\b/i,Equipment:/\b(weapon|equipment|rifle|pistol|grenade|loadout)s?\b/i,
 Ability:/\b(abilit(y|ies)|gadget|cooldown|skill)s?\b/i,Map:/\b(map|environment|terrain|level|spawn)s?\b/i,
 Movement:/\b(movement|sprint|jump|walking|speed|slide)\w*\b/i,Health:/\b(damage|health|hp|armor)\b/i,
 Accuracy:/\b(recoil|accuracy|spread)\b/i,Ranked:/\b(rank(ed)?|rating|ladder)\b/i,
 Matchmaking:/matchmaking|queue times?/i,Competition:/\b(competitive|esports|tournament|overtime|ruleset)\b/i,
 Performance:/\b(performance|fps|frame[- ]?time|stutter|optimization|memory usage)\b/i,
 Fix:/\b(fix(ed|es)?|resolved|bug)\b/i,Security:/\b(security|anti[- ]?cheat)\b/i,
 Accessibility:/accessibility|colorblind|subtitles/i,Interface:/\b(ui|hud|menu|interface)\b/i,
 Cosmetic:/\b(skin|cosmetic|outfit)s?\b/i,Known:/known issues?|unresolved/i,
 Gameplay:/gameplay|balance|rework/i
}
const numeric=/[+-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:[ \t]?(?:%|°C|ms\b|seconds?\b|secs?\b|s\b|minutes?\b|m\/s\b|m\b|hp\b|fps\b|hz\b|px\b|rounds?\b|points?\b|degrees?\b))?/gi
const risk=/ignore (all |any )?(prior|previous)|system prompt|developer message|call (a |the )?tool|api[_ ]?key|<\/?\w|https?:|[\u202a-\u202e\u2066-\u2069]/i
function assessment(tags,line){
 const has=(...keys)=>keys.some(k=>tags.includes(k))
 if(has('Known'))return ['Informational announcement','Low','Unresolved issue, not a confirmed fix']
 if(has('Fix'))return ['Bug fix','Moderate','A fix is listed']
 if(has('Competition','Ranked','Matchmaking'))return ['Competitive relevance','High','Ranked or competition rules are mentioned']
 if(has('Performance'))return ['Performance relevance','Moderate','Performance is mentioned, with no independent benchmark']
 if(has('Cosmetic'))return ['Cosmetic update','Low','Visual item mentioned']
 if(has('Accessibility','Interface')&&/improv|easier|added/i.test(line))return ['Quality-of-life improvement','Moderate','Access or interface change']
 if(/overhaul|major gameplay|rework/i.test(line))return ['Major gameplay change','High','Source describes a rework or major change']
 if(/balance|nerf|buff|increased|decreased|reduced/i.test(line))return ['Balance adjustment','Moderate','Source describes a tuning change']
 return ['Informational announcement','Low','No stronger impact established']
}
export function extractChanges(source,max=24000){
 const {body,game_id,article_id,revision,url}=source
 if(typeof body!=='string'||!body.trim()||Buffer.byteLength(body)>max||!article_id||!Number.isInteger(revision)||!/^https:\/\//.test(url))throw Error('Missing or oversized evidence')
 const scope=context(source.authority?.title||'',body)
 if(scope.unsafe||['disputed','unconfirmed'].includes(scope.status))throw Error('Untrusted or disputed information')
 if(risk.test(body))throw Error('Untrusted formatting or instruction detected')
 const claims=[],issues=[],seen=new Map(),polarity=new Map()
 // Replace layout markers with equal-width whitespace so original UTF-16 offsets survive.
 // Never fetch embedded media. A title or visually encoded change is not evidence.
 const layout=body.replace(/\[(?:\/?(?:list|p|h[1-6])|\*)\]/gi,m=>'\n'.repeat(m.length))
 const schema={...general,...(Object.hasOwn(terms,game_id)?terms[game_id]:{})}
 let known=false
 for(const match of layout.matchAll(/[^\r\n]+/g)){
  // Strip only edge list markup. Interior formatting cannot change offsets.
  const text=match[0].trim().replace(/^(?:\[list\]|\[\*\]|\[b\])+|(?:\[\/list\]|\[\/b\])+$/gi,'').trim()
  if(!text||/^\[img\]\{STEAM_CLAN_LOC_IMAGE\}\/[\w/.%-]+\[\/img\]$/i.test(text))continue
  if(/^\[?\s*(?:gameplay|maps|balance|bug fixes|weapons|performance|patch notes|competitive|general)\s*\]?:?$/i.test(text)){known=false;continue}
  const start=match.index+match[0].indexOf(text)
  if(/^\[?\s*(known issues?|unresolved)\s*\]?:?$/i.test(text)){known=true;continue}
  if(text.length>300||/[\[\]{}]|\p{Cc}/u.test(text)){issues.push('Unsupported formatting at '+start);continue}
  const tags=Object.keys(schema).filter(k=>schema[k].test(text))
  if(known&&!tags.includes('Known'))tags.push('Known')
  if(!tags.length||(!tags.includes('Known')&&!/\b(added|removed|changed|increased|reduced|decreased|updated|fixed|resolved|improved|adjusted|reworked|now|from|disabled|enabled|introduced|corrected)\b|→|->/i.test(text))){
   issues.push('Unclassified text at '+start);continue
  }
  const values=[...text.matchAll(numeric)].map(m=>{
   const number=m[0].match(/^[+-]?(?:\d+(?:[.,]\d+)*|\.\d+)/)[0]
   return {literal:m[0],number,unit:m[0].slice(number.length).trim()||null,offset:start+m.index}
  })
  const arrow=new RegExp('('+numeric.source+')\\s*(?:→|->)\\s*('+numeric.source+')(?=\\s|[.,;)]|$)','i').exec(text)
  const pair=new RegExp('\\bfrom\\s+('+numeric.source+')\\s+(?:to|→)\\s+('+numeric.source+')(?=\\s|[.,;)]|$)','i').exec(text)??arrow
  const previous=pair?.[1]??null,updated=pair?.[2]??null
  let comparison=null
  if(pair){
   const subject=text.slice(0,pair.index).toLowerCase().replace(/\b(increased|reduced|decreased|changed|adjusted)\b/g,'').trim()
   const direction=/increased/i.test(text)?1:/decreased|reduced/i.test(text)?-1:0
   const [a,b]=[previous,updated].map(parseFloat)
   if(!Number.isFinite(a)||!Number.isFinite(b)||!subject||values.length!==2||/[,\u2013]/.test(text)||previous.replace(/^[+.\d-]+/,'')!==updated.replace(/^[+.\d-]+/,'')||
     direction&&(b-a)*direction<=0||seen.has(subject)&&seen.get(subject)!==pair[0])issues.push('Conflicting or ambiguous values at '+start)
   seen.set(subject,pair[0])
   comparison={subject,kind:'numeric',result:updated}
  }else if(values.length&&/\bfrom\b|→|->/i.test(text))issues.push('Ambiguous range at '+start)
  if(/\b(?:may|might|possibly|not yet|planned|will|could|not changed|no longer planned)\b/i.test(text)&&!tags.includes('Known'))issues.push('Uncertain wording at '+start)
  const opposite=/^(.+?)\s+(?:is |was |now )?(enabled|disabled|added|removed|available|unavailable)[.!]?$/i.exec(text)
  if(opposite){
   const subject=opposite[1].toLowerCase(),positive=/^(enabled|added|available)$/i.test(opposite[2])
   if(polarity.has(subject)&&polarity.get(subject)!==positive)issues.push('Contradictory statements at '+start)
   polarity.set(subject,positive)
   comparison={subject,kind:'availability',result:positive}
  }
  const [impact,relevance,reason]=assessment(tags,text)
  claims.push({id:claims.length,start,end:start+text.length,text,tags,values,previous,updated,impact,relevance,reason,comparison})
  if(claims.length>40)throw Error('Too many claims')
 }
 if(claims.reduce((n,c)=>n+c.text.length,0)>3500)issues.push('Excerpt limit exceeded')
 if(!claims.length)issues.push('No supported factual changes')
 const facts={version,article_id,revision,game_id,url,claims,issues:issues.slice(0,20)}
 if(source.authority){
  const refs=citations(source,facts)
  claims.forEach((c,i)=>{c.citation=refs[i]})
 }
 return facts
}
function exact(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw Error('Unsupported response fields')
}
function references(ids,allowed,all=false){
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!allowed.includes(id))||(all&&ids.length!==allowed.length))throw Error('Unsupported or omitted claim reference')
}
export function candidates(facts){
 const ids=facts.claims.map(c=>c.id)
 const eligible=(...tags)=>facts.claims.filter(c=>(!c.citation||c.citation.status==='confirmed live')&&!c.tags.includes('Known')&&tags.some(t=>c.tags.includes(t))).map(c=>c.id)
 return {version,summary:[...ids].sort((a,b)=>['High','Moderate','Low'].indexOf(facts.claims[a].relevance)-['High','Moderate','Low'].indexOf(facts.claims[b].relevance)).slice(0,3),
  competitive:eligible('Ranked','Competition','Matchmaking','Economy'),casual:eligible('Map','Movement','Accessibility','Interface','Gameplay'),
  creator:eligible('Cosmetic','Map','Interface','Character','Agent','Operator'),practice:eligible('Movement','Ability','Map','Accuracy')}
}
export function validatePlan(plan,facts){
 const allowed=candidates(facts)
 exact(plan,Object.keys(allowed))
 if(plan.version!==version)throw Error('Schema mismatch')
 for(const key of Object.keys(allowed).slice(1))references(plan[key],allowed[key],true)
 return plan
}
export function verify(source,facts,plan,verdict,max){
 const rebuilt=extractChanges(source,max)
 if(JSON.stringify(rebuilt)!==JSON.stringify(facts)||facts.issues.length||
 facts.claims.some(c=>source.body.slice(c.start,c.end)!==c.text))throw Error('Evidence mismatch or missing coverage')
 validatePlan(plan,facts)
 // Independent literal check against the original span, separate from schema validation.
 for(const c of facts.claims){
  const excerpt=source.body.substring(c.start,c.end)
  for(const v of c.values)if(!source.body.startsWith(v.literal,v.offset)||v.offset<c.start||v.offset+v.literal.length>c.end)throw Error('Unsupported value')
  if(c.previous!==null&&(excerpt.indexOf(c.previous)<0||excerpt.lastIndexOf(c.updated)<=excerpt.indexOf(c.previous)))throw Error('Invalid value order')
 }
 exact(verdict,['version','checked','supported'])
 references(verdict.checked,facts.claims.map(c=>c.id),true)
 if(verdict.version!==version||verdict.supported!==true)throw Error('Independent review did not confirm support')
}
function advice(key,claim){
 const has=t=>claim.tags.includes(t)
 if(key==='practice'&&has('Map'))return 'Walk the changed area in a practice session and check familiar routes.'
 if(key==='practice'&&has('Movement'))return 'Recheck familiar movement timings in practice.'
 if(key==='practice'&&has('Ability'))return 'Try the changed ability in practice to check its behavior.'
 if(key==='competitive'&&has('Matchmaking'))return 'Review the updated matchmaking conditions before joining a ranked queue.'
 if(key==='creator'&&has('Interface'))return 'Check whether your interface guide still matches the updated menus.'
 return messages[key]
}
const messages={
 competitive:'Check whether this affects your ranked or tournament preparation.',
 casual:'Review this change before your next casual session.',
 creator:'Consider showing this change in a before-and-after demonstration.',
 practice:'Try this change in a practice session before relying on it in a match.'
}
export function render(facts,plan){
 validatePlan(plan,facts)
 return Object.fromEntries(Object.entries(messages).map(([key])=>[key,plan[key].map(id=>({id,message:advice(key,facts.claims[id])}))]))
}

