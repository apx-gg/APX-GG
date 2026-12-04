import { useEffect, useState, type FormEvent } from 'react'
import { Activity, Archive as ArchiveIcon, ArrowDown, ArrowUp, Check, FilePlus2, Flag, Lightbulb, Plus, Rocket, Save, Send, Sparkles, Trash2, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useRoadmap } from '../hooks/useRoadmap.ts'
import { ROADMAP_CATEGORIES, ROADMAP_ICONS, ROADMAP_STATUS, ROADMAP_STATUSES, slugifyRoadmapTitle, type RoadmapFeature, type RoadmapStatus, type RoadmapTask } from '../lib/roadmap.ts'
import { loadAdminFeedback, type AdminFeedback } from '../services/feedback.ts'
import { loadPublicReleases, type DeveloperRelease } from '../services/developer.ts'
import { deleteRoadmapTask, publishRoadmapFeature, publishRoadmapUpdate, saveRoadmapFeature, saveRoadmapTask } from '../services/roadmap.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

type FeatureDraft = {
  id?: string
  title: string
  slug: string
  short_description: string
  description: string
  category: string
  status: RoadmapStatus
  icon: typeof ROADMAP_ICONS[number]
  priority: number
  is_featured: boolean
  is_published: boolean
  voting_enabled: boolean
  release_window: string
  release_reference: string
  archived: boolean
}
type TaskDraft = { id?: string; title: string; description: string; status: RoadmapStatus; is_public: boolean; public_note: string }
const blankFeature = (): FeatureDraft => ({ title: '', slug: '', short_description: '', description: '', category: 'General improvements', status: 'not_started', icon: 'sparkles', priority: 100, is_featured: false, is_published: false, voting_enabled: false, release_window: '', release_reference: '', archived: false })
const blankTask = (): TaskDraft => ({ title: '', description: '', status: 'not_started', is_public: true, public_note: '' })

