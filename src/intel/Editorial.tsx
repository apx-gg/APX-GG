import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowUpRight,Bookmark,BadgeCheck,X} from 'lucide-react'
import {Link} from 'react-router-dom'
import {hubUrl} from '../library/hub.ts'
import {games} from '../data/library.ts'
import type {Article,Game,Source} from './feed.ts'
import {published,release} from './editorial.ts'

export function Cover({id,title}:{id:string;title:string}){
 const url=games.find(g=>g.id===id&&id!=='fragpunk')?.coverImage
 const [broken,set]=useState('')
 return <span className="ed-art">{url&&url!==broken?<img loading="lazy" decoding="async" src={url} alt="" onError={()=>set(url)}/>:<b aria-hidden>{title.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</b>}</span>
}
export function Following({ids,list,active,filter,manage}:{ids:string[];list:Game[];active:string;filter:(id:string)=>void;manage:()=>void}){
 return <div className="ed-follow"><button onClick={()=>filter('')} aria-pressed={!active}>All games</button>
 {list.filter(g=>ids.includes(g.id)).map(g=><button key={g.id} aria-pressed={active===g.id} onClick={()=>filter(g.id)}><Cover id={g.id} title={g.title}/>{g.title}</button>)}
 {active&&games.some(g=>g.id===active)&&<Link to={hubUrl(active)}>Game Hub ↗</Link>}
 <button onClick={manage}>Manage follows</button></div>
}
export function Story({a,title,source,open,save,busy,hero,patch,live}:{a:Article;title:string;source?:Source;open:()=>void;save:()=>void;busy:boolean;hero?:boolean;patch?:boolean;live?:boolean}){
 const saved=!!a.intel_saved?.length
 return <article className={'ed-story'+(hero?' ed-hero':'')+(patch?' ed-patch':'')}>
  <button className="ed-read" onClick={open}>
   <Cover id={a.game_id} title={title}/>
   <span className="ed-copy">
    <span className="ed-kicker">{hero?'Featured   /   ':''}{title} · {a.categories[0]}</span>
    <strong>{a.title}</strong>
    <span className="ed-state">{release(a,live)}{patch&&a.scope.gameVersion?' · '+a.scope.gameVersion:''}{patch&&a.categories.length>1?' · '+a.categories.slice(1).join(' · '):''}</span>
    <span className="ed-by">{source?.verified&&<BadgeCheck size={15} aria-label="Official source"/>}{source?.name.replace(' · Steam announcements',' · Steam')} <time title={a.published?new Date(a.published).toLocaleString():undefined}>{(hero||patch)&&a.published?new Date(a.published).toLocaleDateString():published(a.published)}</time></span>
    {hero&&<span className="ed-cta">Read article <ArrowUpRight size={16}/></span>}
   </span>
  </button>
  <button className="ed-save" disabled={busy} aria-label={(saved?'Unsave ':'Save ')+a.title} aria-pressed={saved} onClick={save}><Bookmark size={17} fill={saved?'currentColor':'none'}/></button>
 </article>
}
export function Reader({a,title,close,children,related,open}:{a:Article;title:string;close:()=>void;children:ReactNode;related:Article[];open:(a:Article)=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[])
 useEffect(()=>{ref.current?.scrollTo(0,0)},[a.id])
 return <dialog className="ed-reader" ref={ref} aria-label={a.title} onCancel={close}>
  <header><span>{title}</span><button onClick={close} aria-label="Close article"><X/></button></header>
  <Cover key={a.game_id} id={a.game_id} title={title}/>
  {children}
  {related.length>0&&<footer><h3>Related articles</h3>{related.map(r=><button key={r.id} onClick={()=>open(r)}>{r.title} ↗</button>)}</footer>}
 </dialog>
}
