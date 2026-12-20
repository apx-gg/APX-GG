export type Game={publisher?:string;id:string;title:string;aliases:string[];competitive_url:string|null}
export type Source={id:string;game_id:string;name:string;url:string;category:string;method:string;minutes:number;limitation:string;verified:boolean;enabled:boolean;attempted:string|null;succeeded:string|null;failures:number;due:string}
export type Scope={status:string;gameVersion:string|null;platforms:string[];correction:boolean;reverted?:boolean}
export type Article={scope:Scope;id:string;game_id:string;source_id:string;title:string;url:string;published:string|null;retrieved:string;categories:string[];state:string;revision:number;intel_saved:{article_id:string}[]}
export type Preferences={game_id:string;following:boolean}
export type Job={source_id:string;started:string;finished:string|null;failure:string|null;duplicates:number;additions:number;revisions:number}
export type Revision={article_id:string;revision:number;recorded:string;snapshot:Article}
export const patch=['Patch notes','Hotfix','Balance','Gameplay','Ranked']
export function selections(games:Game[],ids:string[],answers:string[],overrides:Preferences[]){
 const names=new Set(answers.map(v=>v.toLowerCase()))
 return games.filter(g=>overrides.find(p=>p.game_id===g.id)?.following??
 (ids.includes(g.id)||[g.title,...g.aliases].some(v=>names.has(v.toLowerCase())))).map(g=>g.id)
}
export function ranked<T extends {categories:string[]}>(articles:T[],styles:string[]){
 const interests=new Set(styles.flatMap(s=>s==='Competitive'?['Competitive','Ranked','Balance']:s==='Creating content'?['Events','Developer','Patch notes']:s==='Casual'?['Events','Gameplay','Game news']:[]))
 const score=(a:T)=>a.categories.filter(c=>interests.has(c)).length
 return [...articles].sort((a,b)=>score(b)-score(a))
}
export function availability(s:Source,now=Date.now()){
 if(s.method==='link')return 'Reference only'
 if(!s.verified)return 'Awaiting verification'
 if(!s.enabled)return 'Paused'
 if(s.failures)return 'Unavailable · retry scheduled'
 if(!s.succeeded)return 'Awaiting first retrieval'
 return now-Date.parse(s.succeeded)>s.minutes*120000?'Outdated':'Available'
}
export function safeLink(link:string){
 try{const u=new URL(link);return u.protocol==='https:'&&!u.username&&!u.password?u.href:undefined}catch{return undefined}
}
// Deliberately unwired. Downstream consumers have no access to ingestion or raw provider responses.
export type IntelNotificationDelivery=(recipient:string,articleId:string)=>Promise<void>
export type IntelInterpretationInput=Readonly<Pick<Article,'id'|'revision'|'title'|'categories'>>
