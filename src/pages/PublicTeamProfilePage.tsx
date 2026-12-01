import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, LoaderCircle, Users } from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { card, field, primaryButton } from '../styles/ui.ts'
import { loadPublicTeam, loadPublicTeamRoster, submitTeamApplication, type PublicTeamProfile, type PublicTeamMember } from '../services/teams.ts'

const games: Record<string, string> = { siege: 'Rainbow Six Siege', valorant: 'VALORANT', cs2: 'Counter-Strike 2', apex: 'Apex Legends', rocket_league: 'Rocket League', overwatch2: 'Overwatch 2' }

export function PublicTeamProfilePage() {
  const { teamId = '' } = useParams()
  const { user } = useAuth()
  const [team, setTeam] = useState<PublicTeamProfile | null>(null)
  const [roster, setRoster] = useState<PublicTeamMember[]>([])
  const [loading, setLoading] = useState(true)
  const [loadedTeamId, setLoadedTeamId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([loadPublicTeam(teamId), loadPublicTeamRoster(teamId)]).then(([profile, members]) => {
      if (!active) return
      setError('')
      setTeam(profile)
      setRoster(members)
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load this team profile.') }).finally(() => { if (active) { setLoading(false); setLoadedTeamId(teamId) } })
    return () => { active = false }
  }, [teamId])

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!team || !user) return
    setBusy(true); setError(''); setNotice('')
    const form = new FormData(event.currentTarget)
    const answers = Object.fromEntries(team.application_questions.map((question, index) => [question, String(form.get(`answer-${index}`) ?? '').trim()]))
    try {
      await submitTeamApplication({ team_id: team.id, applicant_id: user.id, desired_role: String(form.get('role')), answers })
      setNotice('Application submitted. The team will review it and send an invitation if accepted.')
      event.currentTarget.reset()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not submit application.') }
    finally { setBusy(false) }
  }

  if (loading || loadedTeamId !== teamId) return <div role="status" className="grid min-h-48 place-items-center text-sm text-muted"><span className="flex items-center gap-2"><LoaderCircle className="animate-spin" size={16}/> Loading team profile…</span></div>
  if (!team) return <div className="space-y-4"><PageHeader eyebrow="APX TEAMS" title="Team profile" description="Explore an APX organization."/><p role="alert" className={`${card} p-4 text-sm text-muted`}>{error || 'This team profile is unavailable or private.'}</p><Link className="text-sm text-accent-soft" to="/teams">Back to Teams</Link></div>

  return <div className="space-y-4">
    <Link to="/teams" className="inline-flex items-center gap-2 text-xs text-muted hover:text-ink"><ArrowLeft size={14}/> My Teams</Link>
    <section className={`${card} relative overflow-hidden`}>
      {team.banner_url ? <img src={team.banner_url} alt="" className="h-36 w-full object-cover sm:h-48"/> : <div className="h-24 bg-[radial-gradient(ellipse_at_top,rgba(225,29,72,0.18),transparent_70%)] sm:h-32"/>}
      <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-background text-lg font-bold" style={{ color: team.accent_color }}>{team.avatar_url ? <img src={team.avatar_url} alt={`${team.name} logo`} className="h-full w-full object-cover"/> : team.tag}</div>
        <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-soft">{team.organization_name || 'APX Team'} · {team.tag}</p><h1 className="mt-1 truncate text-2xl font-semibold">{team.name}</h1><p className="mt-1 text-xs text-muted">{games[team.primary_game] || team.primary_game} · {team.region}</p></div>
        <span className={`rounded-full border px-3 py-1.5 text-xs ${team.recruitment_status === 'closed' ? 'border-line text-muted' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}>{team.recruitment_status === 'closed' ? 'Not recruiting' : 'Recruiting'}</span>
      </div>
      {team.description ? <p className="border-t border-line px-4 py-4 text-sm leading-6 text-muted sm:px-5">{team.description}</p> : null}
    </section>

    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
      <section className={`${card} p-4 sm:p-5`}><div className="mb-4 flex items-center gap-2"><Users size={16} className="text-accent-soft"/><h2 className="text-sm font-semibold">Public roster</h2><span className="text-xs text-muted">{roster.length}</span></div>{roster.length ? <div className="divide-y divide-line">{roster.map((member) => <div key={member.user_id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><Avatar initials={member.profile.display_name.slice(0, 2).toUpperCase()} avatarUrl={member.profile.avatar_url} size="sm"/><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5"><Link className="block truncate text-sm hover:text-accent-soft" to={`/players/${member.profile.username}`}>{member.nickname || member.profile.display_name}</Link>{member.has_team_badge ? <Link to={`/teams/${team.id}`} title={`${team.name} badge`} aria-label={`${team.name} team badge`} className="grid h-5 w-6 shrink-0 place-items-center overflow-hidden rounded border border-line bg-background text-[8px] font-bold" style={{ color: team.accent_color }}>{team.avatar_url ? <img src={team.avatar_url} alt="" className="h-full w-full object-cover"/> : team.tag}</Link> : null}</span><span className="text-[11px] text-muted">@{member.profile.username}{member.game_role ? ` · ${member.game_role}` : ''}</span></span><span className="text-[10px] capitalize text-muted">{member.role}</span></div>)}</div> : <p className="text-sm text-muted">This team has not published its roster.</p>}</section>
      <section className={`${card} p-4 sm:p-5`}><h2 className="text-sm font-semibold">Recruitment</h2>{team.recruitment_status === 'closed' ? <p className="mt-3 text-sm text-muted">This team is not accepting applications right now.</p> : <>
        {team.recruitment_description ? <p className="mt-2 text-sm leading-6 text-muted">{team.recruitment_description}</p> : null}
        {team.recruitment_positions.length ? <p className="mt-3 text-xs text-muted">Open roles: <span className="text-ink">{team.recruitment_positions.join(', ')}</span></p> : null}
        {team.recruitment_modes.length ? <p className="mt-2 text-xs text-muted">Modes: <span className="text-ink">{team.recruitment_modes.join(', ')}</span></p> : null}
        {team.recruitment_min_rank ? <p className="mt-2 text-xs text-muted">Minimum rank: <span className="text-ink">{team.recruitment_min_rank}</span></p> : null}
        {team.recruitment_min_experience ? <p className="mt-2 text-xs text-muted">Experience: <span className="text-ink">{team.recruitment_min_experience}</span></p> : null}
        {user ? <form className="mt-4 space-y-3 border-t border-line pt-4" onSubmit={(event) => void apply(event)}><label className="block space-y-1 text-xs text-muted">I am applying as<select name="role" className={field}><option value="player">Player</option><option value="substitute">Substitute</option><option value="analyst">Analyst</option><option value="trialist">Trialist</option></select></label>{team.application_questions.map((question, index) => <label key={`${question}-${index}`} className="block space-y-1 text-xs text-muted">{question}<textarea name={`answer-${index}`} className={`${field} min-h-16 resize-y`} maxLength={1000} required/></label>)}{error ? <p role="alert" className="text-xs text-rose-300">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-300">{notice}</p> : null}<button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Submitting…' : 'Apply to this team'}</button></form> : <Link to="/login" className={`${primaryButton} mt-4`}>Sign in to apply</Link>}
      </>}</section>
    </div>
  </div>
}
