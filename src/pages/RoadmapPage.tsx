import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Activity, ArrowRight, CheckCircle2, Compass, Lightbulb, Rocket, Sparkles, Users } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { FeedbackCenterPanel } from '../components/FeedbackCenterPanels.tsx'
import { RoadmapFeatureCard } from '../components/RoadmapFeatureCard.tsx'
import { WhatsNewFeedbackCard } from '../components/WhatsNewFeedbackCard.tsx'
import { useRoadmap } from '../hooks/useRoadmap.ts'
import { ROADMAP_STATUS, resolveRoadmapSupportMessage } from '../lib/roadmap.ts'
import { loadPublicReleases, type DeveloperRelease } from '../services/developer.ts'
import { card, field, focusRing } from '../styles/ui.ts'

type RoadmapView = 'overview' | 'in_progress' | 'up_next' | 'testing' | 'released' | 'following' | 'ideas'
const roadmapViews: { id: RoadmapView; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Overview', icon: Compass },
  { id: 'ideas', label: 'Community Ideas', icon: Lightbulb },
  { id: 'in_progress', label: 'In Development', icon: Activity },
  { id: 'up_next', label: 'Up Next', icon: Sparkles },
  { id: 'testing', label: 'Testing', icon: Users },
  { id: 'released', label: 'Released', icon: CheckCircle2 },
  { id: 'following', label: 'Following', icon: Rocket },
]

const sessionSupportMessage = (() => {
  if (typeof window === 'undefined') return resolveRoadmapSupportMessage(null, 0)
  const key = 'apx.roadmap.support-message'
  try {
    const stored = window.sessionStorage.getItem(key)
    if (stored) return resolveRoadmapSupportMessage(stored, 0)
    const random = new Uint32Array(1)
    window.crypto.getRandomValues(random)
    const message = resolveRoadmapSupportMessage(null, random[0] ?? 0)
    window.sessionStorage.setItem(key, message)
    return message
  } catch {
    return resolveRoadmapSupportMessage(null, Date.now())
  }
})()

