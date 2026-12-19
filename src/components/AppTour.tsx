import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { Logo } from './Logo.tsx'
import { WorkspaceNavigationSettings } from './WorkspaceNavigationSettings.tsx'
import { supabase } from '../lib/supabase.ts'
import { primaryButton, secondaryButton } from '../styles/ui.ts'

import {DiscoveryPrompt} from '../library/AutomaticDiscovery.tsx'

const tour = [
  { title: "Here's where everything starts.", label:'APX Home', body:'Your APX starting point. Home brings together the tools and updates available to you, with your selected games and preferences shaping your space.', path:'/' },
  { title:'Your people are here.', label:'Friends & Messages', body:'Find players by APX username, manage friend requests, chat privately, and connect in voice. Presence and notification controls are available in the app.', path:'/friends' },
  { title:'Find your people.', label:'Communities', body:'Community discovery is still in development. The Communities area is visible so you can follow its progress; its full participation tools are not available yet.', path:'/communities' },
  { title:'Build something together.', label:'APX Teams', body:'Explore teams, player rosters, recruitment, applications, and team spaces. The exact tools depend on each team’s setup.', path:'/teams' },
  { title:'Ready to improve?', label:'APX Performance', body:'Gameplay Analysis and Clips are visible in the APX navigation. Some performance content is still demonstration material; APX does not claim live hardware measurements or automated match analysis.', path:'/analysis' },
  { title:'Stay ahead of your game.', label:'APX Intel', body:'APX Intel is an entry point for gaming information. Automated verification and player-specific intelligence are still being developed.', path:'/intel' },
  { title:'Make this space yours.', label:'Your identity', body:'Update your profile, choose appearance and accessibility preferences, and manage account security from your profile and Settings.', path:'/profile' },
  { title:'You’ve seen what APX has to offer.', label:'', body:'', path:'' },
] as const

