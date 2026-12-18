import {createHash} from 'node:crypto'
import {parseActions,sequence,type Actions} from '../src/library/profiles.ts'

type Entry={scope:string;label:string;expires:number}
type State={disabled:boolean;entries:Entry[]}
export type Decision='once'|'remember'|'skip'
export type Store={load:()=>string|null;save:(text:string)=>void}
export const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const lifetime=30*86400000
const valid=(entry:Entry)=>entry&&typeof entry.scope==='string'&&/^[0-9a-f]{64}$/.test(entry.scope)&&
 typeof entry.label==='string'&&entry.label.length<=600&&Number.isSafeInteger(entry.expires)

// Only main supplies the verified launch plan, registered installation and device identity.
export class LaunchPermissions{
 private state:State={disabled:false,entries:[]}
 private store:Store
 private device:string
 private now:()=>number
 revision=0
 unavailable=false
 constructor(store:Store,device:string,now=Date.now){
  this.store=store;this.device=device;this.now=now
  try{
   const data=store.load()
   if(data===null)return
   const raw=JSON.parse(data)
   if(typeof raw?.disabled!=='boolean'||!Array.isArray(raw.entries)||raw.entries.length>64||!raw.entries.every(valid))throw Error()
   this.state=raw
  }catch{this.state.disabled=true;this.unavailable=true}
 }
 get disabled(){return this.state.disabled}
 entries(){
  const now=this.now()
  return this.state.entries.filter(e=>e.expires>now&&e.expires<=now+lifetime).map(e=>({...e}))
 }
 private write(next:State){
  this.store.save(JSON.stringify(next))
  this.state=next
  this.unavailable=false
 }
 revoke(scope?:string){
  this.revision++
  this.state.entries=this.entries().filter(e=>scope&&e.scope!==scope)
  try{this.write(this.state)}catch{this.unavailable=true;throw Error('Revocation is in memory only')}
 }
 disable(){
  this.state.disabled=true
  this.revoke()
 }
 enable(){
  this.revision++
  this.write({disabled:false,entries:[]})
 }
 async approve(binding:unknown,label:string,options:Actions,named:string|undefined,ask:(eligible:boolean)=>Promise<Decision>){
  const plan=parseActions(options),revision=this.revision
  if(this.disabled||!sequence(plan).length)return false
  const eligible=!!named&&plan.capture==='Off'&&!this.unavailable
  const scope=digest([1,this.device,binding,named,plan])
  if(eligible&&this.entries().some(e=>e.scope===scope))return true
  const decision=await ask(eligible)
  if(this.disabled||revision!==this.revision)return false
  if(decision==='once')return true
  if(decision!=='remember'||!eligible)return false
  const entry={scope,label:(label+' · '+sequence(plan).join(', ')).slice(0,600),expires:this.now()+lifetime}
  try{this.write({disabled:false,entries:[entry,...this.entries()].slice(0,64)})}
  catch{this.unavailable=true;throw Error('Permission could not be saved')}
  return true
 }
}
