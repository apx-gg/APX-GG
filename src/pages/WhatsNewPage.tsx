import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Clock3, Sparkles, Wrench } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { releaseNotes, formatReleaseDate, releaseReadKey } from '../data/whatsNew.ts'
import type { ReleaseHighlight, ReleaseNotes } from '../data/whatsNew.ts'
import { Modal } from '../components/Modal.tsx'
import { WhatsNewFeedbackCard } from '../components/WhatsNewFeedbackCard.tsx'
import { FeedbackCenterPanel } from '../components/FeedbackCenterPanels.tsx'
import { card, quietButton } from '../styles/ui.ts'
import { useAuth } from '../context/AuthContext.tsx'
import { isFeedbackAdmin } from '../services/feedback.ts'
import { loadPublicReleases } from '../services/developer.ts'
import { toReleaseNotes } from '../lib/releases.ts'

type Section = 'release' | 'report' | 'suggestions' | 'submissions' | 'developer'
const sections: { id: Section; label: string }[] = [
  { id: 'release', label: 'Release Notes' },
  { id: 'report', label: 'Report a Bug' },
  { id: 'suggestions', label: 'Feature Suggestions' },
  { id: 'submissions', label: 'My Submissions' },
  { id: 'developer', label: 'Developer Updates' },
]

