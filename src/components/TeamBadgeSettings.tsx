import { useEffect, useState } from 'react'
import { LoaderCircle, Shield } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { card, field, primaryButton, secondaryButton } from '../styles/ui.ts'
import { loadTeams, setProfileTeamBadge, type Team } from '../services/teams.ts'

type TeamOption = Team & { membership: { role: string }; member_count: number }

export function TeamBadgeSettings() {
  const { user, profile, refreshProfile } = useAuth()
  const userId = user?.id
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [selected, setSelected] = useState(profile?.team_badge_team_id ?? '')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!userId) return
    let active = true
    loadTeams(userId).then((items) => { if (active) setTeams(items.filter((team) => team.visibility === 'public' && team.roster_visibility === 'public')) })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load your team badges.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId])

  const active = teams.find((team) => team.id === selected)
  async function save(teamId = selected) {
    if (!user) return
    setBusy(true); setError(''); setNotice('')
    try { await setProfileTeamBadge(teamId || null); setSelected(teamId); await refreshProfile(); setNotice(teamId ? 'Team badge equipped.' : 'Team badge removed.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your team badge.') }
    finally { setBusy(false) }
  }

  return <section className={`${card} p-3 sm:p-4`}><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-accent/20 bg-accent-muted text-accent-soft"><Shield size={16}/></span><div className="min-w-0 flex-1"><p className="text-[10px] font-medium tracking-[0.14em] text-accent-soft">PLAYER PROFILE</p><h2 className="mt-1 text-base font-semibold text-ink">Team badge</h2><p className="mt-1 text-xs leading-5 text-muted">Equip a small version of a public team logo you belong to. Private teams never appear on public profiles.</p>
    {user && loading ? <p role="status" className="mt-3 inline-flex items-center gap-2 text-xs text-muted"><LoaderCircle size={13} className="animate-spin"/> Loading teams…</p> : teams.length ? <div className="mt-3 flex flex-wrap items-center gap-2"><select className={`${field} min-w-48 flex-1`} value={selected} onChange={(event) => setSelected(event.target.value)} aria-label="Choose profile team badge"><option value="">No team badge</option>{teams.map((team) => <option value={team.id} key={team.id}>{team.name} · [{team.tag}]</option>)}</select>{active ? <Link to={`/teams/${active.id}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line px-3 text-xs text-muted hover:text-ink" aria-label={`Preview ${active.name} public profile`}>{active.avatar_url ? <img src={active.avatar_url} alt="" className="h-5 w-5 rounded object-cover"/> : <span className="font-bold" style={{ color: active.accent_color }}>{active.tag}</span>} Preview</Link> : null}<button type="button" className={primaryButton} disabled={busy || selected === (profile?.team_badge_team_id ?? '')} onClick={() => void save()}>{busy ? 'Saving…' : 'Save badge'}</button></div> : <p className="mt-3 text-xs text-muted">You do not belong to a public team with a public roster.</p>}
    {error ? <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p> : null}{notice ? <p role="status" className="mt-2 text-xs text-emerald-300">{notice}</p> : null}
    {selected && selected === (profile?.team_badge_team_id ?? '') ? <button type="button" className={`${secondaryButton} mt-2`} disabled={busy} onClick={() => { setSelected(''); void save('') }}>Remove equipped badge</button> : null}
    </div></div></section>
}
