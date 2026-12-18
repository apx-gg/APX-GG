import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link,useLocation } from 'react-router-dom'
import { CalendarDays, Check, ChevronDown, CirclePlus, Flag, ImagePlus, LoaderCircle, MessageSquare, Pencil, Plus, Settings2, Shield, Swords, Trash2, Users, X } from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import apxMark from '../assets/apx-mark.png'
import { Modal } from '../components/Modal.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { TeamOverview } from '../components/TeamOverview.tsx'
import { TeamSettingsPanel } from '../components/TeamSettingsPanel.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { card, field, primaryButton, secondaryButton } from '../styles/ui.ts'
import {
  acceptTeamInvitation, createScrim, createTeam, createTeamChannel, declineTeamInvitation,
  inviteTeamMember, loadInvitations, loadScrims, loadStrategies, loadTeamChannels,
  loadTeamMessages, loadTeamRoster, loadTeams, removeTeamMember, saveStrategy,
  sendTeamMessage, updateTeamMemberRole, updateTeamAvatar, renameTeamChannel,
  loadTeamActivity, loadTeamAnnouncements, loadTeamApplications, updateTeamRosterStatus,
  type Team, type TeamActivity, type TeamAnnouncement, type TeamApplication, type TeamChannel, type TeamInvitation, type TeamMember, type TeamScrim, type TeamStrategy,
} from '../services/teams.ts'

type Tab = 'overview' | 'roster' | 'channels' | 'scrims' | 'strat-book' | 'settings'
type TeamCard = Team & { membership: { role: string }; member_count: number }
const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: 'overview', label: 'Overview', icon: Flag }, { id: 'roster', label: 'Roster', icon: Users },
  { id: 'channels', label: 'Channels', icon: MessageSquare }, { id: 'scrims', label: 'Scrims', icon: CalendarDays },
  { id: 'strat-book', label: 'Strat Book', icon: Swords }, { id: 'settings', label: 'Settings', icon: Settings2 },
]
const GAMES = [['siege','Rainbow Six Siege'],['valorant','VALORANT'],['cs2','Counter-Strike 2'],['apex','Apex Legends'],['rocket_league','Rocket League'],['overwatch2','Overwatch 2']] as const