export function RoadmapManagementPanel() {
  const { features, loading, error: roadmapError, refresh } = useRoadmap({ includeDrafts: true })
  const [releases, setReleases] = useState<DeveloperRelease[]>([])
  const [ideas, setIdeas] = useState<AdminFeedback[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<FeatureDraft | null>(null)
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null)
  const [updateTitle, setUpdateTitle] = useState('')
  const [updateBody, setUpdateBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const selected = features.find((feature) => feature.id === selectedId) ?? null

  useEffect(() => {
    let live = true
    void Promise.all([loadPublicReleases(), loadAdminFeedback({ kind: 'idea' })]).then(([releaseRows, ideaRows]) => {
      if (live) { setReleases(releaseRows); setIdeas(ideaRows) }
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Roadmap editor data could not be loaded.') })
    return () => { live = false }
  }, [])

  const published = features.filter((item) => item.is_published && !item.archived_at)
  const pendingIdeas = ideas.filter((item) => ['submitted', 'under_review', 'considering'].includes(item.status)).length
  const mostRequested = [...published].sort((a, b) => b.vote_count - a.vote_count)[0]
  const recentlyChanged = [...features].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()).slice(0, 3)

  function edit(feature: RoadmapFeature) {
    setSelectedId(feature.id)
    setDraft({
      id: feature.id, title: feature.title, slug: feature.slug, short_description: feature.short_description,
      description: feature.description, category: feature.category, status: feature.status, icon: feature.icon,
      priority: feature.priority, is_featured: feature.is_featured, is_published: feature.is_published,
      voting_enabled: feature.voting_enabled, release_window: feature.release_window ?? '',
      release_reference: feature.release_reference ?? '', archived: Boolean(feature.archived_at),
    })
    setTaskDraft(null); setNotice(null); setError(null)
  }

  function createDraft() {
    setSelectedId(null); setDraft(blankFeature()); setTaskDraft(null); setNotice(null); setError(null)
  }

  async function saveFeature(event?: FormEvent, suppliedDraft?: FeatureDraft) {
    event?.preventDefault()
    const currentDraft = suppliedDraft ?? draft
    if (!currentDraft) return
    const previous = selected
    if (previous && previous.status !== 'released' && currentDraft.status === 'released'
      && !window.confirm(`Mark “${currentDraft.title}” as released and notify players who follow it? Make sure the linked release is published first.`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const savedId = await saveRoadmapFeature({
        ...currentDraft,
        short_description: currentDraft.short_description,
        release_window: currentDraft.release_window || null,
        release_reference: currentDraft.release_reference || null,
        archived: currentDraft.archived,
      })
      setSelectedId(savedId)
      setDraft((current) => current ? { ...currentDraft, id: savedId } : current)
      setNotice('Roadmap feature saved. Drafts remain private until you publish them.')
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Roadmap feature could not be saved.') }
    finally { setBusy(false) }
  }

  async function publishFeature() {
    if (!draft?.id || draft.is_published) return
    if (!window.confirm(`Publish “${draft.title}” on the APX Roadmap?`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      await publishRoadmapFeature(draft.id)
      setDraft((current) => current ? { ...current, is_published: true } : current)
      setNotice('Roadmap feature published.')
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Roadmap feature could not be published.') }
    finally { setBusy(false) }
  }

  async function archiveFeature() {
    if (!draft?.id) return
    if (!window.confirm(`Archive “${draft.title}”? It will no longer appear on the public roadmap.`)) return
    await saveFeature(undefined, { ...draft, archived: true })
  }

  async function saveTask(event: FormEvent) {
    event.preventDefault()
    if (!draft?.id || !taskDraft) return
    const taskId = taskDraft.id
    const existing = selected?.tasks.find((item) => item.id === taskId)
    setBusy(true); setError(null); setNotice(null)
    try {
      await saveRoadmapTask({
        id: taskId ?? null, feature_id: draft.id, title: taskDraft.title, description: taskDraft.description,
        status: taskDraft.status, is_public: taskDraft.is_public,
        display_order: existing?.display_order ?? ((selected?.tasks.length ?? 0) * 10),
        public_note: taskDraft.public_note || null,
      })
      setTaskDraft(null); setNotice('Checklist item saved.')
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Checklist item could not be saved.') }
    finally { setBusy(false) }
  }

  async function removeTask(task: RoadmapTask) {
    if (!window.confirm(`Delete checklist item “${task.title}”?`)) return
    setBusy(true); setError(null)
    try { await deleteRoadmapTask(task.id); setNotice('Checklist item deleted.'); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Checklist item could not be deleted.') }
    finally { setBusy(false) }
  }

  async function moveTask(index: number, direction: -1 | 1) {
    if (!selected || !draft?.id) return
    const tasks = [...selected.tasks]
    const target = index + direction
    if (target < 0 || target >= tasks.length) return
    ;[tasks[index], tasks[target]] = [tasks[target]!, tasks[index]!]
    setBusy(true); setError(null)
    try {
      for (const [order, task] of tasks.entries()) await saveRoadmapTask({ id: task.id, feature_id: draft.id, title: task.title, description: task.description, status: task.status, display_order: order * 10, is_public: task.is_public, public_note: task.public_note })
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Checklist order could not be saved.') }
    finally { setBusy(false) }
  }

  async function publishUpdate(event: FormEvent) {
    event.preventDefault()
    if (!selected?.is_published || !updateTitle.trim() || !updateBody.trim()) return
    setBusy(true); setError(null); setNotice(null)
    try { await publishRoadmapUpdate(selected.id, updateTitle, updateBody); setUpdateTitle(''); setUpdateBody(''); setNotice('Public developer update published.'); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Developer update could not be published.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Published features" value={published.length} icon={Sparkles} />
      <Metric label="Not started" value={published.filter((item) => item.status === 'not_started').length} icon={Rocket} />
      <Metric label="In development" value={published.filter((item) => item.status === 'in_progress').length} icon={Activity} />
      <Metric label="In testing" value={published.filter((item) => item.status === 'testing' || item.status === 'community_beta').length} icon={Users} />
      <Metric label="Released" value={published.filter((item) => item.status === 'released').length} icon={Check} />
      <Metric label="Pending player ideas" value={pendingIdeas} icon={Lightbulb} />
      <Metric label="Most requested" value={mostRequested ? `${mostRequested.title} · ${mostRequested.vote_count}` : '—'} icon={Flag} />
      <div className={`${card} p-3 sm:col-span-2`}><p className="text-[10px] text-muted">Recently updated</p>{recentlyChanged.length ? <ul className="mt-1 space-y-1">{recentlyChanged.map((item) => <li key={item.id} className="flex items-center justify-between gap-3 text-xs"><span className="truncate text-ink">{item.title}{!item.is_published ? ' · draft' : ''}</span><span className="shrink-0 text-[10px] text-muted">{new Date(item.updated_at).toLocaleDateString()}</span></li>)}</ul> : <p className="mt-1 text-xs text-muted">No roadmap edits yet.</p>}</div>
    </section>

    {roadmapError ? <p role="alert" className="rounded-md border border-rose-400/25 bg-rose-950/15 p-3 text-xs text-rose-200">{roadmapError}</p> : null}
    {error ? <p role="alert" className="rounded-md border border-rose-400/25 bg-rose-950/15 p-3 text-xs text-rose-200">{error}</p> : null}
    {notice ? <p role="status" className="rounded-md border border-emerald-400/20 bg-emerald-950/10 p-3 text-xs text-emerald-200">{notice}</p> : null}

    <div className="grid items-start gap-3 xl:grid-cols-[minmax(240px,0.75fr)_minmax(0,1.25fr)]">
      <section className={`${card} min-w-0 p-3`}>
        <div className="flex items-center justify-between gap-2 px-1"><div><h2 className="text-sm font-semibold text-ink">Roadmap projects</h2><p className="mt-1 text-[10px] text-muted">Drafts are visible only to developers.</p></div><button type="button" onClick={createDraft} aria-label="Create roadmap draft" className={`${secondaryButton} h-9 w-9 px-0`}><Plus size={15} /></button></div>
        {loading ? <p role="status" className="py-6 text-center text-xs text-muted">Loading roadmap projects…</p> : features.length ? <ul className="mt-3 max-h-[60vh] space-y-1 overflow-y-auto">{features.map((feature) => <li key={feature.id}><button type="button" onClick={() => edit(feature)} className={`w-full rounded-md border px-3 py-2.5 text-left transition-colors ${selectedId === feature.id ? 'border-accent/40 bg-accent-muted' : 'border-transparent hover:border-line hover:bg-white/[0.03]'}`}><span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-medium text-ink">{feature.title}</span><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: ROADMAP_STATUS[feature.status].color }} /></span><span className="mt-1 block text-[10px] text-muted">{feature.is_published ? 'Published' : 'Draft'} · {ROADMAP_STATUS[feature.status].label}</span></button></li>)}</ul> : <p className="px-2 py-8 text-center text-xs text-muted">No roadmap records yet. Create the first draft when real project details are ready.</p>}
        <Link to="/roadmap" className="mt-3 inline-flex items-center gap-1 px-2 text-xs text-accent-soft hover:text-ink">Preview public roadmap <Rocket size={12} /></Link>
      </section>

      {draft ? <section className={`${card} min-w-0 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-semibold tracking-[0.15em] text-accent-soft">{draft.id ? draft.is_published ? 'PUBLISHED FEATURE' : 'FEATURE DRAFT' : 'NEW FEATURE DRAFT'}</p><h2 className="mt-1 text-base font-semibold text-ink">{draft.title || 'Create roadmap feature'}</h2></div>{draft.id && draft.is_published ? <Link to={`/roadmap#roadmap-feature-${draft.slug}`} className="text-[11px] text-accent-soft hover:text-ink">Open public page ↗</Link> : null}</div>
        <form onSubmit={(event) => void saveFeature(event)} className="mt-4 space-y-3">
          <label className="block space-y-1 text-xs text-muted">Feature name<input required minLength={3} maxLength={100} className={field} value={draft.title} onChange={(event) => setDraft((current) => current ? { ...current, title: event.target.value, slug: !current.id && current.slug === slugifyRoadmapTitle(current.title) ? slugifyRoadmapTitle(event.target.value) : current.slug } : current)} placeholder="Feature title" /></label>
          <label className="block space-y-1 text-xs text-muted">Public URL slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} className={field} value={draft.slug} onChange={(event) => setDraft((current) => current ? { ...current, slug: event.target.value } : current)} placeholder="feature-slug" /></label>
          <label className="block space-y-1 text-xs text-muted">Short description<input maxLength={220} className={field} value={draft.short_description} onChange={(event) => setDraft((current) => current ? { ...current, short_description: event.target.value } : current)} placeholder="A concise player-facing summary" /></label>
          <label className="block space-y-1 text-xs text-muted">Full description<textarea maxLength={5000} className={`${field} min-h-24 resize-y`} value={draft.description} onChange={(event) => setDraft((current) => current ? { ...current, description: event.target.value } : current)} placeholder="What it is and what players can expect" /></label>
          <div className="grid gap-2 sm:grid-cols-2"><label className="block space-y-1 text-xs text-muted">Category<select className={field} value={draft.category} onChange={(event) => setDraft((current) => current ? { ...current, category: event.target.value } : current)}>{ROADMAP_CATEGORIES.map((value) => <option key={value}>{value}</option>)}</select></label><label className="block space-y-1 text-xs text-muted">Status<select className={field} value={draft.status} onChange={(event) => setDraft((current) => current ? { ...current, status: event.target.value as RoadmapStatus } : current)}>{ROADMAP_STATUSES.map((value) => <option key={value} value={value}>{ROADMAP_STATUS[value].label}</option>)}</select></label></div>
          <div className="grid gap-2 sm:grid-cols-2"><label className="block space-y-1 text-xs text-muted">Icon<select className={field} value={draft.icon} onChange={(event) => setDraft((current) => current ? { ...current, icon: event.target.value as FeatureDraft['icon'] } : current)}>{ROADMAP_ICONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label><label className="block space-y-1 text-xs text-muted">Display priority<input type="number" min={0} max={100000} className={field} value={draft.priority} onChange={(event) => setDraft((current) => current ? { ...current, priority: Number(event.target.value) } : current)} /></label></div>
          <div className="grid gap-2 sm:grid-cols-2"><label className="block space-y-1 text-xs text-muted">Release window<input maxLength={60} className={field} value={draft.release_window} onChange={(event) => setDraft((current) => current ? { ...current, release_window: event.target.value } : current)} placeholder="Upcoming or Planned · optional" /></label><label className="block space-y-1 text-xs text-muted">Linked published release<select className={field} value={draft.release_reference} onChange={(event) => setDraft((current) => current ? { ...current, release_reference: event.target.value } : current)}><option value="">No release linked</option>{releases.filter((release) => release.status === 'published').map((release) => <option key={release.id} value={release.id}>{release.version}</option>)}</select></label></div>
          <div className="grid gap-2 rounded-md border border-line bg-background/30 p-3 sm:grid-cols-2"><Toggle label="Feature on Home" checked={draft.is_featured} onChange={(value) => setDraft((current) => current ? { ...current, is_featured: value } : current)} /><Toggle label="Enable community voting" checked={draft.voting_enabled} onChange={(value) => setDraft((current) => current ? { ...current, voting_enabled: value } : current)} /></div>
          {draft.status === 'released' && !draft.release_reference ? <p className="text-xs text-amber-200">Choose a real published APX release before saving a Released status.</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">{draft.id && draft.is_published && !draft.archived ? <button type="button" disabled={busy} onClick={() => void archiveFeature()} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs text-muted transition hover:text-rose-300"><ArchiveIcon size={13} />Archive</button> : <span /> }<div className="flex flex-wrap justify-end gap-2"><button type="submit" disabled={busy || (draft.status === 'released' && !draft.release_reference)} className={secondaryButton}><Save size={13} />{busy ? 'Saving…' : draft.is_published ? 'Save changes' : 'Save draft'}</button>{draft.id && !draft.is_published ? <button type="button" disabled={busy} onClick={() => void publishFeature()} className={primaryButton}><Check size={14} />Publish</button> : null}</div></div>
        </form>

        {draft.id ? <>
          <section className="mt-5 border-t border-line pt-4"><div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-ink">Development checklist</h3><p className="mt-1 text-[10px] text-muted">Use the arrows to reorder items with keyboard or pointer.</p></div><button type="button" onClick={() => setTaskDraft(blankTask())} className={`${secondaryButton} min-h-8 px-3 py-1.5 text-xs`}><Plus size={13} />Add task</button></div>
            {selected?.tasks.length ? <ol className="mt-3 divide-y divide-line">{selected.tasks.map((task, index) => <li key={task.id} className="flex items-start gap-2 py-2.5"><div className="mt-0.5 flex flex-col"><button type="button" aria-label={`Move ${task.title} up`} disabled={busy || index === 0} onClick={() => void moveTask(index, -1)} className={`rounded p-1 text-muted hover:text-ink disabled:opacity-30 ${focusRing}`}><ArrowUp size={12} /></button><button type="button" aria-label={`Move ${task.title} down`} disabled={busy || index === (selected?.tasks.length ?? 0) - 1} onClick={() => void moveTask(index, 1)} className={`rounded p-1 text-muted hover:text-ink disabled:opacity-30 ${focusRing}`}><ArrowDown size={12} /></button></div><div className="min-w-0 flex-1"><p className="text-xs font-medium text-ink">{task.title}</p><p className="mt-1 text-[10px] text-muted">{ROADMAP_STATUS[task.status].label}{task.is_public ? ' · Public' : ' · Private'}{task.public_note ? ` · ${task.public_note}` : ''}</p></div><button type="button" onClick={() => setTaskDraft({ id: task.id, title: task.title, description: task.description, status: task.status, is_public: task.is_public, public_note: task.public_note ?? '' })} className="rounded p-2 text-muted hover:text-ink" aria-label={`Edit ${task.title}`}>Edit</button><button type="button" onClick={() => void removeTask(task)} disabled={busy} className="rounded p-2 text-muted hover:text-rose-300" aria-label={`Delete ${task.title}`}><Trash2 size={13} /></button></li>)}</ol> : <p className="mt-3 rounded-md border border-dashed border-line px-3 py-5 text-center text-xs text-muted">No checklist tasks yet. Add only verified work items.</p>}
            {taskDraft ? <form onSubmit={(event) => void saveTask(event)} className="mt-3 space-y-2 rounded-lg border border-line bg-background/35 p-3"><h4 className="text-xs font-semibold text-ink">{taskDraft.id ? 'Edit checklist item' : 'Add checklist item'}</h4><input required minLength={2} maxLength={140} className={field} value={taskDraft.title} onChange={(event) => setTaskDraft((current) => current ? { ...current, title: event.target.value } : current)} placeholder="Task title" /><textarea maxLength={1200} className={`${field} min-h-16`} value={taskDraft.description} onChange={(event) => setTaskDraft((current) => current ? { ...current, description: event.target.value } : current)} placeholder="Optional public description" /><select className={field} value={taskDraft.status} onChange={(event) => setTaskDraft((current) => current ? { ...current, status: event.target.value as RoadmapStatus } : current)}>{ROADMAP_STATUSES.map((value) => <option value={value} key={value}>{ROADMAP_STATUS[value].label}</option>)}</select><input maxLength={500} className={field} value={taskDraft.public_note} onChange={(event) => setTaskDraft((current) => current ? { ...current, public_note: event.target.value } : current)} placeholder="Public APX team note · optional" /><Toggle label="Visible on public roadmap" checked={taskDraft.is_public} onChange={(value) => setTaskDraft((current) => current ? { ...current, is_public: value } : current)} /><div className="flex justify-end gap-2"><button type="button" onClick={() => setTaskDraft(null)} className={secondaryButton}>Cancel</button><button type="submit" disabled={busy} className={primaryButton}><Save size={13} />Save item</button></div></form> : null}
          </section>

          {selected?.is_published ? <section className="mt-5 border-t border-line pt-4"><h3 className="text-sm font-semibold text-ink">Publish a developer update</h3><p className="mt-1 text-[10px] text-muted">This will appear publicly and notify followers who have updates enabled.</p><form onSubmit={(event) => void publishUpdate(event)} className="mt-3 space-y-2"><input required minLength={3} maxLength={140} className={field} value={updateTitle} onChange={(event) => setUpdateTitle(event.target.value)} placeholder="Update title" /><textarea required minLength={10} maxLength={5000} className={`${field} min-h-24 resize-y`} value={updateBody} onChange={(event) => setUpdateBody(event.target.value)} placeholder="Share a player-safe update" /><div className="flex justify-end"><button type="submit" disabled={busy || !updateTitle.trim() || !updateBody.trim()} className={primaryButton}><Send size={13} />Publish update</button></div></form><ol className="mt-3 space-y-2">{selected.updates.map((update) => <li key={update.id} className="rounded-md border border-line p-3"><p className="text-xs font-medium text-ink">{update.title}</p><p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[10px] leading-4 text-muted">{update.body}</p><time className="mt-1 block text-[10px] text-muted">{new Date(update.published_at ?? update.created_at).toLocaleString()}</time></li>)}</ol></section> : null}
        </> : null}
      </section> : <section className={`${card} grid min-h-64 place-items-center p-6 text-center`}><div><FilePlus2 size={21} className="mx-auto text-muted" /><h3 className="mt-3 text-sm font-medium text-ink">Choose a roadmap record</h3><p className="mt-1 max-w-sm text-xs leading-5 text-muted">Create a private draft, then review its public details, checklist, and latest update before publishing.</p><button type="button" onClick={createDraft} className={`${primaryButton} mt-4`}><Plus size={14} />Create feature draft</button></div></section>}
    </div>
  </div>
}

function Metric({ label, value, icon: Icon }: { label: string; value: number | string; icon: typeof Sparkles }) {
  return <div className={`${card} flex min-h-20 items-start gap-2.5 p-3`}><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-accent-muted text-accent-soft"><Icon size={14} /></span><div className="min-w-0"><p className="text-[10px] text-muted">{label}</p><p className="mt-1 truncate text-sm font-semibold text-ink">{value}</p></div></div>
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="inline-flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}</label>
}

