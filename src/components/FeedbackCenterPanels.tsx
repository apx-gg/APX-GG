import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, Search, Send, ShieldCheck } from 'lucide-react'
import {
  addFeedbackAdminComment,
  addFeedbackFollowUp,
  castFeedbackVote,
  isFeedbackAdmin,
  loadAdminFeedback,
  loadFeedbackAudit,
  loadFeedbackMetrics,
  loadFeedbackStaff,
  loadFeedbackThread,
  loadMyFeedback,
  loadPublicSuggestions,
  mergeFeedbackSuggestions,
  signedFeedbackAttachment,
  updateFeedbackAsAdmin,
  type AdminFeedback,
  type FeedbackAttachment,
  type FeedbackAudit,
  type FeedbackComment,
  type FeedbackMetrics,
  type FeedbackStaffMember,
  type FeedbackStatusHistory,
  type FeedbackSubmission,
  type FeedbackSuggestion,
  type FeedbackVote,
} from '../services/feedback.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

type PanelMode = 'suggestions' | 'submissions' | 'developer'

export function FeedbackCenterPanel({ mode, initialKind }: { mode: PanelMode; initialKind?: 'bug' | 'idea' }) {
  if (mode === 'suggestions') return <SuggestionsPanel />
  if (mode === 'submissions') return <MySubmissionsPanel />
  return <DeveloperPanel initialKind={initialKind} />
}

