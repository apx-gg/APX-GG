import {useEffect,useRef,useState,type ReactNode} from 'react'
import {X,Crosshair,ChevronUp,ChevronDown} from 'lucide-react'

export const sections=['Recently played','Installed games','Favorites','Collections']
export type Display={banner:boolean;art:boolean;order:string[];hidden:string[]}
export const initial:Display={banner:true,art:true,order:sections,hidden:[]}
export function readDisplay(key:string):Display{
 try{
  const raw=JSON.parse(localStorage.getItem(key)??'{}')
  const order=Array.isArray(raw.order)?raw.order.filter((x:unknown)=>sections.includes(String(x))&&typeof x==='string'):[]
  return {banner:raw.banner!==false,art:raw.art!==false,order:[...new Set<string>([...order,...sections])],hidden:sections.filter(x=>Array.isArray(raw.hidden)&&raw.hidden.includes(x))}
 }catch{return initial}
}
export function Sections({value,save}:{value:Display;save:(v:Display)=>void}){
 const move=(i:number,n:number)=>{
  const order=[...value.order]
  order.splice(n,0,...order.splice(i,1))
  save({...value,order})
 }
 return <fieldset><legend>Library sections</legend>{value.order.map((s,i)=><div className="gl-line" key={s}>
 <label><input type="checkbox" checked={!value.hidden.includes(s)} onChange={e=>save({...value,hidden:e.target.checked?value.hidden.filter(x=>x!==s):[...value.hidden,s]})}/> {s}</label>
 <button aria-label={'Move '+s+' up'} disabled={!i} onClick={()=>move(i,i-1)}><ChevronUp size={15}/></button>
 <button aria-label={'Move '+s+' down'} disabled={i===value.order.length-1} onClick={()=>move(i,i+1)}><ChevronDown size={15}/></button>
 </div>)}</fieldset>
}
export function Art({image,name,banner=false}:{image?:string;name:string;banner?:boolean}){
 const [failed,fail]=useState('')
 const hue=[...name].reduce((n,c)=>(n*31+c.charCodeAt(0))%360,0)
 return <div className="gl-art" aria-hidden="true">
 {image&&image!==failed?<img src={image} loading={banner?'eager':'lazy'} decoding="async" alt="" onError={()=>fail(image)}/>:
 <div className="gl-print" style={{backgroundColor:'hsl('+hue+' 52% 30%)'}}><Crosshair strokeWidth={0.7}/><b>{name.slice(0,2).toUpperCase()}</b></div>}
 </div>
}
export function Sheet({title,close,point,children}:{title:string;close:()=>void;point?:{x:number;y:number};children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const d=ref.current!
  d.showModal()
  if(point){
   d.style.left=Math.max(8,Math.min(point.x,innerWidth-d.offsetWidth-10))+'px'
   d.style.top=Math.max(8,Math.min(point.y,innerHeight-d.offsetHeight-10))+'px'
   d.querySelector('button')?.focus()
  }
  return ()=>d.close()
 },[point])
 return <dialog aria-label={title} ref={ref} className={'gl-sheet '+(point?'gl-menu':'')} onCancel={close}
 onClick={e=>{if(e.target===ref.current)close()}}>
 <div>{!point&&<header><h2>{title}</h2><button aria-label="Close" onClick={close}><X size={18}/></button></header>}{children}</div></dialog>
}