export function TeamsPage() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const [teams, setTeams] = useState<TeamCard[]>([])
  const [invitations, setInvitations] = useState<TeamInvitation[]>([])
  const hubRoute=useLocation()
  const [selectedId, setSelectedId] = useState(() => localStorage.getItem('apx.teams.selected') ?? '')
  const [tab, setTab] = useState<Tab>('overview')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showInvite, setShowInvite] = useState(false)
  const [roster, setRoster] = useState<TeamMember[]>([])
  const [channels, setChannels] = useState<TeamChannel[]>([])
  const [activeChannelId, setActiveChannelId] = useState('')
  const [messages, setMessages] = useState<Awaited<ReturnType<typeof loadTeamMessages>>>([])
  const [scrims, setScrims] = useState<TeamScrim[]>([])
  const [strategies, setStrategies] = useState<TeamStrategy[]>([])
  const [activeStrategy, setActiveStrategy] = useState<TeamStrategy | null>(null)
  const [announcements, setAnnouncements] = useState<TeamAnnouncement[]>([])
  const [activity, setActivity] = useState<TeamActivity[]>([])
  const [applications, setApplications] = useState<TeamApplication[]>([])

  const refresh = useCallback(async () => {
    if (!userId) return
    setLoading(true); setError(null)
    try {
      const [nextTeams, nextInvites] = await Promise.all([loadTeams(userId), loadInvitations(userId)])
      setTeams(nextTeams); setInvitations(nextInvites)
      const stillExists = nextTeams.some((team) => team.id === selectedId)
      const nextId = stillExists ? selectedId : (nextTeams[0]?.id ?? '')
      setSelectedId(nextId)
      if (nextId) localStorage.setItem('apx.teams.selected', nextId)
      else localStorage.removeItem('apx.teams.selected')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load APX Teams.') }
    finally { setLoading(false) }
  }, [userId, selectedId])
  useEffect(() => { void refresh() }, [refresh])

  const selected = teams.find((team) => team.id === selectedId) ?? null
  const setupRequired = Boolean(error && /could not find the table .*apx_team_|apx_team_[a-z_]+.*(?:schema cache|does not exist|not found)/i.test(error))
  const displayError = setupRequired
    ? 'APX Teams could not find a required team table. Confirm the APX Teams migrations are applied in Supabase, then refresh this page.'
    : error
  const reloadWorkspace = useCallback(async () => {
    if (!selected) return
    setError(null)
    try {
      if (tab === 'overview' || tab === 'roster' || tab === 'settings') setRoster(await loadTeamRoster(selected.id))
      if (tab === 'overview' || tab === 'channels') {
        const nextChannels = await loadTeamChannels(selected.id); setChannels(nextChannels)
        const nextChannel = nextChannels.find((channel) => channel.id === activeChannelId) ?? nextChannels[0]
        if (nextChannel) { setActiveChannelId(nextChannel.id); setMessages(await loadTeamMessages(nextChannel.id)) }
        else { setActiveChannelId(''); setMessages([]) }
      }
      if (tab === 'overview' || tab === 'scrims') setScrims(await loadScrims(selected.id))
      if (tab === 'overview' || tab === 'strat-book') setStrategies(await loadStrategies(selected.id))
      if (tab === 'overview') {
        const [nextAnnouncements, nextActivity] = await Promise.all([loadTeamAnnouncements(selected.id), loadTeamActivity(selected.id)])
        setAnnouncements(nextAnnouncements); setActivity(nextActivity)
      }
      if (tab === 'settings') setApplications(await loadTeamApplications(selected.id))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load team workspace.') }
  }, [selected, tab, activeChannelId])
  useEffect(() => { void reloadWorkspace() }, [reloadWorkspace])

  async function action(task: () => Promise<void>, success?: string) {
    setBusy(true); setError(null); setNotice(null)
    try { await task(); await refresh(); await reloadWorkspace(); if (success) setNotice(success) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The action could not be completed.') }
    finally { setBusy(false) }
  }

  const teamFromHub=hubRoute.state?.hubOwner===userId?hubRoute.state?.hubTeam:null
  const validTeam=teams.some(t=>t.id===teamFromHub)
  useEffect(()=>{if(validTeam)setSelectedId(teamFromHub)},[hubRoute.key,teamFromHub,validTeam])
  function chooseTeam(id: string) { setSelectedId(id); localStorage.setItem('apx.teams.selected', id); setTab('overview'); setActiveChannelId(''); setActiveStrategy(null) }

  async function changeTeamAvatar(file: File | undefined) {
    if (!selected || selected.membership.role !== 'owner' || !file) return
    setBusy(true); setError(null); setNotice(null)
    try { await updateTeamAvatar(selected.id, file); await refresh(); setNotice('Team picture updated.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update team picture.') }
    finally { setBusy(false) }
  }

  async function createTeamFromForm(input: { name: string; tag: string; game: string; region: string; timeZone: string; description: string }) {
    setBusy(true); setError(null); setNotice(null)
    try {
      const id = await createTeam(input)
      const [nextTeams, nextInvites] = await Promise.all([loadTeams(userId), loadInvitations(userId)])
      setTeams(nextTeams); setInvitations(nextInvites); setShowCreate(false); chooseTeam(id); setNotice('Team workspace created.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create team.') }
    finally { setBusy(false) }
  }

  async function acceptInvitation(invite: TeamInvitation) {
    setBusy(true); setError(null); setNotice(null)
    try {
      await acceptTeamInvitation(invite.token)
      const [nextTeams, nextInvites] = await Promise.all([loadTeams(userId), loadInvitations(userId)])
      setTeams(nextTeams); setInvitations(nextInvites); chooseTeam(invite.team_id); setNotice('You joined the team.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not accept invitation.') }
    finally { setBusy(false) }
  }

  return <div className={tab === 'channels' ? 'flex h-full min-w-0 flex-col' : 'min-w-0'}>
    <PageHeader eyebrow="APX COMPETITIVE" title="Teams" description="One platform. One roster. One strategy. One team." />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {teams.length ? <label className="relative min-w-0"><span className="sr-only">Current team</span><select className={`${field} min-w-52 appearance-none pr-9 font-medium`} value={selectedId} onChange={(event) => chooseTeam(event.target.value)}>{teams.map((team) => <option key={team.id} value={team.id}>[{team.tag}] {team.name}</option>)}</select><ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" /></label> : null}
        {selected ? <span className="rounded-full border border-line px-2.5 py-1 text-xs capitalize text-muted">{selected.membership.role}</span> : null}
      </div>
      <button type="button" className={primaryButton} disabled={setupRequired} onClick={() => setShowCreate(true)}><Plus size={15} /> Create a team</button>
    </div>

    {loading ? <div className="flex items-center gap-2 py-8 text-sm text-muted"><LoaderCircle size={16} className="animate-spin" /> Loading your teams…</div> : null}
    {!loading && displayError && !selected ? <p role="alert" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-3 text-sm leading-6 text-amber-100">{displayError}</p> : null}
    {!loading && invitations.length ? <section className={`${card} mb-5 p-4`}>
      <div className="mb-3 flex items-center gap-2"><Shield size={16} className="text-accent-soft" /><h2 className="text-sm font-semibold">Team invitations</h2><span className="text-xs text-muted">{invitations.length}</span></div>
      <div className="grid gap-2">{invitations.map((invite) => <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-background/50 px-3 py-2.5">
        <div className="min-w-0"><p className="truncate text-sm font-medium">{invite.team?.name ?? 'APX team'} <span className="text-muted">[{invite.team?.tag}]</span></p><p className="mt-0.5 text-xs capitalize text-muted">Invited as {invite.role} · expires {new Date(invite.expires_at).toLocaleDateString()}</p></div>
        <div className="flex gap-2"><button type="button" className={primaryButton} disabled={busy} onClick={() => void acceptInvitation(invite)}><Check size={14} /> Accept</button><button type="button" className={secondaryButton} disabled={busy} onClick={() => void action(() => declineTeamInvitation(invite.id), 'Invitation declined.')}><X size={14} /> Decline</button></div>
      </div>)}</div>
    </section> : null}

    {!loading && !teams.length && !error ? <div className={`${card} relative overflow-hidden px-5 py-12 text-center sm:py-16`}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(225,29,72,0.12),transparent_58%)]" />
      <span className="relative mx-auto grid h-12 w-12 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent-soft"><Users size={22} /></span>
      <h2 className="relative mt-4 text-lg font-semibold">Your roster starts here</h2><p className="relative mx-auto mt-2 max-w-md text-sm leading-6 text-muted">Create a team workspace for your squad, coordinate scrims, and keep competitive plans together.</p>
      <div className="relative mt-5 flex justify-center"><button type="button" className={primaryButton} disabled={setupRequired} onClick={() => setShowCreate(true)}><CirclePlus size={15} /> Create your first team</button></div>
    </div> : null}

    {!loading && selected ? <>
      <section className={`${card} mb-4 overflow-hidden`}>
        <div className="h-1" style={{ backgroundColor: selected.accent_color }} />
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3"><div className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-line bg-background" style={{ color: selected.accent_color }}>
            {selected.avatar_url ? <img src={selected.avatar_url} alt={`${selected.name} team picture`} className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center text-base font-bold tracking-wide">{selected.tag}</span>}
            {selected.membership.role === 'owner' ? <label title="Change team picture or vector logo" className={`absolute inset-0 grid cursor-pointer place-items-center bg-black/65 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${busy?'pointer-events-none':''}`}><ImagePlus size={18}/><span className="sr-only">Change team picture or vector logo</span><input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" disabled={busy} onChange={(event)=>{void changeTeamAvatar(event.currentTarget.files?.[0]);event.currentTarget.value=''}} /></label> : null}
          </div><div className="min-w-0"><div className="flex min-w-0 items-center gap-2"><p className="truncate text-lg font-semibold">{selected.name}</p><span className="inline-grid h-5 w-7 shrink-0 place-items-center overflow-hidden rounded-sm" aria-label="Team logo badge">{selected.avatar_url?<img src={selected.avatar_url} alt={`${selected.name} badge`} className="h-full w-full object-cover"/>:selected.tag==='APX'?<img src={apxMark} alt="APX" className="max-h-4 max-w-7 object-contain"/>:<span className="text-[8px] font-bold tracking-wide" style={{color:selected.accent_color}}>{selected.tag}</span>}</span></div><p className="truncate text-xs text-muted">{gameName(selected.primary_game)} · {selected.region} · {selected.member_count} {selected.member_count === 1 ? 'member' : 'members'}</p></div></div>
          <div className="flex flex-wrap gap-2">{selected.visibility === 'public' ? <Link className={secondaryButton} to={`/teams/${selected.id}`}>Public profile</Link> : null}<button type="button" className={secondaryButton} onClick={() => setShowInvite(true)}><Plus size={14} /> Invite player</button><span className="rounded-full border border-line px-3 py-2 text-xs capitalize text-muted">{selected.recruitment_status.replaceAll('_',' ')}</span></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto border-t border-line px-2 py-2" aria-label="Team workspace">{TABS.map(({ id,label,icon:Icon }) => <button key={id} type="button" onClick={() => { setTab(id); setActiveStrategy(null) }} aria-current={tab===id?'page':undefined} className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs transition-colors ${tab===id?'bg-accent-muted text-ink':'text-muted hover:bg-white/[0.04] hover:text-ink'}`}><Icon size={14} />{label}</button>)}</nav>
      </section>
      {error ? <p role="alert" className="mb-4 rounded-lg border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-sm text-rose-200">{displayError}</p> : null}
      {notice ? <p role="status" className="mb-4 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-3 py-2 text-sm text-emerald-200">{notice}</p> : null}
      {tab==='overview' ? <TeamOverview team={selected} userId={userId} roster={roster} scrims={scrims} channels={channels} announcements={announcements} activity={activity} open={(next) => { setTab(next); if (next === 'roster') setShowInvite(true) }} refresh={reloadWorkspace} setError={setError} /> : null}
      {tab==='roster' ? <Roster team={selected} roster={roster} busy={busy} invite={() => setShowInvite(true)} onRole={(member,role) => void action(() => updateTeamMemberRole(selected.id,member.user_id,role), 'Team role updated.')} onStatus={(member,status) => void action(() => updateTeamRosterStatus(selected.id,member.user_id,status), 'Roster status updated.')} onRemove={(member) => { if (window.confirm(`Remove ${member.profile.display_name} from ${selected.name}?`)) void action(() => removeTeamMember(selected.id,member.user_id), 'Player removed from the roster.') }} /> : null}
      {tab==='channels' ? <Channels team={selected} userId={userId} role={selected.membership.role} channels={channels} channelId={activeChannelId} messages={messages} select={setActiveChannelId} refresh={reloadWorkspace} setError={setError} /> : null}
      {tab==='scrims' ? <Scrims team={selected} userId={userId} scrims={scrims} refresh={reloadWorkspace} setError={setError} /> : null}
      {tab==='strat-book' ? <StratBook team={selected} userId={userId} strategies={strategies} active={activeStrategy} setActive={setActiveStrategy} refresh={reloadWorkspace} setError={setError} /> : null}
      {tab==='settings' ? <TeamSettingsPanel key={selected.id} team={selected} roster={roster} rosterCount={selected.member_count} applications={applications} refresh={refresh} setError={setError} /> : null}
    </> : null}

    {showCreate ? <Modal title="Create a team" onClose={() => setShowCreate(false)}><CreateTeamForm busy={busy} setupRequired={setupRequired} onCancel={() => setShowCreate(false)} onCreate={(input) => void createTeamFromForm(input)} /></Modal> : null}
    {showInvite && selected ? <Modal title={`Invite to ${selected.name}`} onClose={() => setShowInvite(false)}><InviteForm busy={busy} onCancel={() => setShowInvite(false)} onInvite={(username,role) => void action(async () => { await inviteTeamMember(selected.id,username,role); setShowInvite(false) }, 'Invitation sent.')} /></Modal> : null}
  </div>
}

function Roster({ team, roster, busy, invite, onRole, onStatus, onRemove }: { team: TeamCard; roster:TeamMember[]; busy:boolean; invite:()=>void; onRole:(m:TeamMember,role:string)=>void; onStatus:(m:TeamMember,status:string)=>void; onRemove:(m:TeamMember)=>void }) {
  const canManage=team.membership.role==='owner'
  const groups=['main','substitute','trialist','staff']
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const normalized = search.trim().toLowerCase()
  const filtered = roster.filter((member) => {
    const matchesSearch = !normalized || [member.nickname, member.profile.display_name, member.profile.username, member.game_role].some((value) => value.toLowerCase().includes(normalized))
    return matchesSearch && (roleFilter === 'all' || member.role === roleFilter) && (statusFilter === 'all' || member.roster_status === statusFilter)
  })
  return <section className={`${card} overflow-hidden`}><header className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4"><div><h2 className="text-sm font-semibold">Team roster</h2><p className="mt-1 text-xs text-muted">{roster.length} / 10 seats in use · {team.membership.role} access</p></div>{canManage?<button type="button" className={primaryButton} onClick={invite}><Plus size={14}/> Invite player</button>:null}</header>
    <div className="grid gap-2 border-b border-line p-4 sm:grid-cols-[minmax(180px,1fr)_180px_180px]"><input className={field} aria-label="Search roster" placeholder="Search players" value={search} onChange={(event)=>setSearch(event.target.value)}/><select className={field} aria-label="Filter by role" value={roleFilter} onChange={(event)=>setRoleFilter(event.target.value)}><option value="all">All roles</option>{['owner','coach','analyst','player','substitute','trialist'].map((role)=><option key={role} value={role}>{role}</option>)}</select><select className={field} aria-label="Filter by roster status" value={statusFilter} onChange={(event)=>setStatusFilter(event.target.value)}><option value="all">All statuses</option>{['active','inactive','on_leave','released'].map((status)=><option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select></div>
    {!roster.length?<p className="p-5 text-sm text-muted">No roster members found.</p>:!filtered.length?<p className="p-5 text-sm text-muted">No players match these filters.</p>:groups.map((group)=>{const members=filtered.filter((m)=>m.roster_group===group);if(!members.length)return null;return <div key={group}><h3 className="border-b border-line px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">{group} roster · {members.length}</h3>{members.map((member)=><div key={member.user_id} className="flex flex-wrap items-center gap-3 border-b border-line/70 px-4 py-3 last:border-0"><Avatar initials={initials(member.profile.display_name)} avatarUrl={member.profile.avatar_url} /><div className="min-w-0 flex-1"><Link to={`/players/${member.profile.username}`} className="block truncate text-sm font-medium hover:text-accent-soft">{member.nickname||member.profile.display_name}</Link><p className="truncate text-xs text-muted">@{member.profile.username}{member.game_role?` · ${member.game_role}`:''}</p><p className="mt-1 truncate text-[10px] text-muted">{(() => { const game = member.profile.games?.find((entry) => entry.is_main) ?? member.profile.games?.[0]; return game ? `${gameName(game.game_id)}${game.platform ? ` · ${game.platform}` : ''}${game.in_game_username ? ` · ${game.in_game_username}` : ''}` : 'No game profile selected' })()}</p><p className="mt-1 text-[10px] text-muted">Joined {new Date(member.joined_at).toLocaleDateString()}</p></div>{member.profile.team_badge_team_id===team.id?<span title={`${team.name} badge`} className="grid h-5 w-6 shrink-0 place-items-center overflow-hidden rounded border border-line bg-background text-[8px] font-bold" style={{color:team.accent_color}}>{team.avatar_url?<img src={team.avatar_url} alt="" className="h-full w-full object-cover"/>:team.tag}</span>:null}{canManage&&member.role!=='owner'?<><label className="sr-only" htmlFor={`role-${member.user_id}`}>Role for {member.profile.display_name}</label><select id={`role-${member.user_id}`} className="rounded-lg border border-line bg-background px-2 py-1.5 text-xs capitalize" value={member.role} disabled={busy} onChange={(event)=>onRole(member,event.target.value)}>{['coach','analyst','player','substitute','trialist'].map((role)=><option key={role} value={role}>{role}</option>)}</select><label className="sr-only" htmlFor={`status-${member.user_id}`}>Roster status for {member.profile.display_name}</label><select id={`status-${member.user_id}`} className="rounded-lg border border-line bg-background px-2 py-1.5 text-xs capitalize" value={member.roster_status} disabled={busy} onChange={(event)=>onStatus(member,event.target.value)}>{['active','inactive','on_leave','released'].map((status)=><option key={status} value={status}>{status.replaceAll('_',' ')}</option>)}</select><button title={`Remove ${member.profile.display_name}`} aria-label={`Remove ${member.profile.display_name}`} type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-rose-950/30 hover:text-rose-300" disabled={busy} onClick={()=>onRemove(member)}><Trash2 size={14}/></button></>:<span className="rounded-full border border-line px-2 py-1 text-[10px] capitalize text-muted">{member.role} · {member.roster_status.replaceAll('_',' ')}</span>}</div>)}</div>})}</section>
}

function Channels({ team,userId,role,channels,channelId,messages,select,refresh,setError }: {team:TeamCard;userId:string;role:string;channels:TeamChannel[];channelId:string;messages:Awaited<ReturnType<typeof loadTeamMessages>>;select:(id:string)=>void;refresh:()=>Promise<void>;setError:(e:string|null)=>void}) {
  const active=channels.find((c)=>c.id===channelId);const [draft,setDraft]=useState('');const[creating,setCreating]=useState(false);const[busy,setBusy]=useState(false);const[editingId,setEditingId]=useState('');const[nameDraft,setNameDraft]=useState('');const canManage=role==='owner'||role==='coach';const canRename=role==='owner'
  async function send(event:FormEvent){event.preventDefault();if(!active||!draft.trim())return;setBusy(true);setError(null);try{await sendTeamMessage({team_id:team.id,channel_id:active.id,author_id:userId,body:draft.trim()});setDraft('');await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not send message.')}finally{setBusy(false)}}
  async function rename(event:FormEvent){event.preventDefault();if(!active)return;setBusy(true);setError(null);try{await renameTeamChannel(active.id,nameDraft);setEditingId('');await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not rename channel.')}finally{setBusy(false)}}
  return <div className={`${card} grid min-h-56 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[180px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]`}>
    <aside className="border-b border-line p-3 md:border-b-0 md:border-r"><div className="mb-2 flex items-center justify-between"><h2 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Channels</h2>{canManage?<button type="button" title="Create channel" className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-white/5 hover:text-ink" onClick={()=>setCreating(true)}><Plus size={14}/></button>:null}</div><div className="flex gap-1 overflow-x-auto md:flex-col">{channels.map((channel)=><div key={channel.id} className="flex min-w-0 items-center gap-1">{editingId===channel.id?<form className="flex min-w-0 flex-1 gap-1" onSubmit={(event)=>void rename(event)}><input autoFocus aria-label="New channel name" required minLength={2} maxLength={32} pattern="[a-zA-Z0-9 -]+" className={`${field} min-w-0 px-2 py-1.5 text-xs`} value={nameDraft} onChange={(event)=>setNameDraft(event.target.value)} disabled={busy}/><button type="submit" aria-label="Save channel name" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-accent-soft hover:bg-white/5" disabled={busy}><Check size={14}/></button><button type="button" aria-label="Cancel channel rename" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted hover:bg-white/5" onClick={()=>setEditingId('')} disabled={busy}><X size={14}/></button></form>:<><button type="button" onClick={()=>select(channel.id)} className={`min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-left text-xs ${active?.id===channel.id?'bg-accent-muted text-ink':'text-muted hover:bg-white/[0.04]'}`}># {channel.name}{channel.staff_only?<Shield size={11} className="ml-1 inline"/>:null}</button>{canRename?<button type="button" title={`Rename #${channel.name}`} aria-label={`Rename #${channel.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted hover:bg-white/5 hover:text-ink" onClick={()=>{select(channel.id);setNameDraft(channel.name);setEditingId(channel.id)}}><Pencil size={13}/></button>:null}</>}</div>)}</div>{creating?<form className="mt-3 space-y-2" onSubmit={async(e)=>{e.preventDefault();const data=new FormData(e.currentTarget);setError(null);try{const ch=await createTeamChannel({team_id:team.id,name:String(data.get('name')).trim().toLowerCase().replaceAll(' ','-'),description:'',staff_only:data.get('staff')==='on',created_by:userId});setCreating(false);select(ch.id);await refresh()}catch(err){setError(err instanceof Error?err.message:'Could not create channel.')}}}><input name="name" required minLength={2} maxLength={32} pattern="[a-zA-Z0-9 -]+" className={field} placeholder="channel-name"/><label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="staff"/> Staff only</label><div className="flex gap-2"><button className={primaryButton} type="submit">Create</button><button className={secondaryButton} type="button" onClick={()=>setCreating(false)}>Cancel</button></div></form>:null}</aside>
    <section className="flex min-h-0 flex-col"><header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold"># {active?.name??'Choose a channel'}</h2><p className="mt-0.5 text-xs text-muted">{active?.description||'Private team conversation'}</p></header><div className="flex-1 space-y-3 overflow-y-auto p-4">{messages.map((message)=><article key={message.id} className="flex gap-2"><Avatar initials={initials(message.profile?.display_name??'?')} avatarUrl={message.profile?.avatar_url} size="sm"/><div className="min-w-0"><p className="flex items-center gap-1.5 text-xs font-medium">{message.profile?.display_name??'APX player'}{message.profile?.team_badge_team_id===team.id?<span title={`${team.name} badge`} className="grid h-4 w-5 shrink-0 place-items-center overflow-hidden rounded border border-line bg-background text-[7px] font-bold" style={{color:team.accent_color}}>{team.avatar_url?<img src={team.avatar_url} alt="" className="h-full w-full object-cover"/>:team.tag}</span>:null}<time className="ml-1 font-normal text-muted">{new Date(message.created_at).toLocaleString()}</time></p><p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{message.body}</p></div></article>)}{active&&!messages.length?<p className="py-8 text-center text-xs text-muted">The channel is ready. Start the team conversation.</p>:null}</div><form className="flex gap-2 border-t border-line p-3" onSubmit={(e)=>void send(e)}><input className={field} placeholder={`Message #${active?.name??'channel'}`} value={draft} onChange={(e)=>setDraft(e.target.value)} maxLength={4000} disabled={!active||busy}/><button className={primaryButton} type="submit" disabled={!active||busy||!draft.trim()}>Send</button></form></section>
  </div>
}

function Scrims({team,userId,scrims,refresh,setError}:{team:TeamCard;userId:string;scrims:TeamScrim[];refresh:()=>Promise<void>;setError:(e:string|null)=>void}) {
  const[creating,setCreating]=useState(false);const[busy,setBusy]=useState(false)
  return <section className={`${card} overflow-hidden`}><header className="flex items-center justify-between gap-3 border-b border-line p-4"><div><h2 className="text-sm font-semibold">Scrim schedule</h2><p className="mt-1 text-xs text-muted">Dates are displayed in {team.time_zone}.</p></div>{team.membership.role==='owner'||team.membership.role==='coach'?<button className={primaryButton} type="button" onClick={()=>setCreating((v)=>!v)}><Plus size={14}/> Schedule scrim</button>:null}</header>
    {creating?<form className="grid gap-3 border-b border-line p-4 sm:grid-cols-2" onSubmit={async(e)=>{e.preventDefault();setBusy(true);setError(null);const f=new FormData(e.currentTarget);try{await createScrim({team_id:team.id,title:String(f.get('title')),opponent:String(f.get('opponent')),game:String(f.get('game')),starts_at:new Date(String(f.get('starts_at'))).toISOString(),time_zone:team.time_zone,created_by:userId});setCreating(false);await refresh()}catch(err){setError(err instanceof Error?err.message:'Could not schedule scrim.')}finally{setBusy(false)}}}><label className="space-y-1 text-xs text-muted">Scrim name<input name="title" className={field} required minLength={2} maxLength={100} placeholder="Weekly practice"/></label><label className="space-y-1 text-xs text-muted">Opponent<input name="opponent" className={field} placeholder="Opponent team"/></label><label className="space-y-1 text-xs text-muted">Game<select name="game" className={field}>{GAMES.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label><label className="space-y-1 text-xs text-muted">Start time<input name="starts_at" type="datetime-local" className={field} required/></label><div className="sm:col-span-2"><button type="submit" disabled={busy} className={primaryButton}>Save scrim</button></div></form>:null}
    {!scrims.length?<p className="px-4 py-8 text-center text-sm text-muted">No scrims on the calendar. Schedule a practice when your roster is ready.</p>:<div>{scrims.map((scrim)=><article key={scrim.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0"><span className="grid h-10 w-10 place-items-center rounded-lg bg-accent-muted text-accent-soft"><CalendarDays size={17}/></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{scrim.title}{scrim.opponent?` · ${scrim.opponent}`:''}</p><p className="mt-1 text-xs text-muted">{new Date(scrim.starts_at).toLocaleString()} · {gameName(scrim.game)}</p></div><span className="rounded-full border border-line px-2 py-1 text-[10px] capitalize text-muted">{scrim.status.replaceAll('_',' ')}</span></article>)}</div>}
  </section>
}

function StratBook({team,userId,strategies,active,setActive,refresh,setError}:{team:TeamCard;userId:string;strategies:TeamStrategy[];active:TeamStrategy|null;setActive:(s:TeamStrategy|null)=>void;refresh:()=>Promise<void>;setError:(e:string|null)=>void}) {
  const [title,setTitle]=useState('');const[map,setMap]=useState('');const[site,setSite]=useState('');const[description,setDescription]=useState('');const[objects,setObjects]=useState<TeamStrategy['content']['objects']>([]);const[drawing,setDrawing]=useState(false);const[busy,setBusy]=useState(false)
  useEffect(()=>{if(!active){setTitle('');setMap('');setSite('');setDescription('');setObjects([]);return}setTitle(active.title);setMap(active.map_name);setSite(active.site);setDescription(active.description);setObjects(active.content?.objects??[])},[active?.id])
  async function save(e:FormEvent){e.preventDefault();setBusy(true);setError(null);try{const result=await saveStrategy({id:active?.id,team_id:team.id,title,game:team.primary_game,map_name:map,site,description,content:{version:1,objects},created_by:active?.created_by??userId,updated_by:userId});setActive(result);await refresh()}catch(err){setError(err instanceof Error?err.message:'Could not save strategy.')}finally{setBusy(false)}}
  if(team.membership.role==='trialist')return <p className={`${card} p-5 text-sm text-muted`}>Strategy access is not included in trialist permissions. Ask a team owner to update your access.</p>
  return <div className="grid gap-4 lg:grid-cols-[minmax(220px,0.65fr)_minmax(0,1.6fr)]"><section className={`${card} overflow-hidden`}><header className="flex items-center justify-between border-b border-line p-4"><div><h2 className="text-sm font-semibold">Strat Book</h2><p className="mt-1 text-xs text-muted">Private plans for {team.name}</p></div><button type="button" className={secondaryButton} onClick={()=>setActive(null)}><Plus size={14}/> New</button></header><div className="divide-y divide-line">{strategies.map((strategy)=><button key={strategy.id} type="button" onClick={()=>setActive(strategy)} className={`block w-full px-4 py-3 text-left hover:bg-white/[0.03] ${active?.id===strategy.id?'bg-accent-muted/50':''}`}><p className="truncate text-sm font-medium">{strategy.title}</p><p className="mt-1 truncate text-xs text-muted">{strategy.map_name||'Map TBD'}{strategy.site?` · ${strategy.site}`:''}</p></button>)}{!strategies.length?<p className="p-4 text-xs text-muted">No strategies yet. Add a plan to start the team’s book.</p>:null}</div></section>
    <form onSubmit={(e)=>void save(e)} className={`${card} min-w-0 p-4`}><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs text-muted">Strategy name<input className={field} required minLength={2} maxLength={100} value={title} onChange={(e)=>setTitle(e.target.value)} placeholder="A-site execute"/></label><label className="space-y-1 text-xs text-muted">Map / arena<input className={field} value={map} onChange={(e)=>setMap(e.target.value)} placeholder="Map name"/></label><label className="space-y-1 text-xs text-muted">Site / objective<input className={field} value={site} onChange={(e)=>setSite(e.target.value)} placeholder="Site or objective"/></label><label className="space-y-1 text-xs text-muted">Annotation mode<select className={field} value={drawing?'add':'select'} onChange={(e)=>setDrawing(e.target.value==='add')}><option value="select">Select / inspect</option><option value="add">Place tactical notes</option></select></label></div><label className="mt-3 block space-y-1 text-xs text-muted">Brief<textarea className={`${field} min-h-16 resize-y`} maxLength={2000} value={description} onChange={(e)=>setDescription(e.target.value)} placeholder="Plan and callouts"/></label>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-xs font-semibold">Tactical board</h3><p className="mt-1 text-[10px] text-muted">Place labeled markers on a blank grid. Map artwork can be added through licensed APX assets.</p></div><div className="flex gap-2"><button type="button" className={secondaryButton} onClick={()=>setObjects((v)=>v.slice(0,-1))} disabled={!objects.length}>Undo</button><button type="button" className={secondaryButton} onClick={()=>setObjects([])} disabled={!objects.length}>Clear</button></div></div>
      <div className="relative mt-3 aspect-[16/9] overflow-hidden rounded-lg border border-line bg-[#101114]" onClick={(e)=>{if(!drawing)return;const rect=e.currentTarget.getBoundingClientRect();setObjects((v)=>[...v,{x:((e.clientX-rect.left)/rect.width)*100,y:((e.clientY-rect.top)/rect.height)*100,label:`${v.length+1}`,color:'#e11d48'}])}} role="application" aria-label="Tactical planning board">
        <div className="pointer-events-none absolute inset-0 opacity-40" style={{backgroundImage:'linear-gradient(rgba(255,255,255,.055) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.055) 1px,transparent 1px)',backgroundSize:'8% 14%'}}/><div className="pointer-events-none absolute inset-[16%] rounded-[35%] border border-white/10"/><div className="pointer-events-none absolute inset-[30%] rounded-[25%] border border-white/10"/><span className="pointer-events-none absolute left-3 top-3 rounded bg-black/50 px-2 py-1 text-[9px] uppercase tracking-widest text-muted">{map||'Select a map name'}</span>
        {objects.map((point,index)=><button key={`${point.x}-${point.y}-${index}`} type="button" aria-label={`Tactical marker ${point.label}; remove`} title="Remove marker" onClick={(e)=>{e.stopPropagation();setObjects((v)=>v.filter((_,i)=>i!==index))}} className="absolute grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent text-[10px] font-bold text-white shadow-lg" style={{left:`${point.x}%`,top:`${point.y}%`}}>{point.label}</button>)}
        {drawing?<span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/60 px-2 py-1 text-[10px] text-muted">Click to place · select marker to remove</span>:null}
      </div><div className="mt-3 flex flex-wrap justify-between gap-2"><button type="button" className={`${secondaryButton} ${drawing?'border-accent/50 text-accent-soft':''}`} onClick={()=>setDrawing((v)=>!v)}><Swords size={14}/>{drawing?'Placing markers':'Place markers'}</button><button type="submit" className={primaryButton} disabled={busy||!title.trim()}>{busy?<LoaderCircle size={14} className="animate-spin"/>:<Check size={14}/>} {busy?'Saving…':'Save strategy'}</button></div>
    </form></div>
}

function CreateTeamForm({busy,setupRequired,onCancel,onCreate}:{busy:boolean;setupRequired:boolean;onCancel:()=>void;onCreate:(input:{name:string;tag:string;game:string;region:string;timeZone:string;description:string})=>void}) {
  return <form className="space-y-3" onSubmit={(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);onCreate({name:String(f.get('name')).trim(),tag:String(f.get('tag')).trim(),game:String(f.get('game')),region:String(f.get('region')).trim(),timeZone:String(f.get('timezone')).trim(),description:String(f.get('description')).trim()})}}><p className="text-sm leading-5 text-muted">Set up your private workspace. You’ll become its owner.</p>{setupRequired?<p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs leading-5 text-amber-100">Team setup isn’t available until the APX Teams database migration is applied in Supabase.</p>:null}<label className="block space-y-1 text-xs text-muted">Team name<input name="name" required minLength={2} maxLength={48} className={field} placeholder="Northstar"/></label><label className="block space-y-1 text-xs text-muted">Unique team tag<input name="tag" required minLength={2} maxLength={6} pattern="[A-Za-z0-9]{2,6}" className={field} placeholder="NST"/></label><label className="block space-y-1 text-xs text-muted">Primary game<select name="game" className={field}>{GAMES.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs text-muted">Region<input name="region" required maxLength={60} className={field} defaultValue="North America"/></label><label className="space-y-1 text-xs text-muted">Time zone<input name="timezone" required maxLength={64} className={field} defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}/></label></div><label className="block space-y-1 text-xs text-muted">Description<textarea name="description" maxLength={500} className={`${field} min-h-16 resize-y`} placeholder="What your team is focused on"/></label><div className="flex justify-end gap-2 pt-1"><button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button><button type="submit" className={primaryButton} disabled={busy||setupRequired}>{busy?'Creating…':'Create team'}</button></div></form>
}
function InviteForm({busy,onCancel,onInvite}:{busy:boolean;onCancel:()=>void;onInvite:(username:string,role:string)=>void}) {return <form className="space-y-3" onSubmit={(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);onInvite(String(f.get('username')).trim().replace(/^@/,''),String(f.get('role')))}}><p className="text-sm leading-5 text-muted">Invite an existing APX player by username. The invitation expires after 7 days and grants the selected role only.</p><label className="block space-y-1 text-xs text-muted">APX username<input name="username" required minLength={3} maxLength={20} pattern="@?[A-Za-z0-9_]{3,20}" className={field} placeholder="@player"/></label><label className="block space-y-1 text-xs text-muted">Starting role<select name="role" className={field}>{['player','substitute','trialist','analyst','coach'].map((role)=><option value={role} key={role} className="capitalize">{role}</option>)}</select></label><div className="flex justify-end gap-2"><button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button><button type="submit" className={primaryButton} disabled={busy}>{busy?'Sending…':'Send invitation'}</button></div></form>}
function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map((part)=>part[0]??'').join('').toUpperCase()||'A'}
function gameName(id:string){return GAMES.find(([key])=>key===id)?.[1]??id.replaceAll('_',' ')}