export function RoadmapPage() {
  const { features, loading, error, refresh } = useRoadmap()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedView = searchParams.get('view') as RoadmapView | null
  const view = roadmapViews.some((item) => item.id === requestedView) ? requestedView! : 'overview'
  const [category, setCategory] = useState('')
  const [releases, setReleases] = useState<DeveloperRelease[]>([])
  const [releaseError, setReleaseError] = useState<string | null>(null)
  const viewTabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const viewTabListRef = useRef<HTMLDivElement>(null)
  const [tabIndicator, setTabIndicator] = useState({ left: 0, width: 0 })
  const message = sessionSupportMessage
  const latestUpdate = useMemo(() => features.flatMap((feature) => feature.updates).sort((a, b) => new Date(b.published_at ?? b.created_at).getTime() - new Date(a.published_at ?? a.created_at).getTime())[0] ?? null, [features])

  useEffect(() => {
    let live = true
    void loadPublicReleases().then((rows) => { if (live) setReleases(rows) }).catch((cause) => { if (live) setReleaseError(cause instanceof Error ? cause.message : 'Release notes could not be loaded.') })
    return () => { live = false }
  }, [])

  const visible = useMemo(() => features.filter((feature) => {
    if (category && feature.category !== category) return false
    if (view === 'in_progress') return feature.status === 'in_progress'
    if (view === 'up_next') return feature.status === 'not_started'
    if (view === 'testing') return feature.status === 'testing' || feature.status === 'community_beta'
    if (view === 'released') return feature.status === 'released'
    if (view === 'following') return feature.is_following
    return true
  }), [features, category, view])
  const categories = useMemo(() => [...new Set(features.map((feature) => feature.category))].sort((a, b) => a.localeCompare(b)), [features])
  const publishedCount = features.length
  const inDevelopmentCount = features.filter((feature) => feature.status === 'in_progress').length
  const testingCount = features.filter((feature) => feature.status === 'testing' || feature.status === 'community_beta').length
  const releasedCount = features.filter((feature) => feature.status === 'released').length

  useLayoutEffect(() => {
    const tabList = viewTabListRef.current
    const selectedIndex = roadmapViews.findIndex((item) => item.id === view)
    const selectedTab = viewTabRefs.current[selectedIndex]
    if (!tabList || !selectedTab) return

    const updateIndicator = () => setTabIndicator({
      left: selectedTab.offsetLeft + 12,
      width: Math.max(0, selectedTab.offsetWidth - 24),
    })
    updateIndicator()
    const observer = new ResizeObserver(updateIndicator)
    observer.observe(tabList)
    roadmapViews.forEach((_, index) => {
      const tab = viewTabRefs.current[index]
      if (tab) observer.observe(tab)
    })
    return () => observer.disconnect()
  }, [view])

  function selectView(next: RoadmapView) {
    const params = new URLSearchParams(searchParams)
    if (next === 'overview') params.delete('view')
    else params.set('view', next)
    setSearchParams(params)
  }

  function handleViewTabKey(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % roadmapViews.length
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + roadmapViews.length) % roadmapViews.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = roadmapViews.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const nextView = roadmapViews[nextIndex]!
    selectView(nextView.id)
    viewTabRefs.current[nextIndex]?.focus()
  }

  return <div className="apx-roadmap-page mx-auto max-w-6xl space-y-5">
    <header className="apx-roadmap-hero relative overflow-hidden rounded-xl border border-line bg-card p-5 sm:p-7">
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
      <div className="apx-roadmap-hero-copy relative z-10 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.18em] text-accent-soft"><span className="h-px w-5 bg-accent" />APX ROADMAP</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Building together.</h1>
          <p className="mt-2 text-sm leading-6 text-muted">You’re not just using APX. Your ideas, votes, and feedback help shape what we build.</p>
          <p className="mt-1 text-xs text-muted">{message}</p>
          <button type="button" onClick={() => selectView('ideas')} className="apx-roadmap-primary mt-4 inline-flex min-h-9 items-center gap-2 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"><Lightbulb size={14} />Share an idea <ArrowRight size={13} /></button>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-line bg-background/60 px-3 py-2 text-xs text-muted">
          <Sparkles size={14} className="text-accent-soft" />{publishedCount} published {publishedCount === 1 ? 'project' : 'projects'}
          {latestUpdate ? <span className="hidden border-l border-line pl-2 sm:inline">Updated {new Date(latestUpdate.published_at ?? latestUpdate.created_at).toLocaleDateString()}</span> : null}
        </div>
      </div>
      <div className="apx-roadmap-stats relative z-10 mt-5 grid gap-2 border-t border-line pt-4 sm:grid-cols-3">
        <RoadmapStat label="In development" value={inDevelopmentCount} color={ROADMAP_STATUS.in_progress.color} />
        <RoadmapStat label="Testing" value={testingCount} color={ROADMAP_STATUS.testing.color} />
        <RoadmapStat label="Released" value={releasedCount} color={ROADMAP_STATUS.released.color} />
      </div>
    </header>

    <div ref={viewTabListRef} role="tablist" aria-label="Roadmap sections" className="apx-roadmap-tabs relative flex gap-1 overflow-x-auto border-b border-line">
      {roadmapViews.map(({ id, label, icon: Icon }, index) => <button key={id} ref={(element) => { viewTabRefs.current[index] = element }} type="button" role="tab" id={`roadmap-tab-${id}`} aria-controls="roadmap-panel" aria-selected={view === id} tabIndex={view === id ? 0 : -1} onKeyDown={(event) => handleViewTabKey(event, index)} onClick={() => selectView(id)} className={`relative z-10 inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-xs transition-colors ${view === id ? 'font-medium text-accent-soft' : 'text-muted hover:text-ink'} ${focusRing}`}><Icon size={14} />{label}</button>)}
      <span aria-hidden="true" className="apx-roadmap-tab-indicator pointer-events-none absolute bottom-0 left-0 z-20 h-0.5 rounded-full bg-accent" style={{ width: `${tabIndicator.width}px`, transform: `translateX(${tabIndicator.left}px)` }} />
    </div>

    {view === 'ideas' ? <div id="roadmap-panel" role="tabpanel" aria-labelledby="roadmap-tab-ideas" tabIndex={0} className="apx-roadmap-ideas grid items-start gap-4 focus-visible:outline-2 focus-visible:outline-accent xl:grid-cols-[minmax(0,1fr)_300px]"><FeedbackCenterPanel mode="suggestions" /><WhatsNewFeedbackCard /></div> : <main id="roadmap-panel" role="tabpanel" aria-labelledby={`roadmap-tab-${view}`} tabIndex={0} className="apx-roadmap-panel min-w-0 space-y-4 focus-visible:outline-2 focus-visible:outline-accent">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-base font-semibold text-ink">{roadmapViews.find((item) => item.id === view)?.label}</h2><p className="mt-1 text-xs text-muted">Official APX development status and public checklist updates.</p></div>
        {categories.length > 1 ? <label className="text-[10px] text-muted">Category<select className={`${field} mt-1 min-w-44 py-2 text-xs`} value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label> : null}
      </div>

      {error ? <section role="alert" className="rounded-lg border border-rose-400/30 bg-rose-950/20 px-4 py-3"><p className="text-sm text-rose-200">{error}</p><button type="button" onClick={() => void refresh()} className="mt-2 text-xs text-accent-soft">Try loading again</button></section> : null}
      {releaseError ? <p role="status" className="text-xs text-muted">Release details could not load. Status and checklist records are still available.</p> : null}

      {loading ? <div role="status" aria-label="Loading roadmap projects" className="grid gap-3 lg:grid-cols-2"><RoadmapSkeleton /><RoadmapSkeleton /><RoadmapSkeleton /><RoadmapSkeleton /></div>
        : visible.length ? <div className="apx-roadmap-grid grid items-start gap-3 lg:grid-cols-2">{visible.map((feature) => <RoadmapFeatureCard key={feature.id} feature={feature} releases={releases} onChanged={() => void refresh()} />)}</div>
          : <section className={`${card} apx-roadmap-empty px-5 py-12 text-center`}><span className="mx-auto grid h-11 w-11 place-items-center rounded-xl border border-line bg-background text-accent-soft"><Compass size={19} /></span><p className="mt-4 text-[10px] font-semibold tracking-[0.17em] text-accent-soft">BUILT BY PLAYERS</p><h3 className="mt-2 text-base font-medium text-ink">{features.length === 0 ? 'Something new is always on the horizon.' : emptyHeading(view)}</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{features.length === 0 ? 'The Roadmap brings released APX features, current work, and the next ideas together. Your voice belongs in it.' : emptyCopy(view)}</p><button type="button" onClick={() => selectView('ideas')} className="apx-roadmap-primary mt-5 inline-flex min-h-9 items-center gap-2 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"><Lightbulb size={14} />Share what APX should build <ArrowRight size={13} /></button></section>}
    </main>}
  </div>
}