function SuggestionsPanel() {
  const [items, setItems] = useState<FeedbackSuggestion[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function refresh() {
    setLoading(true)
    try { setItems(await loadPublicSuggestions()); setError(null) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Suggestions could not be loaded.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])

  const filtered = useMemo(() => items.filter((item) => `${item.title} ${item.description} ${item.category}`.toLowerCase().includes(search.toLowerCase())), [items, search])

  async function vote(item: FeedbackSuggestion, value: FeedbackVote) {
    setBusyId(item.id)
    setError(null)
    try {
      await castFeedbackVote(item.id, item.my_vote === value ? null : value)
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Your vote could not be saved.') }
    finally { setBusyId(null) }
  }

  return <div className="space-y-4">
    <section className={`${card} p-4`}>
      <h2 className="text-base font-semibold text-ink">Feature suggestions</h2>
      <p className="mt-1 text-sm text-muted">Browse ideas from APX players and vote for the ones you’d like to see.</p>
      <label className="relative mt-4 block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className={`${field} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search suggestions" /></label>
    </section>
    {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    {loading ? <p role="status" className="py-8 text-center text-sm text-muted">Loading suggestions…</p> : filtered.length === 0 ? <section className={`${card} px-4 py-10 text-center text-sm text-muted`}>{items.length ? 'No suggestions match that search.' : 'No player suggestions yet. Share an idea from the Feedback Center.'}</section> : <div className="space-y-3">
      {filtered.map((item) => <article key={item.id} className={`${card} flex gap-4 p-4`}>
        <div className="flex shrink-0 flex-col items-center gap-1 rounded-md bg-background p-1.5">
          <button type="button" aria-label={`Upvote ${item.title}`} aria-pressed={item.my_vote === 1} disabled={busyId === item.id} onClick={() => void vote(item, 1)} className={`rounded p-1.5 transition hover:text-accent-soft ${item.my_vote === 1 ? 'text-accent-soft' : 'text-muted'} ${focusRing}`}><ArrowUp size={15} /></button>
          <span className="text-xs tabular-nums text-ink">{item.upvotes - item.downvotes}</span>
          <button type="button" aria-label={`Downvote ${item.title}`} aria-pressed={item.my_vote === -1} disabled={busyId === item.id} onClick={() => void vote(item, -1)} className={`rounded p-1.5 transition hover:text-accent-soft ${item.my_vote === -1 ? 'text-accent-soft' : 'text-muted'} ${focusRing}`}><ArrowDown size={15} /></button>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-ink">{item.title}</h3><StatusPill status={item.status} /></div>
          <p className="mt-1 text-xs text-muted">{item.ticket_id} · {item.category}</p>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted">{item.description}</p>
          {item.resolution_explanation ? <p className="mt-3 border-l-2 border-accent pl-3 text-xs leading-5 text-muted">APX update: {item.resolution_explanation}{item.release_version ? ` · ${item.release_version}` : ''}</p> : null}
        </div>
      </article>)}
    </div>}
  </div>
}

function MySubmissionsPanel() {
  const [items, setItems] = useState<FeedbackSubmission[]>([])
  const [selected, setSelected] = useState<FeedbackSubmission | null>(null)
  const [thread, setThread] = useState<{ comments: FeedbackComment[]; history: FeedbackStatusHistory[]; attachments: FeedbackAttachment[] } | null>(null)
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({})
  const [followUp, setFollowUp] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    try { setItems(await loadMyFeedback()); setError(null) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your submissions could not be loaded.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])

  async function open(item: FeedbackSubmission) {
    setSelected(item)
    setThread(null)
    setAttachmentUrls({})
    setError(null)
    try {
      const next = await loadFeedbackThread(item.id)
      setThread(next)
      const urls = await Promise.all(next.attachments.map(async (file) => [file.id, await signedFeedbackAttachment(file.object_path)] as const))
      setAttachmentUrls(Object.fromEntries(urls))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Submission details could not be loaded.') }
  }

  async function sendFollowUp(event: FormEvent) {
    event.preventDefault()
    if (!selected || !followUp.trim()) return
    setBusy(true)
    try {
      await addFeedbackFollowUp(selected.id, followUp)
      setFollowUp('')
      await open(selected)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Your follow-up could not be sent.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <section className={`${card} p-4`}><h2 className="text-base font-semibold text-ink">My Submissions</h2><p className="mt-1 text-sm text-muted">Track your bug reports and feature ideas, and reply if the APX team needs more information.</p></section>
    {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    {selected ? <section className={`${card} space-y-4 p-4`}>
      <button type="button" onClick={() => { setSelected(null); setThread(null); setError(null) }} className="text-xs text-muted hover:text-ink">← All submissions</button>
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-accent-soft">{selected.ticket_id}</span><StatusPill status={selected.status} /></div>
      <h3 className="text-lg font-semibold text-ink">{selected.title}</h3>
      <p className="text-xs text-muted">{selected.category} · {new Date(selected.created_at).toLocaleString()}</p>
      <p className="whitespace-pre-wrap text-sm leading-6 text-muted">{selected.description}</p>
      {selected.expected_behavior ? <p className="text-xs leading-5 text-muted"><strong className="text-ink">Expected:</strong> {selected.expected_behavior}</p> : null}
      {selected.actual_behavior ? <p className="text-xs leading-5 text-muted"><strong className="text-ink">Actual:</strong> {selected.actual_behavior}</p> : null}
      {selected.reproduction_steps ? <p className="whitespace-pre-wrap text-xs leading-5 text-muted"><strong className="text-ink">Steps:</strong> {selected.reproduction_steps}</p> : null}
      {selected.resolution_explanation ? <p className="rounded-md border border-accent/20 bg-accent-muted p-3 text-sm leading-5 text-muted">{selected.resolution_explanation}{selected.release_version ? ` · Included in ${selected.release_version}` : ''}</p> : null}
      {thread ? <>
        {thread.attachments.length ? <section><h4 className="text-xs font-semibold text-ink">Attachments</h4><ul className="mt-2 flex flex-wrap gap-2">{thread.attachments.map((file) => <li key={file.id}><a className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs text-muted hover:text-ink" href={attachmentUrls[file.id]} target="_blank" rel="noreferrer"><ExternalLink size={12} />{file.original_name}</a></li>)}</ul></section> : null}
        <section className="border-t border-line pt-4"><h4 className="text-xs font-semibold text-ink">Updates</h4><div className="mt-3 space-y-3">{thread.history.map((event) => <p key={event.id} className="text-xs leading-5 text-muted"><StatusPill status={event.new_status} /> <span className="ml-2">{event.public_explanation || statusText(event.new_status)}</span><span className="ml-2 text-subtle">{new Date(event.created_at).toLocaleString()}</span></p>)}{thread.comments.map((comment) => <article key={comment.id} className="rounded-md border border-line bg-background p-3"><p className="text-[10px] text-muted">{comment.visibility === 'user' ? 'You' : 'APX team'} · {new Date(comment.created_at).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-ink">{comment.body}</p></article>)}</div></section>
      </> : <p role="status" className="text-xs text-muted">Loading submission updates…</p>}
      <form onSubmit={(event) => void sendFollowUp(event)} className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row"><textarea className={`${field} min-h-16 flex-1`} maxLength={4000} value={followUp} onChange={(event) => setFollowUp(event.target.value)} placeholder="Add information requested by APX" /><button className={`${primaryButton} shrink-0`} disabled={busy || !followUp.trim()}><Send size={14} />Send update</button></form>
    </section> : loading ? <p role="status" className="py-8 text-center text-sm text-muted">Loading your submissions…</p> : items.length === 0 ? <section className={`${card} px-4 py-10 text-center text-sm text-muted`}>You haven’t sent APX any reports or suggestions yet.</section> : <div className="space-y-2">{items.map((item) => <button key={item.id} type="button" onClick={() => void open(item)} className={`${card} flex w-full items-center justify-between gap-3 p-3 text-left transition hover:border-accent/35`}><span className="min-w-0"><span className="block truncate text-sm font-medium text-ink">{item.title}</span><span className="mt-1 block text-xs text-muted">{item.ticket_id} · {item.kind === 'bug' ? 'Bug report' : 'Suggestion'} · {new Date(item.created_at).toLocaleDateString()}</span></span><StatusPill status={item.status} /></button>)}</div>}
  </div>
}

function DeveloperPanel({ initialKind }: { initialKind?: 'bug' | 'idea' }) {
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [items, setItems] = useState<AdminFeedback[]>([])
  const [staff, setStaff] = useState<FeedbackStaffMember[]>([])
  const [metrics, setMetrics] = useState<FeedbackMetrics | null>(null)
  const [selected, setSelected] = useState<AdminFeedback | null>(null)
  const [thread, setThread] = useState<{ comments: FeedbackComment[]; history: FeedbackStatusHistory[]; attachments: FeedbackAttachment[] } | null>(null)
  const [audit, setAudit] = useState<FeedbackAudit[]>([])
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({})
  const [kindFilter, setKindFilter] = useState(initialKind ?? '')
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [severityFilter, setSeverityFilter] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
  const [reply, setReply] = useState('')
  const [internal, setInternal] = useState(false)
  const [mergeTarget, setMergeTarget] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    try {
      const [nextItems, nextMetrics, nextStaff] = await Promise.all([
        loadAdminFeedback({ kind: kindFilter, status: statusFilter, category: categoryFilter, severity: severityFilter, search, sort }),
        loadFeedbackMetrics(),
        loadFeedbackStaff(),
      ])
      setItems(nextItems); setMetrics(nextMetrics); setStaff(nextStaff); setError(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Developer Center could not load.') }
    finally { setLoading(false) }
  }
  useEffect(() => {
    let live = true
    void isFeedbackAdmin().then((allowed) => { if (live) { setAuthorized(allowed); if (!allowed) setLoading(false) } }).catch((cause) => { if (live) { setAuthorized(false); setError(cause instanceof Error ? cause.message : 'Administrator access could not be verified.'); setLoading(false) } })
    return () => { live = false }
  }, [])
  useEffect(() => { if (authorized) void refresh() }, [authorized, kindFilter, statusFilter, categoryFilter, severityFilter, search, sort])

  async function open(item: AdminFeedback) {
    setSelected(item); setThread(null); setAudit([]); setAttachmentUrls({}); setError(null)
    try {
      const [nextThread, nextAudit] = await Promise.all([loadFeedbackThread(item.id), loadFeedbackAudit(item.id)])
      setThread(nextThread); setAudit(nextAudit)
      const urls = await Promise.all(nextThread.attachments.map(async (file) => [file.id, await signedFeedbackAttachment(file.object_path)] as const))
      setAttachmentUrls(Object.fromEntries(urls))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Report details could not be loaded.') }
  }

  async function save(changes: Parameters<typeof updateFeedbackAsAdmin>[1]) {
    if (!selected) return
    setBusy(true); setError(null)
    try { await updateFeedbackAsAdmin(selected.id, changes); await refresh(); const updated = items.find((item) => item.id === selected.id); if (updated) await open({ ...updated, ...changes }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Report update could not be saved.') }
    finally { setBusy(false) }
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault()
    if (!selected || !reply.trim()) return
    setBusy(true); setError(null)
    try { await addFeedbackAdminComment(selected.id, reply, internal); setReply(''); await open(selected) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your response could not be saved.') }
    finally { setBusy(false) }
  }

  async function merge() {
    if (!selected || !mergeTarget) return
    setBusy(true)
    try { await mergeFeedbackSuggestions(selected.id, mergeTarget); setSelected(null); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Suggestions could not be merged.') }
    finally { setBusy(false) }
  }

  if (authorized === null) return <p role="status" className="py-8 text-center text-sm text-muted">Verifying APX administrator access…</p>
  if (!authorized) return <section className={`${card} p-5`}><div className="flex items-center gap-2 text-ink"><ShieldCheck size={17} className="text-accent-soft" /><h2 className="font-semibold">Developer Center</h2></div><p className="mt-2 text-sm leading-6 text-muted">This workspace is restricted to accounts with a trusted APX administrator or developer role.</p>{error ? <ErrorMessage>{error}</ErrorMessage> : null}</section>

  const activeStatuses = selected?.kind === 'idea'
    ? ['submitted', 'under_review', 'considering', 'planned', 'in_development', 'shipped', 'declined']
    : ['submitted', 'under_review', 'investigating', 'in_progress', 'need_more_information', 'resolved', 'duplicate', 'wont_fix']

  return <div className="space-y-4">
    <section><h2 className="text-base font-semibold text-ink">APX Developer Center</h2><p className="mt-1 text-sm text-muted">Private report queue. Admin access is verified by Supabase on every data request.</p></section>
    {metrics ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">{[
      ['Bugs', metrics.total_bugs], ['Open', metrics.open_reports], ['Critical', metrics.critical_reports], ['Investigating', metrics.investigating_reports], ['In progress', metrics.in_progress_reports], ['Resolved', metrics.resolved_reports], ['Ideas', metrics.total_suggestions],
    ].map(([label, value]) => <div key={label} className={`${card} p-3`}><p className="text-[10px] text-muted">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</p></div>)}</div> : null}
    {error ? <ErrorMessage>{error}</ErrorMessage> : null}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(250px,0.75fr)_minmax(0,1.25fr)]">
      <section className={`${card} min-w-0 p-3`}>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={field} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title or ticket" aria-label="Search reports" />
          <select className={field} value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}><option value="">All types</option><option value="bug">Bugs</option><option value="idea">Ideas</option></select>
          <select className={field} value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All categories</option>{['Authentication', 'Profiles', 'Friends', 'Direct Messages', 'Group Chats', 'Voice', 'Communities', 'Teams', 'Notifications', 'APX Desktop', 'Game Integrations', 'Other'].map((value) => <option key={value}>{value}</option>)}</select>
          <select className={field} value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)}><option value="">Any severity</option>{['Low', 'Normal', 'High', 'Critical'].map((value) => <option key={value}>{value}</option>)}</select>
          <input className={field} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} placeholder="Exact status filter" aria-label="Filter by status" />
          <select className={field} value={sort} onChange={(event) => setSort(event.target.value as 'newest' | 'oldest')}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
        </div>
        {loading ? <p role="status" className="py-6 text-center text-xs text-muted">Loading queue…</p> : <ul className="mt-3 max-h-[55dvh] space-y-1 overflow-y-auto">{items.map((item) => <li key={item.id}><button type="button" onClick={() => void open(item)} className={`w-full rounded-md p-2.5 text-left transition hover:bg-white/5 ${selected?.id === item.id ? 'bg-accent-muted' : ''}`}><span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-medium text-ink">{item.title}</span>{item.severity === 'Critical' ? <span className="text-[9px] text-rose-300">CRITICAL</span> : null}</span><span className="mt-1 block text-[10px] text-muted">{item.ticket_id} · {item.reporter_username ? `@${item.reporter_username}` : 'Player'} · {item.category}</span><span className="mt-1 block"><StatusPill status={item.status} /></span></button></li>)}{items.length === 0 ? <li className="px-2 py-5 text-center text-xs text-muted">No reports match these filters.</li> : null}</ul>}
      </section>

      {selected ? <section className={`${card} min-w-0 space-y-4 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs text-accent-soft">{selected.ticket_id} · {selected.reporter_display_name || 'APX player'} {selected.reporter_username ? `(@${selected.reporter_username})` : ''}</p><h3 className="mt-1 text-lg font-semibold text-ink">{selected.title}</h3></div><StatusPill status={selected.status} /></div>
        <p className="text-xs text-muted">{selected.category} · {selected.severity || 'No severity'} · {new Date(selected.created_at).toLocaleString()}</p>
        <p className="whitespace-pre-wrap text-sm leading-6 text-muted">{selected.description}</p>
        {selected.reproduction_steps ? <p className="whitespace-pre-wrap text-xs leading-5 text-muted"><b className="text-ink">Reproduction:</b> {selected.reproduction_steps}</p> : null}
        {selected.expected_behavior ? <p className="text-xs leading-5 text-muted"><b className="text-ink">Expected:</b> {selected.expected_behavior}</p> : null}
        {selected.actual_behavior ? <p className="text-xs leading-5 text-muted"><b className="text-ink">Actual:</b> {selected.actual_behavior}</p> : null}
        <div className="rounded-md border border-line bg-background p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Safe diagnostics</p><pre className="mt-2 whitespace-pre-wrap break-all text-[10px] leading-4 text-muted">{JSON.stringify(selected.diagnostics, null, 2)}</pre><p className="mt-2 text-[10px] text-muted">{selected.app_version} · {selected.page_path}</p></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-muted">Status<select className={`${field} mt-1`} value={selected.status} disabled={busy} onChange={(event) => void save({ status: event.target.value })}>{activeStatuses.map((value) => <option key={value} value={value}>{statusText(value)}</option>)}</select></label>
          <label className="text-xs text-muted">Assigned staff<select className={`${field} mt-1`} value={selected.assigned_to || ''} disabled={busy} onChange={(event) => void save({ assigned_to: event.target.value || null })}><option value="">Unassigned</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.display_name} · {person.role}</option>)}</select></label>
        </div>
        {selected.kind === 'bug' && selected.status === 'resolved' ? <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs text-muted">Release version<input className={`${field} mt-1`} value={selected.release_version || ''} onChange={(event) => setSelected({ ...selected, release_version: event.target.value })} onBlur={() => void save({ release_version: selected.release_version || null })} /></label><label className="text-xs text-muted">Resolution explanation<input className={`${field} mt-1`} value={selected.resolution_explanation || ''} onChange={(event) => setSelected({ ...selected, resolution_explanation: event.target.value })} onBlur={() => void save({ resolution_explanation: selected.resolution_explanation || null })} /></label></div> : null}
        {thread?.attachments.length ? <section><p className="text-xs font-semibold text-ink">Private attachments</p><ul className="mt-2 flex flex-wrap gap-2">{thread.attachments.map((file) => <li key={file.id}><a href={attachmentUrls[file.id]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-xs text-muted hover:text-ink"><ExternalLink size={12} />{file.original_name}</a></li>)}</ul></section> : null}
        <section className="border-t border-line pt-3"><p className="text-xs font-semibold text-ink">Conversation</p><div className="mt-2 max-h-48 space-y-2 overflow-y-auto">{thread?.comments.map((comment) => <article key={comment.id} className="rounded border border-line bg-background p-2.5"><p className="text-[10px] text-muted">{comment.visibility === 'internal' ? 'Internal note' : comment.visibility === 'user' ? 'Player follow-up' : 'Public reply'} · {new Date(comment.created_at).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-ink">{comment.body}</p></article>)}</div>
          <form onSubmit={(event) => void sendReply(event)} className="mt-3 space-y-2"><textarea className={`${field} min-h-16`} maxLength={4000} value={reply} onChange={(event) => setReply(event.target.value)} placeholder={internal ? 'Private note visible only to staff' : 'Public response to the player'} /><label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} />Internal note (not visible to the player)</label><button className={`${secondaryButton} h-8 px-3 text-xs`} disabled={busy || !reply.trim()}><Send size={13} />{internal ? 'Save internal note' : 'Reply to player'}</button></form>
        </section>
        {selected.kind === 'idea' ? <section className="border-t border-line pt-3"><p className="text-xs font-semibold text-ink">Merge duplicate suggestion</p><div className="mt-2 flex gap-2"><select className={field} value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}><option value="">Choose a destination</option>{items.filter((item) => item.kind === 'idea' && item.id !== selected.id && !item.merged_into).map((item) => <option key={item.id} value={item.id}>{item.ticket_id} · {item.title}</option>)}</select><button type="button" className={secondaryButton} disabled={busy || !mergeTarget} onClick={() => void merge()}>Merge</button></div></section> : null}
        <section className="border-t border-line pt-3"><details><summary className="cursor-pointer text-xs font-medium text-muted">Administrator audit history</summary><ul className="mt-2 space-y-1">{audit.map((entry) => <li key={entry.id} className="text-[10px] leading-4 text-muted">{entry.action} · {new Date(entry.created_at).toLocaleString()} · {JSON.stringify(entry.changes)}</li>)}</ul></details></section>
        {thread?.history.length ? <section><p className="text-xs font-semibold text-ink">Status history</p><ul className="mt-2 space-y-1">{thread.history.map((event) => <li key={event.id} className="text-[10px] text-muted">{event.old_status ? `${statusText(event.old_status)} → ` : ''}{statusText(event.new_status)} · {new Date(event.created_at).toLocaleString()}</li>)}</ul></section> : null}
      </section> : <section className={`${card} grid min-h-48 place-items-center p-5 text-center text-sm text-muted`}>Select a report to review its details and manage its status.</section>}
    </div>
  </div>
}

function StatusPill({ status }: { status: string }) {
  return <span className="inline-flex rounded-full border border-line px-2 py-0.5 text-[9px] leading-4 text-muted">{statusText(status)}</span>
}

function statusText(status: string): string {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()).replace("Won't Fix", "Won't Fix")
}

function ErrorMessage({ children }: { children: string }) {
  return <p role="alert" className="rounded-md border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2 text-xs leading-5 text-rose-200">{children}</p>
}
