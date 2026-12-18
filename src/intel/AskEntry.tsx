import {available} from './release.ts'
import {useState} from 'react'
import {Link,useInRouterContext} from 'react-router-dom'
export type Seed={game?:string;focus?:string;question?:string;resume?:boolean}
export function AskEntry({seed,label='Ask Intel'}:{seed:Seed;label?:string}){
 const router=useInRouterContext()
 return available('ask')&&router?<Link className="text-sm font-medium text-accent-soft underline" to="/intel" state={{ask:seed}}>{label}</Link>:null
}
export function AskWidget({game,suggestion,size='standard'}:{game?:string;suggestion?:string;size?:'compact'|'standard'|'expanded'}){
 const [question,set]=useState('')
 if(!available('ask'))return null
 return <section className="space-y-2 rounded-xl border border-line bg-card p-3">
 <input className="w-full rounded-lg bg-black/20 p-2" aria-label="Quick question" maxLength={1000} placeholder="Ask about a game…" value={question} onChange={e=>set(e.target.value)}/>
 <AskEntry seed={{game,question}}/>
 {size!=='compact'&&<div><AskEntry label="Continue conversation" seed={{game,resume:true}}/></div>}
 {size==='expanded'&&<div><AskEntry label={suggestion??'Explain latest update'} seed={{game,question:suggestion??'Explain latest update'}}/></div>}
 </section>
}