export function AppTour() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [mandatory, setMandatory] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [reveal, setReveal] = useState(false)
  const [revealWord, setRevealWord] = useState(0)
  const [loadingError, setLoadingError] = useState('')
  const [copyExiting, setCopyExiting] = useState(false)
  const [isMoving, setIsMoving] = useState(false)
  const revealContentRef = useRef<HTMLDivElement>(null)
  const revealPositionsRef = useRef(new Map<string, number>())

  useEffect(() => {
    let active = true
    if (!user || !supabase) return
    const explicitStart = Boolean(location.state?.startTour)
    void supabase.from('apx_onboarding_state').select('status,current_tour_step').eq('user_id', user.id).maybeSingle().then(({ data, error }) => {
      if (!active) return
      if (error) { setLoadingError('We couldn’t restore your APX introduction. Check your connection and retry.'); return }
      if (!data) return
      const required = data.status === 'tour_in_progress'
      if (explicitStart || required) {
        setMandatory(required)
        setIndex(location.state?.replayTour ? 0 : Math.min(tour.length - 1, data.current_tour_step ?? 0))
        setOpen(true)
      }
      if (explicitStart) navigate(location.pathname + location.search, { replace:true, state:null })
    })
    return () => { active = false }
  }, [location.pathname, location.search, location.state, navigate, user])

  useEffect(() => {
    if (!open) return
    document.documentElement.dataset.apxTourOpen = 'true'
    const sidebar = document.querySelector<HTMLElement>('.apx-tour-sidebar')
    if (mandatory) sidebar?.setAttribute('inert', '')
    return () => {
      delete document.documentElement.dataset.apxTourOpen
      if (mandatory) sidebar?.removeAttribute('inert')
    }
  }, [mandatory, open])

  useEffect(() => {
    if (!open) return
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.apx-tour-sidebar a')]
    const primaryLinks = links.filter((link) => link.closest('nav[aria-label="Primary"]'))
    const home = primaryLinks.find((link) => link.getAttribute('href') === '/app' || link.getAttribute('href') === '/')
    if (index === 0) home?.classList.remove('apx-tour-home-muted')
    else home?.classList.add('apx-tour-home-muted')
    const target = index === 0
      ? home
      : index === tour.length - 1
        ? null
        : links.find((link) => link.getAttribute('href') === `/app${tour[index].path}` || link.getAttribute('href') === tour[index].path)
    const profilePicture = index === tour.length - 2
      ? document.querySelector<HTMLButtonElement>('button[aria-label="Account menu"]')
      : null
    const targets = [target, profilePicture].filter((element): element is HTMLAnchorElement | HTMLButtonElement => Boolean(element))
    target?.scrollIntoView({ block:'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    targets.forEach((element) => element.classList.add('apx-tour-target'))
    return () => {
      targets.forEach((element) => {
        element.classList.remove('apx-tour-target')
        element.classList.remove('apx-tour-target-exit')
      })
      home?.classList.remove('apx-tour-home-muted')
    }
  }, [index, location.pathname, open])

  useEffect(() => {
    if (!reveal) return
    if (revealWord >= 3) return
    const timer = window.setTimeout(() => setRevealWord((current) => current + 1), revealWord === 0 ? 300 : 1450)
    return () => window.clearTimeout(timer)
  }, [reveal, revealWord])

  useLayoutEffect(() => {
    if (!reveal) {
      revealPositionsRef.current.clear()
      return
    }
    const nodes = [...(revealContentRef.current?.querySelectorAll<HTMLElement>('[data-reveal-layout]') ?? [])]
    const nextPositions = new Map<string, number>()
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.apxReducedMotion === 'true'
    for (const node of nodes) {
      const id = node.dataset.revealLayout
      if (!id) continue
      const top = node.getBoundingClientRect().top
      const previousTop = revealPositionsRef.current.get(id)
      if (previousTop !== undefined && !reduceMotion) {
        const offset = previousTop - top
        if (Math.abs(offset) > 1) {
          const animation = node.animate(
            [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0)' }],
            { duration: 1120, easing: 'cubic-bezier(.22,1,.36,1)' },
          )
          animation.onfinish = () => animation.cancel()
        }
      }
      nextPositions.set(id, top)
    }
    revealPositionsRef.current = nextPositions
  }, [reveal, revealWord])

  async function saveTourStep(next: number) {
    if (!user || !supabase) { setSaveError('APX is not connected. Your tour step could not be saved.'); return false }
    const patch: Record<string, unknown> = { current_tour_step:next }
    if (mandatory) patch.status = 'tour_in_progress'
    const { error } = await supabase.from('apx_onboarding_state').update(patch).eq('user_id', user.id)
    if (error) { setSaveError('We couldn’t save your tour progress. Check your connection and retry.'); return false }
    setSaveError('')
    return true
  }

  async function move(next: number) {
    if (isMoving) return
    setIsMoving(true)
    if (!await saveTourStep(next)) { setIsMoving(false); return }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.apxReducedMotion === 'true'
    if (!reduceMotion) {
      setCopyExiting(true)
      document.querySelectorAll('.apx-tour-target').forEach((target) => target.classList.add('apx-tour-target-exit'))
      await new Promise((resolve) => window.setTimeout(resolve, 220))
    }
    setIndex(next)
    setCopyExiting(false)
    setIsMoving(false)
  }

  async function finish() {
    if (!user || !supabase) return
    if (mandatory && index === tour.length - 1) { setRevealWord(0); setReveal(true); return }
    if (mandatory) { await move(index + 1); return }
    setSaveError('')
    const { data, error:readError } = await supabase.from('apx_onboarding_state').select('answers').eq('user_id', user.id).maybeSingle()
    if (readError || !data) { setSaveError('We couldn’t load your saved introduction. Check your connection and try again.'); return }
    const update = await supabase.from('apx_onboarding_state').update({ current_tour_step:tour.length-1, answers:{...((data?.answers as Record<string,unknown>)??{}),tour_replayed:true} }).eq('user_id',user.id)
    if (update.error) { setSaveError('We couldn’t save tour completion. Check your connection and try again.'); return }
    setOpen(false)
  }

  async function enterAPX() {
    if (!user || !supabase) { setSaveError('APX is not connected. Try again to finish setup.'); return }
    const { data, error:readError } = await supabase.from('apx_onboarding_state').select('answers').eq('user_id',user.id).maybeSingle()
    if (readError || !data) { setSaveError('We couldn’t load your saved introduction. Check your connection and try again.'); return }
    const answers = (data?.answers as Record<string, unknown> | null) ?? {}
    const { error } = await supabase.from('apx_onboarding_state').update({ status:'tour_complete', tour_completed_at:new Date().toISOString(), current_tour_step:tour.length-1, completed_at:new Date().toISOString(), answers:{...answers,tour_completed:true} }).eq('user_id',user.id)
    if (error) { setSaveError('We couldn’t finish saving your introduction. Try again to enter APX.'); return }
    setReveal(false)
    setOpen(false)
    window.dispatchEvent(new Event('apx-tour-completed'))
  }

  if (loadingError) return <div className="fixed inset-0 z-[100] grid place-items-center bg-black/85 p-5"><section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#171719] p-6" role="alert"><p className="text-sm text-rose-200">{loadingError}</p><button className={`${primaryButton} mt-5`} onClick={()=>{setLoadingError('');navigate(0)}}>Retry<ArrowRight size={15}/></button></section></div>
  if (reveal) return <div className="apx-reveal-backdrop fixed inset-0 z-[100] grid place-items-center bg-black px-5 text-center" aria-live="polite"><div ref={revealContentRef} className="apx-reveal-content flex flex-col items-center">{revealWord>=1?<p data-reveal-layout="welcome" key="welcome" className="apx-reveal-word text-4xl font-light tracking-[.12em] sm:text-6xl">WELCOME</p>:null}{revealWord>=2?<p data-reveal-layout="to" key="to" className="apx-reveal-word mt-4 text-4xl font-light tracking-[.12em] sm:text-6xl">TO</p>:null}{revealWord>=3?<div data-reveal-layout="logo" key="apx-logo" className="apx-reveal-word mt-5"><Logo className="w-48 sm:w-64"/></div>:null}{revealWord>=3?<div data-reveal-layout="tagline" className="apx-reveal-tagline"><p className="mt-7 text-xs font-semibold tracking-[.25em] text-ink">BUILT BY GAMERS. FOR GAMERS.</p>{saveError?<p role="alert" className="mt-3 text-sm text-rose-200">{saveError}</p>:null}<button className={`${primaryButton} mt-8`} onClick={()=>void enterAPX()}>ENTER APX<ArrowRight size={15}/></button></div>:null}</div></div>
  if (!open) return null
  const item = tour[index]
  return <div className="fixed inset-0 z-[30] bg-black/75 p-4 motion-reduce:transition-none" aria-live="polite">
    <section className={`apx-tour-card fixed bottom-5 left-1/2 z-[80] max-h-[calc(100dvh-4rem)] overflow-y-auto -translate-x-1/2 rounded-2xl border p-5 shadow-2xl sm:bottom-8 ${index === tour.length - 1 ? 'max-h-[calc(100dvh-4rem)] w-[min(660px,calc(100%-2rem))] overflow-y-auto' : 'w-[min(480px,calc(100%-2rem))]'}`} role="dialog" aria-modal="true" aria-labelledby="apx-tour-title">
      <div className="flex items-center justify-between"><p className="text-[11px] font-semibold uppercase tracking-[.18em] text-accent-soft">APX tour · {index + 1} of {tour.length}</p>{!mandatory?<button aria-label="Exit tour" className="rounded-md p-1 text-muted hover:text-ink" onClick={()=>void finish()}><X size={16}/></button>:null}</div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-accent transition-[width] duration-1000 ease-out motion-reduce:transition-none" style={{width:`${((index+1)/tour.length)*100}%`}}/></div>
      <div key={index} className={`apx-tour-copy${copyExiting ? ' apx-tour-copy-exit' : ''}`}>
      {item.label?<p className="mt-3 text-xs text-muted">{item.label}</p>:null}
      <h2 id="apx-tour-title" className="mt-4 text-xl font-semibold">{item.title}</h2>{item.body?<p className="mt-2 text-sm leading-6 text-muted">{item.body}</p>:null}
      {index === 0 && <DiscoveryPrompt/>}
      {index === tour.length - 1 ? <WorkspaceNavigationSettings name="apx-setup-workspace-navigation" setup /> : null}
      {saveError?<p role="alert" className="mt-3 text-xs text-rose-300">{saveError}</p>:null}
      <div className={`mt-5 ${index === tour.length - 1 ? 'space-y-3' : 'flex items-center justify-between'}`}>{index > 0?<button className={secondaryButton} disabled={isMoving} onClick={()=>void move(index-1)}><ArrowLeft size={15}/>Back</button>:!mandatory?<button className={secondaryButton} onClick={()=>void finish()}>Skip tour</button>:<span className="text-[10px] text-muted">Complete the tour to enter APX.</span>}<div className={`flex gap-2 ${index === tour.length - 1 ? '' : 'justify-end'}`}>{!mandatory && index > 0 && index < tour.length - 1?<button className={secondaryButton} onClick={()=>void finish()}>Skip tour</button>:null}<button className={`${primaryButton}${index === tour.length - 1 ? ' w-full justify-center' : ''}`} disabled={isMoving} onClick={()=>index===tour.length-1?void finish():void move(index+1)}>{index===tour.length-1?'Continue':'Next'}<ArrowRight size={15}/></button></div></div>
      </div>
    </section>
  </div>
}
