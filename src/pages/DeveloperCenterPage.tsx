import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Activity, ArrowUpRight, Bug, Check, CircleAlert, Clock3, Coins, Compass, FileText, Flag, Plus, Rocket, Search, ShieldCheck, Users, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { Avatar } from '../components/Avatar.tsx'
import { FeedbackCenterPanel } from '../components/FeedbackCenterPanels.tsx'
import { formatReleaseDate } from '../data/whatsNew.ts'
import { isFeedbackAdmin } from '../services/feedback.ts'
import {
  loadDeveloperMetrics,
  loadBetaTesters,
  loadDeveloperActivity,
  loadDeveloperReleases,
  publishDeveloperRelease,
  saveDeveloperRelease,
  searchProfilesForBeta,
  setBetaTester,
  type BetaTester,
  type DeveloperActivity,
  type DeveloperProfileMatch,
  type DeveloperRelease,
  type DeveloperReleaseItem,
} from '../services/developer.ts'
import { supabase } from '../lib/supabase.ts'
import { EconomyAdminPanel } from './EconomyAdminPanel.tsx'
import { RoadmapManagementPanel } from '../components/RoadmapManagementPanel.tsx'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

type View = 'overview' | 'bugs' | 'suggestions' | 'releases' | 'beta' | 'activity' | 'economy' | 'profile' | 'roadmap'
const views: { id: View; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'roadmap', label: 'Roadmap', icon: Compass },
  { id: 'bugs', label: 'Bug reports', icon: Bug },
  { id: 'suggestions', label: 'Suggestions', icon: Flag },
  { id: 'releases', label: 'Releases', icon: Rocket },
  { id: 'beta', label: 'Beta testers', icon: Users },
  { id: 'activity', label: 'Activity', icon: Clock3 },
  { id: 'economy', label: 'Economy', icon: Coins },
  { id: 'profile', label: 'Developer profile', icon: ShieldCheck },
]

export function DeveloperCenterPage() {
  const { user, profile, assuranceLoading, currentLevel } = useAuth()
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [view, setView] = useState<View>('overview')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void isFeedbackAdmin().then((allowed) => { if (current) setAuthorized(allowed) }).catch((cause) => {
      if (current) { setAuthorized(false); setError(cause instanceof Error ? cause.message : 'Developer access could not be verified.') }
    })
    return () => { current = false }
  }, [user?.id])

  if (authorized === null) return <div role="status" className="mx-auto max-w-6xl py-16 text-center text-sm text-muted">Verifying developer access with Supabase…</div>
  if (!authorized) return <div className="mx-auto max-w-xl py-10"><section className={`${card} p-6`}><ShieldCheck className="text-accent" size={20} /><h1 className="mt-3 text-xl font-semibold text-ink">Developer access required</h1><p className="mt-2 text-sm leading-6 text-muted">This area is checked by Supabase for every privileged request. Your current sign-in does not have a trusted APX developer role.</p>{error ? <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p> : null}<p className="mt-4 text-xs leading-5 text-muted">Ask an APX administrator to add the role through a trusted Auth Admin operation. Profile settings cannot grant developer access.</p><Link to="/" className="mt-4 inline-flex text-sm text-accent-soft hover:text-ink">Return to APX home</Link></section></div>

  return <div className="mx-auto max-w-6xl space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
      <div><p className="text-[10px] font-semibold tracking-[0.18em] text-accent-soft">APX WORKSPACE</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Developer Center</h1><p className="mt-2 text-sm text-muted">A private workspace for player feedback and product releases.</p></div>
      <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-muted"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Supabase authorization active</span>
    </header>

    <nav aria-label="Developer sections" className="flex gap-1 overflow-x-auto border-b border-line">
      {views.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => { setView(id); setError(null) }} className={`relative inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-xs transition-colors ${view === id ? 'font-medium text-accent-soft' : 'text-muted hover:text-ink'} ${focusRing}`}><Icon size={14} />{label}{view === id ? <span className="absolute inset-x-3 bottom-0 h-0.5 bg-accent" /> : null}</button>)}
    </nav>

    {error ? <p role="alert" className="rounded-md border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2 text-sm text-rose-200">{error}</p> : null}
    {view === 'overview' ? <Overview onError={setError} onNavigate={setView} /> : null}
    {view === 'bugs' ? <FeedbackCenterPanel mode="developer" initialKind="bug" /> : null}
    {view === 'suggestions' ? <FeedbackCenterPanel mode="developer" initialKind="idea" /> : null}
    {view === 'releases' ? <ReleaseManager onError={setError} /> : null}
    {view === 'beta' ? <BetaManager onError={setError} /> : null}
    {view === 'activity' ? <ActivityFeed onError={setError} /> : null}
    {view === 'economy' ? <EconomyAdminPanel /> : null}
    {view === 'profile' ? <DeveloperProfile user={user} profile={profile} assuranceLoading={assuranceLoading} currentLevel={currentLevel} onError={setError} /> : null}
    {view === 'roadmap' ? <RoadmapManagementPanel /> : null}
  </div>
}

