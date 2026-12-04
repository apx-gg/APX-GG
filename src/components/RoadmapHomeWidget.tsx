import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, Compass, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { card, focusRing } from '../styles/ui.ts'
import { RoadmapFeatureCard } from './RoadmapFeatureCard.tsx'
import { useRoadmap } from '../hooks/useRoadmap.ts'

export function RoadmapHomeWidget() {
  const { user } = useAuth()
  const { features, loading, error, refresh } = useRoadmap()
  const storageKey = user?.id ? `apx.roadmap-widget.collapsed:${user.id}` : null
  const [collapsed, setCollapsed] = useState(false)
  const featured = useMemo(() => features.find((feature) => feature.is_featured) ?? features[0] ?? null, [features])

  useEffect(() => {
    if (!storageKey) { setCollapsed(false); return }
    try { setCollapsed(window.localStorage.getItem(storageKey) === 'true') }
    catch { setCollapsed(false) }
  }, [storageKey])

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    if (storageKey) {
      try { window.localStorage.setItem(storageKey, String(next)) } catch { /* Local preference is optional. */ }
    }
  }

  return <section className={`${card} overflow-hidden`} aria-labelledby="roadmap-home-heading">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent-muted text-accent-soft"><Sparkles size={15} /></span><div><p className="text-[9px] font-semibold tracking-[0.17em] text-accent-soft">WHAT WE’RE BUILDING</p><h2 id="roadmap-home-heading" className="mt-0.5 text-sm font-semibold text-ink">The APX roadmap</h2></div></div>
      <div className="flex items-center gap-2"><Link to="/roadmap" className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition hover:text-accent-soft ${focusRing}`}>View roadmap <ArrowRight size={13} /></Link><button type="button" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-controls="roadmap-home-content" aria-label={collapsed ? 'Expand roadmap widget' : 'Collapse roadmap widget'} className={`rounded-md p-2 text-muted transition hover:bg-white/5 hover:text-ink ${focusRing}`}>{collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button></div>
    </div>
    {!collapsed ? <div id="roadmap-home-content" className="p-4 sm:p-5">
      {loading ? <div role="status" aria-label="Loading APX roadmap" className="space-y-3"><div className="h-4 w-40 animate-pulse rounded bg-white/10 motion-reduce:animate-none" /><div className="h-3 w-3/4 animate-pulse rounded bg-white/10 motion-reduce:animate-none" /><div className="h-16 animate-pulse rounded-lg bg-white/5 motion-reduce:animate-none" /></div>
        : error ? <div><p role="status" className="text-sm text-muted">The roadmap is temporarily unavailable.</p><button type="button" onClick={() => void refresh()} className="mt-2 text-xs text-accent-soft">Try again</button></div>
        : featured ? <RoadmapFeatureCard feature={featured} compact onChanged={() => void refresh()} />
        : <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line text-muted"><Compass size={17} /></span><div><h3 className="text-sm font-medium text-ink">Something new is always on the horizon.</h3><p className="mt-1 text-xs leading-5 text-muted">Check back for the next development update.</p></div></div><Link to="/roadmap" className="text-xs font-medium text-accent-soft hover:text-ink">Explore the roadmap <ArrowRight size={13} className="ml-1 inline" /></Link></div>}
    </div> : null}
  </section>
}
