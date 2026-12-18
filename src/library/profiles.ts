import {validQuiet,describe,type Quiet} from './notifications.ts'
import {profiles,type Profile} from '../rig/resources.ts'

export const captureModes=['Off','Check Studio','Native session'] as const
export type Actions={capture:typeof captureModes[number];monitor:boolean;quiet:Quiet;mode:Profile|'Unchanged'}
export const plain:Actions={capture:"Off",monitor:false,quiet:false,mode:'Unchanged'}
export const templates={
 'Play Only':plain,
 Competitive:{...plain,monitor:true},
 Casual:plain,
 'Content Creator':{...plain,capture:'Check Studio' as const},
 Custom:{}
}
export type Template=keyof typeof templates
export type Preset={brief?:boolean;ask?:boolean;id:string;name:string;base:Template;changes:Partial<Actions>}
export type Book={defaults:Actions;items:Preset[];preferred:string}
export function actions(raw:unknown,partial=false):Partial<Actions>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid options')
 const value=raw as Actions
 if(Object.keys(value).some(k=>!Object.hasOwn(plain,k))||
   (!partial||'capture'in value)&&!captureModes.includes(value.capture)||
   (!partial||'monitor'in value)&&typeof value.monitor!=='boolean'||
   (!partial||'quiet'in value)&&!validQuiet(value.quiet)||
   (!partial||'mode'in value)&&value.mode!=='Unchanged'&&!profiles.includes(value.mode))throw Error('Invalid automation')
 return {...value}
}
export function parseActions(raw:unknown):Actions{return {...plain,...actions(raw)}}
export function resolve(book:Book,item?:Preset,once:Partial<Actions>={}):Actions{
 return {...book.defaults,...item&&templates[item.base],...item?.changes,...actions(once,true)}
}
export function sequence(a:Actions){
 return [a.capture==='Native session'?'Native recording using Studio preferences':a.capture==='Check Studio'?'Studio readiness check':'',a.monitor?'My Rig telemetry':'',a.quiet?describe(a.quiet):'',a.mode==='Unchanged'?'':'APX resources · '+a.mode].filter(Boolean)
}
export function saveProfile(book:Book,item:Preset,duplicate=false):Book{
 const name=item.name.trim()
 if(!name||name.length>48||/[\x00-\x1f]/.test(name)||!Object.hasOwn(templates,item.base))throw Error('Check name and template')
 const id=duplicate||!item.id?crypto.randomUUID():item.id
 if(item.id&&!book.items.some(x=>x.id===item.id))throw Error('Unknown profile')
 const items=book.items.filter(x=>x.id!==id)
 if(items.length>=32||items.some(x=>x.name.toLowerCase()===name.toLowerCase()))throw Error('Choose a unique name. Limit 32 profiles per game.')
 return {...book,items:[...items,{id,name,brief:item.brief===true,ask:item.ask===true,base:item.base,changes:actions(item.changes,true)}],preferred:id}
}
export function removeProfile(book:Book,id:string){
 return {...book,items:book.items.filter(x=>x.id!==id),preferred:book.preferred===id?'':book.preferred}
}
export function keys(uid:string,game:string){
 const root='apx.launch.v1.'+JSON.stringify([uid])
 return {global:root,game:root+JSON.stringify([game])}
}
export function readBook(store:Pick<Storage,'getItem'>,uid:string,game:string):Book{
 const k=keys(uid,game)
 const defaults=parseActions(JSON.parse(store.getItem(k.global)??'null')??plain)
 const data=JSON.parse(store.getItem(k.game)??'{"items":[]}')
 if(!Array.isArray(data.items)||data.items.length>32)throw Error('Invalid profiles')
 const items:Preset[]=data.items.map((item:Preset)=>{
  if(typeof item.id!=='string'||!item.id||typeof item.name!=='string'||!Object.hasOwn(templates,item.base))throw Error('Invalid profile')
  return {...item,changes:actions(item.changes,true)}
 })
 return {defaults,items,preferred:items.some(x=>x.id===data.preferred)?data.preferred:''}
}
