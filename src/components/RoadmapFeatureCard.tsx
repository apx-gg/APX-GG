import { useState } from 'react'
import {
  Activity, Check, CheckCircle2, ChevronDown, ChevronUp, Circle, Clock3,
  FlaskConical, Gamepad2, Lightbulb, LoaderCircle, MessageSquare, Monitor,
  PauseCircle, Rocket, Shield, Sparkles, Trophy, Users, Wrench, Zap,
  Bell, BellOff, ThumbsUp,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { calculateRoadmapProgress, ROADMAP_STATUS, type RoadmapFeature, type RoadmapFollowPreferences, type RoadmapRecord } from '../lib/roadmap.ts'
import { setRoadmapFollowPreferences, toggleRoadmapFollow, toggleRoadmapVote } from '../services/roadmap.ts'
import type { DeveloperRelease } from '../services/developer.ts'
import { card, focusRing, secondaryButton } from '../styles/ui.ts'

const featureIcons = {
  sparkles: Sparkles, users: Users, 'message-square': MessageSquare, shield: Shield,
  'gamepad-2': Gamepad2, 'chart-no-axes-combined': Activity, monitor: Monitor,
  lightbulb: Lightbulb, rocket: Rocket, wrench: Wrench, zap: Zap, trophy: Trophy,
} as const

const statusIcons = {
  not_started: Circle, in_progress: LoaderCircle, testing: FlaskConical,
  community_beta: Users, released: CheckCircle2, on_hold: PauseCircle,
} as const

export function RoadmapStatusIndicator({ status, task = false }: { status: RoadmapFeature['status']; task?: boolean }) {
  const definition = ROADMAP_STATUS[status]
  const Icon = statusIcons[status]
  return <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-background/50 px-2.5 py-1 text-[10px] font-medium" style={{ color: definition.color }}>
    <Icon size={12} aria-hidden="true" />{task && status === 'released' ? 'Complete' : definition.label}
  </span>
}

export function RoadmapFeatureCard({ feature, releases = [], compact = false, onChanged }: {
  feature: RoadmapRecord
  releases?: DeveloperRelease[]
  compact?: boolean
  onChanged?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const Icon = featureIcons[feature.icon] ?? Sparkles
  const progress = calculateRoadmapProgress(feature.tasks.filter((task) => task.is_public))
  const latestUpdate = feature.updates[0]
  const release = releases.find((item) => item.id === feature.release_reference)
  const completeWithoutRelease = progress.total > 0 && progress.completed === progress.total && feature.status !== 'released'

  async function update(action: () => Promise<unknown>) {
    setBusy(true); setError(null)
    try { await action(); onChanged?.() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'That roadmap action could not be saved.') }
    finally { setBusy(false) }
  }

  async function savePreference(key: keyof RoadmapFollowPreferences, value: boolean) {
    const next = { ...feature.notification_preferences, [key]: value }
    await update(() => setRoadmapFollowPreferences(feature.id, next))
  }

  return <article id={`roadmap-feature-${feature.slug}`} className={`${card} apx-roadmap-feature-card min-w-0 overflow-hidden transition-[border-color,transform,box-shadow] duration-300 motion-safe:hover:-translate-y-0.5 motion-safe:hover:border-accent/35`}>
    <div className="p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="apx-roadmap-feature-icon grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-background/70 text-accent-soft"><Icon size={19} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-ink">{feature.title}</h2>
            <RoadmapStatusIndicator status={feature.status} />
          </div>
          <p className="mt-1 text-[11px] text-muted">{feature.category}{feature.release_window ? ` · ${feature.release_window}` : ''}</p>
        </div>
        {feature.is_featured ? <span className="shrink-0 rounded-full border border-accent/25 bg-accent-muted px-2 py-1 text-[9px] font-semibold tracking-wide text-accent-soft">FEATURED</span> : null}
      </div>

      <p className={`mt-3 text-sm leading-6 text-muted ${compact ? 'line-clamp-2' : ''}`}>{feature.short_description || feature.description || 'More details will be shared as development moves forward.'}</p>
      {!compact && feature.description && feature.short_description ? <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">{feature.description}</p> : null}

      {progress.total > 0 ? <div className="mt-4">
        <div className="flex items-center justify-between gap-3 text-[11px] text-muted"><span>{progress.completed} of {progress.total} checklist items complete</span><span className="tabular-nums">{progress.percentage}%</span></div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-background" role="progressbar" aria-label={`${feature.title} development checklist`} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.completed}>
          <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${progress.percentage}%` }} />
        </div>
        {completeWithoutRelease ? <p className="mt-2 text-[11px] text-muted">Development complete — awaiting release.</p> : null}
      </div> : null}

      {latestUpdate ? <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted"><Clock3 size={12} />Latest: {latestUpdate.title} · {new Date(latestUpdate.published_at ?? latestUpdate.created_at).toLocaleDateString()}</p> : null}
      {feature.status === 'released' && release ? <p className="mt-2 text-[11px] text-emerald-300">Available in {release.version}{release.released_at ? ` · ${new Date(release.released_at).toLocaleDateString()}` : ''}</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {progress.total > 0 ? <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className={`${secondaryButton} min-h-8 px-3 py-1.5 text-xs`}>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{expanded ? 'Hide checklist' : 'View checklist'}
        </button> : null}
        <button type="button" disabled={busy} aria-pressed={feature.is_following} onClick={() => void update(() => toggleRoadmapFollow(feature.id))} className={`${secondaryButton} min-h-8 px-3 py-1.5 text-xs`}>
          {feature.is_following ? <Check size={13} /> : <Bell size={13} />}{feature.is_following ? 'Following' : 'Follow'}
        </button>
        {feature.is_following ? <button type="button" aria-expanded={preferencesOpen} aria-label="Feature notification settings" onClick={() => setPreferencesOpen((value) => !value)} className={`rounded-md p-2 text-muted transition hover:bg-white/5 hover:text-ink ${focusRing}`}>
          {feature.notification_preferences.status || feature.notification_preferences.updates || feature.notification_preferences.release ? <Bell size={14} /> : <BellOff size={14} />}
        </button> : null}
        {feature.voting_enabled && feature.status !== 'released' ? <button type="button" disabled={busy} aria-pressed={feature.has_voted} onClick={() => void update(() => toggleRoadmapVote(feature.id))} className={`${secondaryButton} min-h-8 px-3 py-1.5 text-xs ${feature.has_voted ? 'border-accent/40 bg-accent-muted text-accent-soft' : ''}`}>
          <ThumbsUp size={13} />{feature.has_voted ? 'Voted' : 'Vote'} · {feature.vote_count}
        </button> : null}
        <Link to={`/roadmap#roadmap-feature-${feature.slug}`} className="ml-auto inline-flex min-h-8 items-center rounded-md px-2 text-[11px] text-muted transition hover:text-accent-soft focus-visible:outline-2 focus-visible:outline-accent">Open details</Link>
      </div>

      {preferencesOpen && feature.is_following ? <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 rounded-md border border-line bg-background/40 px-3 py-2 text-[11px] text-muted">
        {(['status', 'updates', 'release'] as const).map((key) => <label key={key} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={feature.notification_preferences[key]} disabled={busy} onChange={(event) => void savePreference(key, event.target.checked)} />{key === 'status' ? 'Status changes' : key === 'updates' ? 'Developer updates' : 'Release notices'}</label>)}
      </div> : null}

      {error ? <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p> : null}
    </div>

    {expanded ? <div className="apx-roadmap-checklist border-t border-line bg-black/10 px-4 py-3 sm:px-5">
      <h3 className="text-[10px] font-semibold tracking-[0.14em] text-muted">PUBLIC DEVELOPMENT CHECKLIST</h3>
      <ol className="mt-2 divide-y divide-line/70">
        {feature.tasks.filter((task) => task.is_public).map((task) => <li key={task.id} className="flex items-start gap-2.5 py-2.5">
          <span className="mt-0.5" style={{ color: ROADMAP_STATUS[task.status].color }} aria-hidden="true">{task.status === 'released' ? <CheckCircle2 size={14} /> : task.status === 'in_progress' ? <LoaderCircle size={14} /> : <Circle size={14} />}</span>
          <span className="min-w-0 flex-1"><span className="block text-xs font-medium text-ink">{task.title}</span>{task.description ? <span className="mt-1 block text-[11px] leading-5 text-muted">{task.description}</span> : null}{task.public_note ? <span className="mt-1 block text-[11px] leading-5 text-muted">APX team: {task.public_note}</span> : null}</span>
          <RoadmapStatusIndicator status={task.status} task />
        </li>)}
      </ol>
      {feature.updates.length ? <section className="mt-4 border-t border-line pt-3"><h3 className="text-[10px] font-semibold tracking-[0.14em] text-muted">DEVELOPER UPDATES</h3><ol className="mt-2 space-y-3">{feature.updates.map((update) => <li key={update.id} className="rounded-md border border-line bg-card/70 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-semibold text-ink">{update.title}</h4><time className="text-[10px] text-muted" dateTime={update.published_at ?? update.created_at}>{new Date(update.published_at ?? update.created_at).toLocaleString()}</time></div><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">{update.body}</p><p className="mt-2 text-[10px] text-muted">{update.author_name || (update.author_username ? `@${update.author_username}` : 'APX team')}</p></li>)}</ol></section> : null}
      {feature.status !== 'released' && progress.total === 0 ? <p className="mt-3 text-[11px] text-muted">The public development checklist has not been published yet.</p> : null}
    </div> : null}
  </article>
}
