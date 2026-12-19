import {useEffect,useState,useSyncExternalStore} from 'react'
import {useNavigate} from 'react-router-dom'
import {desktopBridge as desktop} from '../platform/desktop.ts'
import {useResourcePolicy} from '../resourcePolicy.ts'
import {getWorkspaceActivity,subscribeWorkspaceActivity} from '../layout/workspaceActivity.ts'
export function SessionNotice(){
 const [id,set]=useState('')
 const policy=useResourcePolicy(),navigate=useNavigate()
 const protectedWork=useSyncExternalStore(subscribeWorkspaceActivity,getWorkspaceActivity)
 useEffect(()=>{
  if(!desktop.isAvailable)return
  return desktop.studio.onGamingHistory(value=>{if(value)set(value)})
 },[])
 if(!id||protectedWork.length||policy.game||!policy.optional||policy.profile==='Gaming Priority')return null
 return <aside role="status" className="fixed bottom-6 right-6 z-40 flex gap-4 rounded-xl border border-line bg-card p-4 text-sm text-ink shadow-xl">
 <button onClick={()=>{navigate('/library?recap='+encodeURIComponent(id));set('')}}>View session recap</button>
 <button aria-label="Dismiss recap" onClick={()=>set('')}>×</button></aside>
}