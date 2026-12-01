import { useState, type FormEvent } from 'react'
import { ImagePlus, LoaderCircle, UserCheck } from 'lucide-react'
import { card, field, primaryButton, secondaryButton } from '../styles/ui.ts'
import { deleteTeam, leaveTeam, reviewTeamApplication, saveTeamProfile, transferTeamOwnership, updateTeamAvatar, updateTeamBanner, type Team, type TeamApplication, type TeamMember } from '../services/teams.ts'

type TeamCard = Team & { membership: { role: string }; member_count: number }
type Props = { team: TeamCard; roster: TeamMember[]; rosterCount: number; applications: TeamApplication[]; refresh: () => Promise<void>; setError: (error: string | null) => void }
const GAMES = [['siege','Rainbow Six Siege'],['valorant','VALORANT'],['cs2','Counter-Strike 2'],['apex','Apex Legends'],['rocket_league','Rocket League'],['overwatch2','Overwatch 2']] as const
const COLORS = [['#e11d48','APX Crimson'],['#f97316','Ember'],['#f59e0b','Gold'],['#22c55e','Success'],['#06b6d4','Ice']] as const

export function TeamSettingsPanel({ team, roster, rosterCount, applications, refresh, setError }: Props) {
  const owner = team.membership.role === 'owner'
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [name, setName] = useState(team.name)
  const [tag, setTag] = useState(team.tag)
  const [organization, setOrganization] = useState(team.organization_name)
  const [description, setDescription] = useState(team.description)
  const [game, setGame] = useState(team.primary_game)
  const [region, setRegion] = useState(team.region)
  const [timeZone, setTimeZone] = useState(team.time_zone)
  const [visibility, setVisibility] = useState(team.visibility)
  const [rosterVisibility, setRosterVisibility] = useState(team.roster_visibility)
  const [recruitment, setRecruitment] = useState(team.recruitment_status)
  const [accent, setAccent] = useState(team.accent_color)
  const [secondaryAccent, setSecondaryAccent] = useState(team.secondary_accent_color || '#f5f5f5')
  const [positions, setPositions] = useState(team.recruitment_positions.join(', '))
  const [modes, setModes] = useState(team.recruitment_modes.join(', '))
  const [minimumRank, setMinimumRank] = useState(team.recruitment_min_rank)
  const [minimumExperience, setMinimumExperience] = useState(team.recruitment_min_experience)
  const [recruitmentDescription, setRecruitmentDescription] = useState(team.recruitment_description)
  const [questions, setQuestions] = useState(team.application_questions.join('\n'))
  const [transferTarget, setTransferTarget] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setNotice(''); setError(null)
    try {
      await saveTeamProfile(team.id, {
        name: name.trim(), tag: tag.trim().toUpperCase(), organization_name: organization.trim(), description: description.trim(),
        primary_game: game, region: region.trim(), time_zone: timeZone.trim(), visibility, roster_visibility: visibility === 'private' ? 'members' : rosterVisibility,
        recruitment_status: recruitment, accent_color: accent, secondary_accent_color: secondaryAccent,
        recruitment_positions: splitList(positions), recruitment_modes: splitList(modes), recruitment_min_rank: minimumRank.trim(),
        recruitment_min_experience: minimumExperience.trim(), recruitment_description: recruitmentDescription.trim(),
        application_questions: questions.split('\n').map((value) => value.trim()).filter(Boolean).slice(0, 8),
      })
      await refresh(); setNotice('Team profile and recruitment settings saved.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save team settings.') }
    finally { setBusy(false) }
  }

  async function upload(kind: 'logo' | 'banner', file?: File) {
    if (!file) return
    setBusy(true); setNotice(''); setError(null)
    try {
      if (kind === 'logo') await updateTeamAvatar(team.id, file)
      else await updateTeamBanner(team.id, file)
      await refresh(); setNotice(`Team ${kind} updated.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : `Could not update team ${kind}.`) }
    finally { setBusy(false) }
  }

  async function review(application: TeamApplication, status: 'review' | 'accepted' | 'rejected') {
    if (status !== 'review' && !window.confirm(status === 'accepted' ? `Accept ${application.applicant?.display_name ?? 'this application'}? Acceptance sends a team invitation; it does not add them to the roster.` : `Reject ${application.applicant?.display_name ?? 'this application'}?`)) return
    setBusy(true); setError(null)
    try { await reviewTeamApplication(application.id, status, application.reviewer_note); await refresh() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not review this application.') }
    finally { setBusy(false) }
  }

  async function accountAction(action: 'leave' | 'delete' | 'transfer') {
    const confirmText = action === 'leave' ? `Leave ${team.name}? You will lose access to its private resources.` : action === 'delete' ? `Permanently delete ${team.name} and its team data?` : 'Transfer team ownership? You will become a coach.'
    if (!window.confirm(confirmText)) return
    setBusy(true); setError(null)
    try {
      if (action === 'leave') await leaveTeam(team.id)
      else if (action === 'delete') await deleteTeam(team.id)
      else if (transferTarget) await transferTeamOwnership(team.id, transferTarget)
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update team membership.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <section className={`${card} p-4 sm:p-5`}><header className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Team identity</h2><p className="mt-1 text-xs text-muted">Brand your team across its workspace and public profile.</p></div><p className="text-right text-xs text-muted">Roster capacity <span className="ml-1 font-medium text-ink">{rosterCount} / 10</span></p></header>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">{(['logo','banner'] as const).map((kind) => <label key={kind} className="group relative flex min-h-24 cursor-pointer items-center gap-3 overflow-hidden rounded-lg border border-line bg-background/50 p-3 hover:border-accent/40"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-panel text-accent-soft"><ImagePlus size={17}/></span><span><span className="block text-xs font-medium text-ink">Upload team {kind}</span><span className="mt-1 block text-[10px] text-muted">PNG, JPG, or WebP · up to 5 MiB</span></span><input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" disabled={!owner || busy} onChange={(event) => { void upload(kind, event.currentTarget.files?.[0]); event.currentTarget.value = '' }}/>{!owner ? <span className="absolute inset-0 cursor-not-allowed" aria-hidden="true"/> : null}</label>)}</div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event)}>
        <label className="space-y-1 text-xs text-muted">Team name<input className={field} value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={48} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Team abbreviation<input className={field} value={tag} onChange={(event) => setTag(event.target.value.toUpperCase())} required pattern="[A-Z0-9]{2,6}" maxLength={6} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Organization<input className={field} value={organization} onChange={(event) => setOrganization(event.target.value)} maxLength={80} placeholder="Organization name" disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Game<select className={field} value={game} onChange={(event) => setGame(event.target.value)} disabled={!owner}>{GAMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="space-y-1 text-xs text-muted">Region<input className={field} value={region} onChange={(event) => setRegion(event.target.value)} maxLength={60} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Time zone<input className={field} value={timeZone} onChange={(event) => setTimeZone(event.target.value)} maxLength={64} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted sm:col-span-2">Description<textarea className={`${field} min-h-20 resize-y`} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Primary accent<select className={field} value={accent} onChange={(event) => setAccent(event.target.value)} disabled={!owner}>{COLORS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="space-y-1 text-xs text-muted">Secondary accent<div className="flex gap-2"><input className="h-10 w-14 rounded border border-line bg-background p-1" aria-label="Secondary accent color" type="color" value={secondaryAccent} onChange={(event) => setSecondaryAccent(event.target.value)} disabled={!owner}/><input className={field} value={secondaryAccent} onChange={(event) => setSecondaryAccent(event.target.value)} pattern="#[0-9A-Fa-f]{6}" disabled={!owner}/></div></label>
        <label className="space-y-1 text-xs text-muted">Team profile<select className={field} value={visibility} onChange={(event) => setVisibility(event.target.value as Team['visibility'])} disabled={!owner}><option value="private">Private</option><option value="public">Public</option></select></label>
        <label className="space-y-1 text-xs text-muted">Public roster<select className={field} value={rosterVisibility} onChange={(event) => setRosterVisibility(event.target.value as Team['roster_visibility'])} disabled={!owner || visibility === 'private'}><option value="members">Members only</option><option value="public">Visible on public profile</option></select></label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">{owner ? <button className={primaryButton} type="submit" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" size={14}/> : null}Save team identity</button> : <p className="text-xs text-muted">Only the team owner can change identity settings.</p>}{notice ? <p role="status" className="text-xs text-emerald-300">{notice}</p> : null}</div>
      </form>
    </section>

    <section className={`${card} p-4 sm:p-5`}><header className="mb-4"><h2 className="text-sm font-semibold">Recruitment</h2><p className="mt-1 text-xs text-muted">Applications from public profiles are reviewed by team owners and coaches.</p></header>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event)}>
        <label className="space-y-1 text-xs text-muted">Status<select className={field} value={recruitment} onChange={(event) => setRecruitment(event.target.value)} disabled={!owner}><option value="closed">Not recruiting</option><option value="open">Recruiting</option><option value="looking_for_players">Looking for players</option><option value="looking_for_staff">Looking for staff</option></select></label>
        <label className="space-y-1 text-xs text-muted">Open positions<input className={field} value={positions} onChange={(event) => setPositions(event.target.value)} maxLength={300} placeholder="Entry, support, analyst" disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Competitive modes<input className={field} value={modes} onChange={(event) => setModes(event.target.value)} maxLength={300} placeholder="Ranked, scrims, tournaments" disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Minimum rank<input className={field} value={minimumRank} onChange={(event) => setMinimumRank(event.target.value)} maxLength={80} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted">Minimum experience<input className={field} value={minimumExperience} onChange={(event) => setMinimumExperience(event.target.value)} maxLength={120} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted sm:col-span-2">Recruitment description<textarea className={`${field} min-h-20 resize-y`} value={recruitmentDescription} onChange={(event) => setRecruitmentDescription(event.target.value)} maxLength={2000} disabled={!owner}/></label>
        <label className="space-y-1 text-xs text-muted sm:col-span-2">Application questions <span className="font-normal">(one per line, up to 8)</span><textarea className={`${field} min-h-20 resize-y`} value={questions} onChange={(event) => setQuestions(event.target.value)} maxLength={1600} placeholder={'What role do you play?\nWhat is your availability?'} disabled={!owner}/></label>
        {owner ? <div className="flex items-center gap-3 sm:col-span-2"><button className={primaryButton} type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save recruitment settings'}</button>{notice ? <p role="status" className="text-xs text-emerald-300">{notice}</p> : null}</div> : null}
      </form>
    </section>
    {owner || team.membership.role === 'coach' ? <section className={`${card} overflow-hidden`}><header className="flex items-center gap-2 border-b border-line p-4"><UserCheck size={16} className="text-accent-soft"/><div><h2 className="text-sm font-semibold">Applications</h2><p className="mt-1 text-[11px] text-muted">Accepting an application sends an invitation. Players join after they accept it.</p></div><span className="ml-auto text-xs text-muted">{applications.filter((application) => ['pending', 'review'].includes(application.status)).length} active</span></header>{applications.length ? <div className="divide-y divide-line">{applications.map((application) => <article key={application.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-medium">{application.applicant?.display_name ?? 'APX player'} <span className="font-normal text-muted">@{application.applicant?.username}</span></p><p className="mt-1 text-xs capitalize text-muted">Applying as {application.desired_role} · {application.status}</p></div>{['pending', 'review'].includes(application.status) ? <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={secondaryButton} onClick={() => void review(application, 'review')}>Mark for review</button><button type="button" disabled={busy} className={primaryButton} onClick={() => void review(application, 'accepted')}>Accept & invite</button><button type="button" disabled={busy} className={secondaryButton} onClick={() => void review(application, 'rejected')}>Reject</button></div> : null}</div>{Object.entries(application.answers).map(([question, answer]) => <p key={question} className="mt-3 text-xs leading-5 text-muted"><span className="text-ink">{question}</span><br/>{answer}</p>)}{application.reviewer_note ? <p className="mt-2 text-xs text-muted">Review note: {application.reviewer_note}</p> : null}</article>)}</div> : <p className="p-5 text-center text-xs text-muted">No applications yet.</p>}</section> : null}
    <section className={`${card} p-4`}><h2 className="text-sm font-semibold">Membership and ownership</h2>{owner ? <div className="mt-3 flex flex-wrap items-center gap-2"><select className={`${field} max-w-xs`} aria-label="Transfer team ownership" value={transferTarget} onChange={(event) => setTransferTarget(event.target.value)}><option value="">Transfer ownership…</option>{roster.filter((member) => member.user_id !== team.created_by && member.role !== 'trialist').map((member) => <option key={member.user_id} value={member.user_id}>{member.profile.display_name} · @{member.profile.username}</option>)}</select><button type="button" className={secondaryButton} disabled={busy || !transferTarget} onClick={() => void accountAction('transfer')}>Transfer ownership</button><button type="button" className="rounded-full border border-rose-500/30 px-4 py-2 text-xs text-rose-200 hover:bg-rose-950/30" disabled={busy} onClick={() => void accountAction('delete')}>Delete team</button></div> : <button type="button" className={secondaryButton} disabled={busy} onClick={() => void accountAction('leave')}>Leave team</button>}</section>
    <p className="text-[11px] leading-5 text-muted">Team seat limits depend on plan configuration. Billing is not connected.</p>
  </div>
}

function splitList(value: string) { return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 20) }