export function WhatsNewPage() {
  const [selectedHighlight, setSelectedHighlight] = useState<ReleaseHighlight | null>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const tabButtonRefs = useRef(new Map<Section, HTMLButtonElement>())
  const [tabIndicator, setTabIndicator] = useState({ left: 0, width: 0 })
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  const userId = user?.id
  const [isAdmin, setIsAdmin] = useState(false)
  const [databaseReleases, setDatabaseReleases] = useState<ReleaseNotes[] | null>(null)
  const requestedSection = searchParams.get('view') as Section | null
  const availableReleases = (databaseReleases
    ? [
        ...databaseReleases,
        ...releaseNotes.filter((bundled) => !databaseReleases.some((release) => release.version === bundled.version)),
      ]
    : releaseNotes)
    .sort((left, right) => new Date(left.releasedAt ?? 0).getTime() - new Date(right.releasedAt ?? 0).getTime())
  const latestPublishedRelease = [...availableReleases].reverse().find((release) => release.published) ?? null
  const visibleReleases = latestPublishedRelease
    ? availableReleases.filter((release) => release.published).reverse()
    : availableReleases.filter((release) => !release.published).reverse()
  const showingDraft = !latestPublishedRelease

  useEffect(() => {
    if (!userId || !latestPublishedRelease) return
    try { window.localStorage.setItem(releaseReadKey(userId, latestPublishedRelease.id), 'read') }
    catch { /* The page still opens normally if browser storage is unavailable. */ }
  }, [userId, latestPublishedRelease])

  useEffect(() => {
    let live = true
    void isFeedbackAdmin().then((allowed) => { if (live) setIsAdmin(allowed) }).catch(() => { if (live) setIsAdmin(false) })
    void loadPublicReleases().then((releases) => { if (live && releases.length) setDatabaseReleases(releases.map(toReleaseNotes)) }).catch(() => { /* Continue showing the bundled release notes until the migration is applied. */ })
    return () => { live = false }
  }, [user?.id])

  const section = requestedSection === 'developer' && !isAdmin
    ? 'release'
    : sections.some((item) => item.id === requestedSection) ? requestedSection! : 'release'

  function selectSection(next: Section) {
    const params = new URLSearchParams(searchParams)
    if (next === 'release') params.delete('view')
    else params.set('view', next)
    setSearchParams(params)
  }

  const tabs = sections.filter((item) => item.id !== 'developer' || isAdmin)

  useLayoutEffect(() => {
    const tabList = tabListRef.current
    if (!tabList) return

    function updateIndicator() {
      const button = tabButtonRefs.current.get(section)
      if (!button) return
      setTabIndicator({ left: button.offsetLeft + 12, width: Math.max(0, button.offsetWidth - 24) })
    }

    updateIndicator()
    const observer = new ResizeObserver(updateIndicator)
    observer.observe(tabList)
    tabButtonRefs.current.forEach((button) => observer.observe(button))
    return () => observer.disconnect()
  }, [section, isAdmin])

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.18em] text-accent-soft">APX RELEASE NOTES</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">What’s New</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">Product updates, player ideas, and a direct line to the APX team.</p>
        </div>
        <div className="flex items-center gap-2">{showingDraft ? <span className="rounded-full border border-line px-3 py-1.5 text-[11px] text-muted">Next release · draft</span> : null}<Link to="/roadmap" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent/40 hover:text-ink">APX Roadmap <ArrowRight size={13} /></Link></div>
      </header>

      <div ref={tabListRef} role="tablist" aria-label="What's New and Feedback Center" className="relative flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((item) => <button
          key={item.id}
          ref={(element) => {
            if (element) tabButtonRefs.current.set(item.id, element)
            else tabButtonRefs.current.delete(item.id)
          }}
          type="button"
          role="tab"
          aria-selected={section === item.id}
          onClick={() => selectSection(item.id)}
          className={`relative shrink-0 px-3 py-2.5 text-xs transition-colors ${section === item.id ? 'font-medium text-accent-soft' : 'text-muted hover:text-ink'}`}
        >
          {item.label}
        </button>)}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 z-10 h-0.5 rounded-full bg-accent transition-[transform,width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${tabIndicator.width}px`, transform: `translateX(${tabIndicator.left}px)` }}
        />
      </div>

      {section === 'report' ? <div className="mx-auto max-w-2xl"><WhatsNewFeedbackCard /></div> : <div>
        <main className="min-w-0">
          {section === 'suggestions' ? <FeedbackCenterPanel mode="suggestions" /> : null}
          {section === 'submissions' ? <FeedbackCenterPanel mode="submissions" /> : null}
          {section === 'developer' && isAdmin ? <FeedbackCenterPanel mode="developer" /> : null}
          {section === 'release' ? <div className="space-y-6">
            {visibleReleases.length === 0 ? (
              <section className={`${card} px-5 py-12 text-center`}>
                <Sparkles size={20} className="mx-auto text-accent-soft" />
                <h2 className="mt-3 text-base font-medium text-ink">No updates published yet</h2>
                <p className="mt-1 text-sm text-muted">New APX release notes will appear here.</p>
              </section>
            ) : visibleReleases.map((release) => (
              <article key={release.id} className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="font-medium text-ink">{release.version}</span>
                  <span className="inline-flex items-center gap-1.5"><Clock3 size={12} />{release.releasedAt ? formatReleaseDate(release.releasedAt) : 'Release time pending · Eastern Time'}</span>
                </div>
                <div className="grid gap-3">
                  {release.highlights.map((highlight) => <section key={highlight.title} className="release-hero relative overflow-hidden rounded-lg border border-accent/25 bg-surface p-5 sm:p-7">
                    <div className="relative z-10 max-w-3xl">
                      <p className="inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-accent-soft"><Sparkles size={13} /> FEATURED UPDATE</p>
                      <h2 className="mt-3 text-xl font-semibold tracking-tight text-ink sm:text-2xl">{highlight.title}</h2>
                      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{highlight.summary}</p>
                      {highlight.details.length ? <ul className="mt-4 space-y-2 border-t border-line/80 pt-4 text-sm leading-6 text-muted">
                        {highlight.details.map((detail) => <li key={detail} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{detail}</li>)}
                      </ul> : null}
                      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <button type="button" aria-label={`Read more about ${highlight.title}`} onClick={() => setSelectedHighlight(highlight)} className={`${quietButton} px-0 text-accent-soft hover:text-ink`}>
                          Read more <ArrowRight size={14} />
                        </button>
                        {highlight.actionHref && highlight.actionLabel ? <Link to={highlight.actionHref} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">{highlight.actionLabel}<ArrowRight size={13} /></Link> : null}
                      </div>
                    </div>
                    <div className="release-hero-mark" aria-hidden="true">APX</div>
                  </section>)}
                </div>
                {release.improvements.length ? <section className={`${card} p-4 sm:p-5`}>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><Wrench size={15} className="text-accent-soft" />Improvements & fixes</h2>
                  <ul className="mt-3 space-y-2 text-sm leading-6 text-muted">
                    {release.improvements.map((improvement) => <li key={improvement} className="flex gap-2"><ArrowUpRight size={14} className="mt-1 shrink-0 text-muted" />{improvement}</li>)}
                  </ul>
                </section> : null}
              </article>
            ))}
            {showingDraft ? <p className="text-xs leading-5 text-muted">This is a working preview. The daily update popup will appear after this entry is published.</p> : null}
          </div> : null}
        </main>
      </div>}

      {selectedHighlight ? <Modal title={selectedHighlight.title} onClose={() => setSelectedHighlight(null)}>
        <div className="space-y-5">
          <p className="text-sm leading-6 text-muted">{selectedHighlight.summary}</p>
          <section><h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-soft">How to use it</h3><ol className="mt-3 space-y-2 text-sm leading-6 text-muted">{selectedHighlight.howToUse.map((step, index) => <li key={step} className="flex gap-3"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-muted text-[10px] font-semibold text-accent-soft">{index + 1}</span><span>{step}</span></li>)}</ol></section>
          <section className="border-t border-line pt-4"><h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-soft">What we added</h3><ul className="mt-3 space-y-2 text-sm leading-6 text-muted">{selectedHighlight.details.map((feature) => <li key={feature} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{feature}</li>)}</ul></section>
          {selectedHighlight.actionHref && selectedHighlight.actionLabel ? <Link to={selectedHighlight.actionHref} onClick={() => setSelectedHighlight(null)} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">{selectedHighlight.actionLabel}<ArrowRight size={14} /></Link> : null}
        </div>
      </Modal> : null}
    </div>
  )
}
