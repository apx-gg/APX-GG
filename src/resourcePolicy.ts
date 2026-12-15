import {useSyncExternalStore} from 'react'
import type {Policy} from './rig/resources.ts'
let current:Policy={optional:true,game:false,deferExports:false,animations:true,profile:'Balanced',interval:2}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function publishPolicy(policy:Policy){
 current=policy
 document.documentElement.dataset.apxReducedMotion=String(!policy.animations)
 for(const fn of listeners)fn()
}
export const optionalWork=()=>current.optional&&!document.hidden
export const useOptionalWork=()=>useSyncExternalStore(subscribe,optionalWork)
export const useResourcePolicy=()=>useSyncExternalStore(subscribe,()=>current)
export const useMotion=()=>useSyncExternalStore(subscribe,()=>current.animations&&!document.hidden)
export const deferEditorExport=()=>current.deferExports
export const activityChanged=()=>{for(const fn of listeners)fn()}