function Overview({ onError, onNavigate }: { onError: (message: string | null) => void; onNavigate: (view: View) => void }) {
  const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof loadDeveloperMetrics>> | null>(null)
  const [activity, setActivity] = useState<DeveloperActivity[]>([])
  const [release, setRelease] = useState<DeveloperRelease | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let current = true
    void Promise.all([loadDeveloperMetrics(), loadDeveloperActivity(), loadDeveloperReleases()])
      .then(([nextMetrics, nextActivity, releases]) => {
        if (!current) return
        setMetrics(nextMetrics); setActivity(nextActivity.slice(0, 5)); setRelease(releases.find((item) => item.status === 'published') ?? null); onError(null)
      })
      .catch((cause) => { if (current) onError(cause instanceof Error ? cause.message : 'Developer overview could not load.') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [onError])

  const cards = [
    { label: 'Open bug reports', value: metrics?.open_bugs, icon: Bug, view: 'bugs' as View },
    { label: 'Critical bugs', value: metrics?.critical_bugs, icon: CircleAlert, view: 'bugs' as View },
    { label: 'New suggestions', value: metrics?.new_suggestions, icon: Flag, view: 'suggestions' as View },
    { label: 'Awaiting review', value: metrics?.awaiting_review, icon: Activity, view: 'bugs' as View },
    { label: 'Recently resolved · 30 days', value: metrics?.recently_resolved, icon: Check, view: 'activity' as View },
    { label: 'Active beta testers', value: metrics?.active_beta_testers, icon: Users, view: 'beta' as View },
    { label: 'Current APX version', value: metrics?.current_version ?? release?.version ?? '—', icon: Rocket, view: 'releases' as View },
  ]

  return <div className="space-y-5">
    {loading ? <p role="status" className="text-sm text-muted">Loading live APX workspace data…</p> : null}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map(({ label, value, icon: Icon, view }) => <button key={label} type="button" onClick={() => onNavigate(view)} className={`${card} flex min-h-24 items-start gap-3 p-4 text-left transition-colors hover:border-accent/40`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent-muted text-accent-soft"><Icon size={16} /></span><span><span className="block text-xs text-muted">{label}</span><span className="mt-1 block text-xl font-semibold tabular-nums text-ink">{value ?? '—'}</span></span></button>)}</div>
    <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
      <section className={`${card} p-4`}><div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-ink">Recent development activity</h2><p className="mt-1 text-xs text-muted">Live report, status, release, and beta-management events.</p></div><button className="text-xs text-accent-soft hover:text-ink" onClick={() => onNavigate('activity')}>View activity</button></div><ActivityList items={activity} loading={loading} /></section>
      <section className={`${card} p-4`}><h2 className="text-sm font-semibold text-ink">Quick access</h2><div className="mt-3 grid gap-2">{[
        ['Review reports', 'bugs', Bug], ['Review suggestions', 'suggestions', Flag], ['Manage releases', 'releases', Rocket], ['Manage beta testers', 'beta', Users],
      ].map(([label, target, Icon]) => { const TypedIcon = Icon as typeof Activity; return <button key={String(target)} onClick={() => onNavigate(target as View)} className="flex items-center justify-between rounded-md border border-line px-3 py-2.5 text-left text-xs text-muted transition-colors hover:border-accent/35 hover:text-ink"><span className="inline-flex items-center gap-2"><TypedIcon size={14} />{String(label)}</span><ArrowUpRight size={13} /></button> })}</div><p className="mt-4 text-[11px] leading-5 text-muted">No email addresses, private messages, or internal note contents are included in dashboard activity.</p></section>
    </div>
  </div>
}

function ActivityList({ items, loading }: { items: DeveloperActivity[]; loading: boolean }) {
  if (loading) return <p className="py-6 text-center text-xs text-muted">Loading activity…</p>
  if (!items.length) return <p className="py-8 text-center text-xs text-muted">No development events yet.</p>
  return <ol className="mt-4 divide-y divide-line">{items.map((event) => <li key={event.id} className="flex items-start justify-between gap-3 py-3"><span className="min-w-0"><span className="block truncate text-xs font-medium text-ink">{humanizeEvent(event.event_type)} · {event.subject}</span><span className="mt-1 block text-[10px] text-muted">{event.actor_username ? `@${event.actor_username} · ` : ''}{new Date(event.created_at).toLocaleString()}</span></span><FileText size={14} className="mt-0.5 shrink-0 text-muted" /></li>)}</ol>
}

function humanizeEvent(value: string) { return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }

function ReleaseManager({ onError }: { onError: (message: string | null) => void }) {
  const [releases, setReleases] = useState<DeveloperRelease[]>([])
  const [editing, setEditing] = useState<DeveloperRelease | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setReleases(await loadDeveloperReleases()); onError(null) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Release history could not load.') }
    finally { setLoading(false) }
  }, [onError])
  useEffect(() => { void refresh() }, [refresh])

  const newDraft = () => setEditing({ id: '', version: '', status: 'draft', released_at: null, published_at: null, created_at: '', updated_at: '', items: [] })
  async function save(release: DeveloperRelease) {
    setBusy(true); setNotice(null); onError(null)
    try { await saveDeveloperRelease({ id: release.id || null, version: release.version, released_at: release.released_at, items: release.items }); setNotice('Draft saved. The public release is unchanged until you publish.'); setEditing(null); await refresh() }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Draft could not be saved.') }
    finally { setBusy(false) }
  }
  async function publish(release: DeveloperRelease) {
    if (!window.confirm(`Publish ${release.version}? It will appear in What's New for APX players.`)) return
    setBusy(true); onError(null)
    try { await publishDeveloperRelease(release.id); setNotice(`${release.version} is published.`); setEditing(null); await refresh() }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Release could not be published.') }
    finally { setBusy(false) }
  }

  return <div className="grid items-start gap-4 xl:grid-cols-[minmax(240px,0.8fr)_minmax(0,1.2fr)]">
    <section className={`${card} min-w-0 p-4`}><div className="flex items-center justify-between gap-2"><div><h2 className="text-sm font-semibold text-ink">Release history</h2><p className="mt-1 text-xs text-muted">Published versions and unpublished drafts.</p></div><button type="button" onClick={newDraft} aria-label="Create release draft" className={`${secondaryButton} h-9 w-9 px-0`}><Plus size={15} /></button></div>
      {loading ? <p role="status" className="py-6 text-center text-xs text-muted">Loading releases…</p> : releases.length ? <ul className="mt-3 space-y-1">{releases.map((release) => <li key={release.id}><button type="button" onClick={() => setEditing(release.status === 'draft' ? release : null)} className={`w-full rounded-md border px-3 py-2.5 text-left transition-colors ${editing?.id === release.id ? 'border-accent/50 bg-accent-muted' : 'border-transparent hover:border-line hover:bg-white/[0.03]'}`}><span className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-ink">{release.version}</span><span className="text-[10px] uppercase tracking-wide text-muted">{release.status}</span></span><span className="mt-1 block text-[10px] text-muted">{release.items.length} note{release.items.length === 1 ? '' : 's'} · {release.released_at ? formatReleaseDate(release.released_at) : 'Date not set'}</span></button></li>)}</ul> : <p className="py-8 text-center text-xs text-muted">No releases in Supabase yet.</p>}
    </section>
    <section className={`${card} min-w-0 p-4`}>
      {notice ? <p role="status" className="mb-3 text-xs text-emerald-300">{notice}</p> : null}
      {editing ? <ReleaseDraftEditor key={editing.id || 'new'} initial={editing} busy={busy} onSave={(release) => void save(release)} onPublish={() => void publish(editing)} onCancel={() => setEditing(null)} /> : <div className="grid min-h-48 place-items-center text-center"><div><Rocket size={20} className="mx-auto text-accent-soft" /><h3 className="mt-3 text-sm font-medium text-ink">Choose a draft or start a release</h3><p className="mt-1 text-xs text-muted">Publishing release notes is separate from deploying APX.</p>{releases.some((release) => release.status === 'published') ? <p className="mt-3 text-[10px] text-muted">Published releases are locked to preserve the player-facing history.</p> : null}</div></div>}
    </section>
  </div>
}

function ReleaseDraftEditor({ initial, busy, onSave, onPublish, onCancel }: { initial: DeveloperRelease; busy: boolean; onSave: (release: DeveloperRelease) => void; onPublish: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial)
  const [itemType, setItemType] = useState<DeveloperReleaseItem['item_type']>('feature')
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [howToUse, setHowToUse] = useState('')
  const [details, setDetails] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const releasedAtValue = draft.released_at ? new Date(draft.released_at).toISOString().slice(0, 16) : ''
  function addItem(event: FormEvent) {
    event.preventDefault(); setFormError(null)
    if (!title.trim()) { setFormError('Add a title for this release note.'); return }
    setDraft({ ...draft, items: [...draft.items, { item_type: itemType, title: title.trim(), summary: summary.trim(), how_to_use: howToUse.split('\n').map((line) => line.trim()).filter(Boolean), details: details.split('\n').map((line) => line.trim()).filter(Boolean), position: draft.items.length }] })
    setTitle(''); setSummary(''); setHowToUse(''); setDetails('')
  }
  return <div>
    <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold tracking-[0.16em] text-accent-soft">{draft.id ? 'EDIT DRAFT' : 'NEW DRAFT'}</p><h2 className="mt-1 text-base font-semibold text-ink">Release notes</h2></div><button type="button" onClick={onCancel} aria-label="Close draft editor" className="rounded p-1 text-muted hover:text-ink"><X size={15} /></button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs text-muted">Version<input className={`${field} mt-1`} maxLength={32} value={draft.version} onChange={(e) => setDraft({ ...draft, version: e.target.value })} placeholder="v0.3" /></label><label className="text-xs text-muted">Release time<input type="datetime-local" className={`${field} mt-1`} value={releasedAtValue} onChange={(e) => setDraft({ ...draft, released_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label></div>
    <div className="mt-4 space-y-2">{draft.items.map((item, index) => <article key={`${item.title}-${index}`} className="flex items-start justify-between gap-2 rounded-md border border-line bg-background p-3"><div className="min-w-0"><p className="text-[10px] uppercase tracking-wide text-accent-soft">{humanizeEvent(item.item_type)}</p><p className="mt-1 text-sm font-medium text-ink">{item.title}</p><p className="mt-1 text-xs leading-5 text-muted">{item.summary}</p></div><button type="button" aria-label={`Remove ${item.title}`} onClick={() => setDraft({ ...draft, items: draft.items.filter((_, itemIndex) => itemIndex !== index) })} className="rounded p-1 text-muted hover:text-rose-300"><X size={14} /></button></article>)}</div>
    <form onSubmit={addItem} className="mt-4 space-y-2 border-t border-line pt-4"><h3 className="text-xs font-semibold text-ink">Add a release item</h3><div className="grid gap-2 sm:grid-cols-2"><select aria-label="Release item type" className={field} value={itemType} onChange={(e) => setItemType(e.target.value as DeveloperReleaseItem['item_type'])}><option value="feature">New feature</option><option value="improvement">Improvement</option><option value="bug_fix">Bug fix</option><option value="known_issue">Known issue</option></select><input className={field} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Feature or fix title" /></div><textarea className={`${field} min-h-16`} maxLength={500} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Short player-facing description" /><textarea className={`${field} min-h-16`} value={howToUse} onChange={(e) => setHowToUse(e.target.value)} placeholder="How to use it (one step per line) · optional" /><textarea className={`${field} min-h-16`} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Details (one item per line) · optional" />{formError ? <p role="alert" className="text-xs text-rose-300">{formError}</p> : null}<button type="submit" className={secondaryButton}><Plus size={13} />Add item</button></form>
    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-4"><button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button><button type="button" onClick={() => onSave(draft)} disabled={busy || !draft.version.trim()} className={secondaryButton}>Save draft</button>{draft.id ? <button type="button" onClick={onPublish} disabled={busy || draft.status !== 'draft' || draft.items.length === 0} className={primaryButton}><Check size={14} />Publish release</button> : null}</div>
    {!draft.id ? <p className="mt-2 text-right text-[10px] text-muted">Save the draft before publishing it.</p> : null}
  </div>
}

function BetaManager({ onError }: { onError: (message: string | null) => void }) {
  const [testers, setTesters] = useState<BetaTester[]>([])
  const [matches, setMatches] = useState<DeveloperProfileMatch[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const activeIds = useMemo(() => new Set(testers.filter((tester) => tester.active).map((tester) => tester.user_id)), [testers])

  const refresh = useCallback(async () => {
    try { setTesters(await loadBetaTesters()); onError(null) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Beta accounts could not load.') }
    finally { setLoading(false) }
  }, [onError])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    let current = true
    if (search.trim().length < 2) { setMatches([]); return }
    const timer = window.setTimeout(() => { void searchProfilesForBeta(search.trim()).then((result) => { if (current) setMatches(result) }).catch((cause) => onError(cause instanceof Error ? cause.message : 'Player search failed.')) }, 250)
    return () => { current = false; window.clearTimeout(timer) }
  }, [search, onError])

  async function toggle(userId: string, active: boolean) {
    setBusyId(userId); onError(null)
    try { await setBetaTester(userId, active); await refresh() }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Beta tester status could not be updated.') }
    finally { setBusyId(null) }
  }
  const visibleMatches = matches.filter((match) => !activeIds.has(match.user_id))

  return <div className="space-y-4">
    <section className={`${card} p-4`}><div className="flex items-start gap-3"><Users size={17} className="mt-0.5 text-accent-soft" /><div><h2 className="text-sm font-semibold text-ink">Beta accounts</h2><p className="mt-1 text-xs leading-5 text-muted">New APX accounts are enrolled as beta members automatically. Account email addresses are never returned.</p></div></div><label className="relative mt-4 block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className={`${field} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a player by APX username or display name" /></label>{visibleMatches.length ? <ul className="mt-2 divide-y divide-line rounded-md border border-line">{visibleMatches.map((player) => <li key={player.user_id} className="flex items-center justify-between gap-3 px-3 py-2"><span className="min-w-0"><span className="block truncate text-xs text-ink">{player.display_name}</span><span className="text-[10px] text-muted">@{player.username}</span></span><button type="button" disabled={busyId === player.user_id} onClick={() => void toggle(player.user_id, true)} className={`${secondaryButton} h-8 px-2.5 text-xs`}><Plus size={13} />Add tester</button></li>)}</ul> : null}</section>
    <section className={`${card} p-4`}><h2 className="text-sm font-semibold text-ink">Active beta testers <span className="ml-1 text-muted">{testers.filter((tester) => tester.active).length}</span></h2>{loading ? <p role="status" className="py-6 text-center text-xs text-muted">Loading beta accounts…</p> : testers.length ? <ul className="mt-3 divide-y divide-line">{testers.map((tester) => <li key={tester.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="flex min-w-0 items-center gap-3"><Avatar initials={tester.display_name.slice(0, 2).toUpperCase()} size="sm" /><span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-ink"><span className="truncate">{tester.display_name} <span className="font-normal text-muted">@{tester.username}</span></span><span className="inline-flex items-center rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-accent-soft">Beta</span></span><span className="mt-1 block text-[10px] text-muted">Joined {new Date(tester.joined_at).toLocaleDateString()} · {tester.account_status}</span></span></div><button type="button" disabled={busyId === tester.user_id} onClick={() => void toggle(tester.user_id, false)} className={`${secondaryButton} h-8 px-2.5 text-xs`}><X size={13} />Remove</button></li>)}</ul> : <p className="py-8 text-center text-xs text-muted">No beta testers have been assigned yet.</p>}</section>
    <p className="text-[11px] leading-5 text-muted">Beta badges are planned to convert to Founders tags when APX launches. No founder tag is granted before launch.</p>
  </div>
}

function ActivityFeed({ onError }: { onError: (message: string | null) => void }) {
  const [items, setItems] = useState<DeveloperActivity[]>([])
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    try { setItems(await loadDeveloperActivity()); onError(null) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Activity could not load.') }
    finally { setLoading(false) }
  }, [onError])
  useEffect(() => { void refresh() }, [refresh])
  return <section className={`${card} p-4`}><div className="flex items-center gap-2"><Activity size={16} className="text-accent-soft" /><div><h2 className="text-sm font-semibold text-ink">Development activity</h2><p className="mt-1 text-xs text-muted">Reports, status changes, replies, beta management, and releases.</p></div></div><ActivityList items={items} loading={loading} /></section>
}

function DeveloperProfile({ user, profile, assuranceLoading, currentLevel, onError }: { user: ReturnType<typeof useAuth>['user']; profile: ReturnType<typeof useAuth>['profile']; assuranceLoading: boolean; currentLevel: string | null; onError: (message: string | null) => void }) {
  const [mfa, setMfa] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    if (!supabase) return
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (!current) return
      if (error) { onError('MFA status could not be checked.'); setMfa(null); return }
      const verified = data.totp.some((factor) => factor.status === 'verified')
      setMfa(verified ? 'Authenticator active' : 'No verified MFA factor')
    })
    return () => { current = false }
  }, [onError])
  const role = user?.app_metadata?.apx_role
  return <section className={`${card} p-5`}><div className="flex items-start gap-4"><Avatar initials={profile?.display_name.slice(0, 2).toUpperCase() ?? 'AP'} size="lg" avatarUrl={profile?.avatar_url} apxFallback={Boolean(profile)} /><div><h2 className="text-base font-semibold text-ink">{profile?.display_name ?? 'APX Developer'}</h2><p className="text-sm text-muted">@{profile?.username ?? '—'}</p><span className="mt-2 inline-flex rounded-full border border-accent/30 bg-accent-muted px-2.5 py-1 text-[10px] uppercase tracking-wide text-accent-soft">{role === 'admin' ? 'Administrator' : 'Developer'}</span></div></div><div className="mt-5 grid gap-3 border-t border-line pt-4 sm:grid-cols-2"><ProfileFact label="Authorization" value="Trusted Supabase app metadata" /><ProfileFact label="Account security" value={assuranceLoading ? 'Checking sign-in level…' : currentLevel === 'aal2' ? 'MFA verified for this session' : 'Signed-in session'} /><ProfileFact label="Authenticator MFA" value={mfa ?? 'Checking…'} /><ProfileFact label="Email and credentials" value="Not displayed in Developer Center" /></div><p className="mt-4 text-[11px] leading-5 text-muted">Permissions are managed outside APX profile settings. This page does not expose session tokens, authenticator secrets, or recovery codes.</p></section>
}

function ProfileFact({ label, value }: { label: string; value: string }) { return <div className="rounded-md border border-line bg-background p-3"><p className="text-[10px] uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-xs text-ink">{value}</p></div> }