function RoadmapStat({ label, value, color }: { label: string; value: number; color: string }) {
  return <div className="apx-roadmap-stat flex items-center gap-2 rounded-md bg-background/40 px-3 py-2"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} /><span className="text-xs text-muted">{label}</span><span className="ml-auto text-sm font-semibold tabular-nums text-ink">{value}</span></div>
}

function RoadmapSkeleton() {
  return <div className={`${card} p-5`}><div className="h-10 w-10 animate-pulse rounded-lg bg-white/10 motion-reduce:animate-none" /><div className="mt-4 h-4 w-2/3 animate-pulse rounded bg-white/10 motion-reduce:animate-none" /><div className="mt-3 h-3 w-full animate-pulse rounded bg-white/5 motion-reduce:animate-none" /><div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-white/5 motion-reduce:animate-none" /></div>
}

function emptyHeading(view: RoadmapView) {
  const headings: Partial<Record<RoadmapView, string>> = { in_progress: 'Nothing in active development yet.', up_next: 'No upcoming projects have been published.', testing: 'No projects are in testing right now.', released: 'No roadmap projects have been marked released yet.', following: 'You’re not following any projects yet.' }
  return headings[view] ?? 'No roadmap projects match this view.'
}

function emptyCopy(view: RoadmapView) {
  const copy: Partial<Record<RoadmapView, string>> = { in_progress: 'When a published project moves into development, it will show up here.', up_next: 'The APX team will share planned work here when it is ready to announce.', testing: 'Testing opportunities will appear only when they are actually available.', released: 'Released roadmap work will be linked to its published APX release notes.', following: 'Follow a roadmap project to keep it in this list and control its update notifications.' }
  return copy[view] ?? 'Try another roadmap section or clear the category filter.'
}
