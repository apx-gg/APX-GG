import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, Clock3, Compass, Copy, Flag, Gamepad2, Headphones,
  Globe2, Hash, LoaderCircle, LockKeyhole, Megaphone, MessageSquare, Plus,
  Search, Send, Shield, ShieldCheck, Sparkles, Trash2, UsersRound, UserPlus,
  X,
} from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import type { VoiceMember, VoiceRosterMember } from '../components/DirectVoiceControl.tsx'
import { Modal } from '../components/Modal.tsx'
import { games } from '../data/library.ts'
import { useAuth } from '../context/AuthContext.tsx'
import { card, field, primaryButton, secondaryButton, quietButton } from '../styles/ui.ts'
import {
  acceptCommunityInvite,
  cancelCommunityEvent,
  closeCommunityLfg,
  createCommunity,
  createCommunityChannel,
  createCommunityEvent,
  createCommunityInvite,
  createCommunityShareLink,
  createCommunityLfg,
  decideCommunityLfgRequest,
  decideCommunityRequest,
  getCommunity,
  getCommunityInvite,
  getCommunityInviteByToken,
  getCommunityJoinContext,
  joinCommunityLfg,
  leaveCommunityLfg,
  listCommunityEvents,
  leaveCommunity,
  listCommunityLfg,
  listCommunityLfgRequests,
  listCommunities,
  loadCommunityCategories,
  loadCommunityChannels,
  loadCommunityMembers,
  loadCommunityMessages,
  loadCommunityRequests,
  loadCommunityShareLinks,
  moderateCommunityMessage,
  reportCommunityMessage,
  reportCommunityLfg,
  rsvpCommunityEvent,
  requestCommunityMembership,
  revokeCommunityShareLink,
  sendCommunityMessage,
  subscribeToCommunityMessages,
  updateCommunityMemberRole,
  uploadCommunityAsset,
  type Community,
  type CommunityCategory,
  type CommunityChannel,
  type CommunityChannelType,
  type CommunityShareLink,
  type CommunityShareLinkLifetime,
  type CommunityEvent,
  type CommunityInvitePreview,
  type CommunityJoinRequest,
  type CommunityKind,
  type CommunityListOptions,
  type CommunityLfgPost,
  type CommunityLfgRequest,
  type CommunityMember,
  type CommunityMessage,
  type CommunityRole,
  type CommunityScope,
  type CommunityVisibility,
} from '../services/communities.ts'

const DirectVoiceControl = lazy(() => import('../components/DirectVoiceControl.tsx').then((module) => ({ default: module.DirectVoiceControl })))

const kinds: { id: CommunityKind | ''; label: string; description: string }[] = [
  { id: '', label: 'All communities', description: 'Every public community' },
  { id: 'competitive', label: 'Competitive', description: 'Ranked play, practice, and scrims' },
  { id: 'casual', label: 'Casual gaming', description: 'Relaxed sessions and game nights' },
  { id: 'friends', label: 'Friends & squad', description: 'A smaller space for your circle' },
  { id: 'creator', label: 'Creator', description: 'Content, collaboration, and audiences' },
  { id: 'game', label: 'Game', description: 'A home for one game' },
  { id: 'interest', label: 'Interest', description: 'Hardware, esports, and gaming culture' },
  { id: 'social', label: 'Social', description: 'Conversation and shared interests' },
  { id: 'esports', label: 'Esports', description: 'Organizations and competitive events' },
]

const templates: { id: CommunityKind; label: string; description: string }[] = [
  { id: 'competitive', label: 'Competitive FPS', description: 'Strategy, roster talk, and organized play' },
  { id: 'casual', label: 'Casual gaming', description: 'A relaxed place to find your next session' },
  { id: 'friends', label: 'Friends & squad', description: 'A small private circle for your people' },
  { id: 'creator', label: 'Creator community', description: 'Share work and bring your audience together' },
  { id: 'game', label: 'Game community', description: 'Make a useful home for one game' },
  { id: 'esports', label: 'Esports organization', description: 'Organize players around competition' },
  { id: 'interest', label: 'Hardware & setup', description: 'Talk builds, gear, and gaming interests' },
]

const commonGames = games.filter((game) => game.id !== 'roblox')

export function CommunitiesPage() {
  const { slug, channelId } = useParams<{ slug?: string; channelId?: string }>()
  return slug ? <CommunitySpace handle={slug} channelId={channelId ?? null} /> : <CommunityDirectory />
}

function CommunityDirectory() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [scope, setScope] = useState<CommunityScope>('discover')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<CommunityKind | ''>('')
  const [game, setGame] = useState('')
  const [sort, setSort] = useState<'recent' | 'members'>('recent')
  const [communities, setCommunities] = useState<Community[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [invite, setInvite] = useState<CommunityInvitePreview | null>(null)
  const [inviteLoading, setInviteLoading] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const inviteId = searchParams.get('invite')
  const requestId = searchParams.get('request')

  const load = useCallback(async (options: CommunityListOptions, append = false) => {
    if (!append) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    try {
      const rows = await listCommunities(options)
      setCommunities((current) => append ? [...current, ...rows.filter((row) => !current.some((known) => known.id === row.id))] : rows)
      setHasMore(rows.length === (options.limit ?? 24))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Communities could not be loaded.')
      if (!append) setCommunities([])
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load({ scope, search, kind, game, sort, limit: 24, offset: 0 })
    }, search.trim() ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [scope, search, kind, game, sort, load])

  useEffect(() => {
    if (!inviteId) return
    let active = true
    setInviteLoading(true)
    setInviteError(null)
    void getCommunityInviteByToken(inviteId).catch(() => null).then((byToken) => byToken ?? getCommunityInvite(inviteId)).then((value) => {
      if (!active) return
      if (!value) setInviteError('This invitation is no longer available.')
      setInvite(value)
    }).catch((cause) => {
      if (active) setInviteError(cause instanceof Error ? cause.message : 'This invitation could not be loaded.')
    }).finally(() => { if (active) setInviteLoading(false) })
    return () => { active = false }
  }, [inviteId])

  useEffect(() => {
    if (!requestId || inviteId) return
    let active = true
    void getCommunityJoinContext(requestId).then((context) => {
      if (active && context) navigate(`/communities/${context.community_handle}?requests=1`, { replace: true })
      else if (active) setError('This community request is no longer available.')
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Community request could not be opened.')
    })
    return () => { active = false }
  }, [inviteId, navigate, requestId])

  async function acceptInvite() {
    if (!invite) return
    setInviteLoading(true)
    setInviteError(null)
    try {
      await acceptCommunityInvite(invite.token)
      navigate(`/communities/${invite.community_handle}`, { replace: true })
    } catch (cause) {
      setInviteError(cause instanceof Error ? cause.message : 'The invitation could not be accepted.')
      setInviteLoading(false)
    }
  }

  async function copyPublicLink(community: Community) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/app/communities/${community.handle}`)
      setNotice(`Link copied for ${community.name}.`)
    } catch {
      setNotice('Clipboard access is unavailable in this app.')
    }
    window.setTimeout(() => setNotice(null), 2800)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 apx-communities-enter">
      <header className="relative overflow-hidden rounded-2xl border border-line bg-card px-5 py-6 sm:px-7 sm:py-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-24 h-64 w-64 rounded-full bg-accent/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <p className="text-[10px] font-semibold tracking-[.2em] text-accent-soft">APX SOCIAL · FIND YOUR PEOPLE</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Communities</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted">Discover a place around the games you play, or start building one with your people.</p>
          </div>
          <button type="button" className={primaryButton} onClick={() => setCreateOpen(true)} disabled={!user}>
            <Plus size={15} /> Create a community
          </button>
        </div>
      </header>

      <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label="Community views">
        {(['discover', 'joined'] as const).map((item) => (
          <button key={item} role="tab" aria-selected={scope === item} type="button" onClick={() => setScope(item)}
            className={`shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${scope === item ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {item === 'discover' ? 'Discover' : 'Your communities'}
          </button>
        ))}
      </div>

      <section className={`${card} p-3 sm:p-4`} aria-label="Filter communities">
        <div className="grid gap-2 md:grid-cols-[minmax(200px,1fr)_180px_180px_150px]">
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className={`${field} h-10 pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search communities" aria-label="Search communities" />
          </label>
          <SelectField label="Community type" value={kind} onChange={(value) => setKind(value as CommunityKind | '')}>
            {kinds.map((item) => <option key={item.id || 'all'} value={item.id}>{item.label}</option>)}
          </SelectField>
          <SelectField label="Game" value={game} onChange={setGame}>
            <option value="">All games</option>{commonGames.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </SelectField>
          <SelectField label="Sort by" value={sort} onChange={(value) => setSort(value as 'recent' | 'members')}>
            <option value="recent">Recently created</option><option value="members">Member count</option>
          </SelectField>
        </div>
        {kind ? <p className="mt-2 text-xs text-muted">{kinds.find((item) => item.id === kind)?.description}</p> : null}
      </section>

      {error ? <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-400/[.06] px-3 py-2.5 text-sm text-rose-200">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-400/25 bg-emerald-400/[.05] px-3 py-2 text-sm text-emerald-200">{notice}</p> : null}

      {loading ? <CommunitySkeletonGrid /> : communities.length ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={scope === 'discover' ? 'Discoverable communities' : 'Your communities'}>
            {communities.map((community, index) => (
              <CommunityCard key={community.id} community={community} index={index} onCopy={() => void copyPublicLink(community)} />
            ))}
          </section>
          {hasMore ? <div className="flex justify-center"><button className={secondaryButton} type="button" disabled={loadingMore}
            onClick={() => void load({ scope, search, kind, game, sort, limit: 24, offset: communities.length }, true)}>
            {loadingMore ? <LoaderCircle size={14} className="animate-spin" /> : <ChevronDown size={14} />} Load more
          </button></div> : null}
        </>
      ) : (
        <section className={`${card} relative overflow-hidden px-5 py-12 text-center sm:py-16`}>
          <div aria-hidden="true" className="absolute inset-x-1/3 top-0 h-28 bg-accent/10 blur-3xl" />
          <div className="relative mx-auto grid size-12 place-items-center rounded-2xl border border-accent/20 bg-accent/10 text-accent-soft"><UsersRound size={21} /></div>
          <h2 className="relative mt-4 text-lg font-semibold text-ink">{scope === 'joined' ? 'Your next space starts here.' : search || kind || game ? 'No communities match those filters.' : 'It starts with people like you.'}</h2>
          <p className="relative mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{scope === 'joined'
            ? 'Join a community that fits how you play, or create a space for your squad.'
            : search || kind || game ? 'Try another search or clear one of the filters.' : 'There are no public communities to show yet. Create the first one and give your group a place to grow.'}</p>
          {scope === 'discover' && !search && !kind && !game ? <button type="button" onClick={() => setCreateOpen(true)} className={`${primaryButton} relative mt-5`}><Plus size={14} /> Create the first community</button> : null}
          {scope === 'joined' ? <button type="button" onClick={() => setScope('discover')} className={`${secondaryButton} relative mt-5`}>Explore communities</button> : null}
        </section>
      )}

      {createOpen ? <CreateCommunityModal onClose={() => setCreateOpen(false)} onCreated={(handle) => navigate(`/communities/${handle}`)} /> : null}
      {inviteId ? <Modal title="Community invitation" onClose={() => { setInvite(null); setInviteError(null); navigate('/communities', { replace: true }) }}>
        {inviteLoading ? <p className="flex items-center gap-2 py-5 text-sm text-muted"><LoaderCircle size={15} className="animate-spin" /> Checking the invitation…</p>
          : invite ? <div className="space-y-4">
            <div className="rounded-xl border border-line bg-background/50 p-4"><p className="text-[10px] font-semibold tracking-[.18em] text-accent-soft">YOU’RE INVITED</p><h3 className="mt-2 text-xl font-semibold text-ink">{invite.community_name}</h3><p className="mt-1 text-sm text-muted">{invite.community_description || `A ${invite.community_kind} community on APX.`}</p><p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Clock3 size={13} />{invite.expires_at ? `Expires ${new Date(invite.expires_at).toLocaleString()}` : invite.link_lifetime === 'one_time' ? 'Single use · no time limit' : 'This link does not expire'}</p></div>
            <button type="button" className={primaryButton} disabled={inviteLoading} onClick={() => void acceptInvite()}><Check size={14} /> Join community</button>
          </div> : null}
        {inviteError ? <p role="alert" className="mt-3 text-sm text-rose-200">{inviteError}</p> : null}
      </Modal> : null}
    </div>
  )
}

function CommunityCard({ community, index, onCopy }: { community: Community; index: number; onCopy: () => void }) {
  const isMember = community.viewer_is_member
  const gameName = games.find((game) => game.id === community.primary_game)?.name || community.primary_game
  return (
    <article className={`${card} group relative min-w-0 overflow-hidden p-4 transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-accent/30 apx-community-card`} style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}>
      {community.banner_url ? <div className="-mx-4 -mt-4 mb-4 h-24 overflow-hidden bg-background"><img className="h-full w-full object-cover" src={community.banner_url} alt="" /></div>
        : <div aria-hidden="true" className="-mx-4 -mt-4 mb-4 h-16 border-b border-line bg-gradient-to-r from-accent/10 via-card to-background" />}
      <div className="flex items-start gap-3">
        {community.icon_url ? <img className="size-12 shrink-0 rounded-xl border border-line object-cover" src={community.icon_url} alt="" />
          : <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-background text-accent-soft"><UsersRound size={20} /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><h2 className="truncate text-base font-semibold text-ink">{community.name}</h2>{community.visibility === 'private' ? <LockKeyhole size={13} className="shrink-0 text-muted" aria-label="Private" /> : null}</div>
          <p className="truncate text-xs text-muted">apx.gg/c/{community.handle}</p>
        </div>
        <button type="button" className={`${quietButton} -mr-2 -mt-2`} title="Copy community link" aria-label={`Copy ${community.name} community link`} onClick={onCopy}><Copy size={14} /></button>
      </div>
      <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-5 text-muted">{community.description || 'A community space built by its members.'}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="rounded-full border border-line px-2 py-1 text-[10px] capitalize text-muted">{community.kind.replaceAll('_', ' ')}</span>
        {gameName ? <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-1 text-[10px] text-muted"><Gamepad2 size={11} />{gameName}</span> : null}
        <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-1 text-[10px] text-muted"><UsersRound size={11} />{community.member_count.toLocaleString()} {community.member_count === 1 ? 'member' : 'members'}</span>
        {community.visibility === 'restricted' ? <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/20 px-2 py-1 text-[10px] text-amber-100/80"><ShieldCheck size={11} />Approval</span> : null}
      </div>
      {community.tags.length ? <div className="mt-3 flex flex-wrap gap-1.5">{community.tags.slice(0, 4).map((tag) => <span key={tag} className="rounded bg-white/[.035] px-2 py-1 text-[10px] text-muted">{tag}</span>)}</div> : null}
      <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
        <span className="text-[10px] text-muted">{new Date(community.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>
        <Link className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-soft transition-colors hover:text-ink" to={`/communities/${community.handle}`}>
          {isMember ? 'Open community' : 'Preview'} <ChevronRight size={14} />
        </Link>
      </div>
    </article>
  )
}

function CreateCommunityModal({ onClose, onCreated }: { onClose: () => void; onCreated: (handle: string) => void }) {
  const [kind, setKind] = useState<CommunityKind>('competitive')
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [handleTouched, setHandleTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function updateName(value: string) {
    setName(value)
    if (!handleTouched) setHandle(value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const tags = String(data.get('tags') || '').split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean).slice(0, 10)
    setBusy(true)
    setError(null)
    try {
      await createCommunity({
        name: name.trim(), handle: handle.trim().toLowerCase(), description: String(data.get('description') || '').trim(),
        kind, visibility: String(data.get('visibility')) as CommunityVisibility, primaryGame: String(data.get('game') || ''),
        language: String(data.get('language') || 'en').trim(), region: String(data.get('region') || '').trim(),
        guidelines: String(data.get('guidelines') || '').trim(), tags,
      })
      onCreated(handle.trim().toLowerCase())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your community could not be created.')
      setBusy(false)
    }
  }

  return <Modal title="Create a community" onClose={onClose} panelClassName="max-w-2xl">
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      <div className="rounded-xl border border-accent/15 bg-accent/[.04] p-3"><p className="text-sm font-medium text-ink">Start with a useful structure</p><p className="mt-1 text-xs leading-5 text-muted">Your community starts with a main conversation and an announcement channel. You can add or rename channels as it grows.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs text-muted">Community name<input className={field} required minLength={2} maxLength={48} value={name} onChange={(event) => updateName(event.target.value)} placeholder="Northstar Gaming" /></label>
        <label className="space-y-1 text-xs text-muted">Unique handle<div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">/c/</span><input className={`${field} pl-10`} required minLength={3} maxLength={32} pattern="[a-z0-9][a-z0-9-]{2,31}" value={handle} onChange={(event) => { setHandleTouched(true); setHandle(event.target.value.toLowerCase()) }} placeholder="northstar" /></div></label>
      </div>
      <label className="block space-y-1 text-xs text-muted">What is this community for?<textarea name="description" className={`${field} min-h-20 resize-y`} maxLength={500} placeholder="Tell players what they can do here." /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs text-muted">Starter template<select className={field} value={kind} onChange={(event) => setKind(event.target.value as CommunityKind)}>{templates.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select><span className="block text-[10px] leading-4 text-muted">{templates.find((item) => item.id === kind)?.description}</span></label>
        <label className="space-y-1 text-xs text-muted">Access<select className={field} name="visibility" defaultValue={kind === 'friends' ? 'private' : 'public'}><option value="public">Public · anyone can join</option><option value="restricted">Restricted · request approval</option><option value="private">Private · invite only</option></select><span className="block text-[10px] leading-4 text-muted">Access rules are enforced by the APX database.</span></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-xs text-muted">Primary game<select className={field} name="game" defaultValue=""><option value="">No primary game</option>{commonGames.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}</select></label>
        <label className="space-y-1 text-xs text-muted">Language<input className={field} name="language" maxLength={12} defaultValue="en" placeholder="en" /></label>
        <label className="space-y-1 text-xs text-muted">Region (optional)<input className={field} name="region" maxLength={80} placeholder="North America" /></label>
      </div>
      <label className="block space-y-1 text-xs text-muted">Tags, separated by commas<input className={field} name="tags" maxLength={300} placeholder="ranked, coaching, siege" /><span className="block text-[10px] text-muted">Up to 10 tags help players find the right space.</span></label>
      <label className="block space-y-1 text-xs text-muted">Community guidelines<textarea name="guidelines" className={`${field} min-h-20 resize-y`} maxLength={6000} placeholder="Share the expectations that help your members feel welcome." /></label>
      {error ? <p role="alert" className="text-sm text-rose-200">{error}</p> : null}
      <div className="flex justify-end gap-2 border-t border-line pt-3"><button type="button" className={secondaryButton} onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className={primaryButton} disabled={busy || !name.trim() || !handle.trim()}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}{busy ? 'Creating…' : 'Create community'}</button></div>
    </form>
  </Modal>
}

function CommunitySpace({ handle, channelId }: { handle: string; channelId: string | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [community, setCommunity] = useState<Community | null>(null)
  const [joinedCommunities, setJoinedCommunities] = useState<Community[]>([])
  const [categories, setCategories] = useState<CommunityCategory[]>([])
  const [channels, setChannels] = useState<CommunityChannel[]>([])
  const [messages, setMessages] = useState<CommunityMessage[]>([])
  const [voiceRoster, setVoiceRoster] = useState<VoiceRosterMember[]>([])
  const [voiceConnected, setVoiceConnected] = useState(false)
  const [members, setMembers] = useState<CommunityMember[]>([])
  const [requests, setRequests] = useState<CommunityJoinRequest[]>([])
  const [shareLinks, setShareLinks] = useState<CommunityShareLink[]>([])
  const [shareLinksLoading, setShareLinksLoading] = useState(false)
  const [shareLinkLifetime, setShareLinkLifetime] = useState<CommunityShareLinkLifetime>('six_hours')
  const [shareLinksCheckedAt, setShareLinksCheckedAt] = useState(() => Date.now())
  const [activeView, setActiveView] = useState<'conversation' | 'members' | 'requests' | 'events' | 'lfg'>(() => searchParams.get('requests') === '1' ? 'requests' : 'conversation')
  const [loading, setLoading] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [composerError, setComposerError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'channel' | 'invite' | 'report' | 'moderate' | null>(null)
  const [targetMessage, setTargetMessage] = useState<CommunityMessage | null>(null)
  const [requestNote, setRequestNote] = useState('')
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [assetBusy, setAssetBusy] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const selectedChannel = channels.find((channel) => channel.id === channelId) ?? channels[0] ?? null
  const isManager = community?.viewer_role === 'owner' || community?.viewer_role === 'admin'
  const isModerator = isManager || community?.viewer_role === 'moderator'
  const isMember = Boolean(community?.viewer_is_member)
  const canWrite = Boolean(isMember && selectedChannel && (selectedChannel.channel_type === 'text' || isManager))
  const kindInfo = templates.find((template) => template.id === community?.kind)
  const voiceMembers: VoiceMember[] = members.flatMap((member) => member.profile ? [{
    id: member.user_id,
    username: member.profile.username,
    display_name: member.profile.display_name,
    avatar_url: member.profile.avatar_url,
  }] : [])
  const currentVoiceMember = voiceMembers.find((member) => member.id === user?.id)
    ?? { id: user?.id ?? '', username: '', display_name: 'You' }

  useEffect(() => {
    let active = true
    if (!user) { setJoinedCommunities([]); return }
    void listCommunities({ scope: 'joined', limit: 100, offset: 0 })
      .then((rows) => { if (active) setJoinedCommunities(rows) })
      .catch(() => { if (active) setJoinedCommunities([]) })
    return () => { active = false }
  }, [user?.id])

  const reloadCommunity = useCallback(async () => {
    if (!handle) return
    setError(null)
    try {
      const result = await getCommunity(handle)
      setCommunity(result)
      if (!result) { setChannels([]); setMessages([]); setMembers([]); return }
      const [nextChannels, nextCategories, nextMembers, nextRequests] = await Promise.all([
        loadCommunityChannels(result.id),
        loadCommunityCategories(result.id),
        result.viewer_is_member ? loadCommunityMembers(result.id) : Promise.resolve([]),
        result.viewer_role === 'owner' || result.viewer_role === 'admin' ? loadCommunityRequests(result.id) : Promise.resolve([]),
      ])
      setChannels(nextChannels)
      setCategories(nextCategories)
      setMembers(nextMembers)
      setRequests(nextRequests)
      if (channelId && !nextChannels.some((channel) => channel.id === channelId)) navigate(`/communities/${result.handle}`, { replace: true })
      if (nextChannels.length && !channelId) navigate(`/communities/${result.handle}/channels/${nextChannels[0].id}`, { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This community could not be loaded.')
      setCommunity(null)
    } finally { setLoading(false) }
  }, [channelId, handle, navigate])

  useEffect(() => { setLoading(true); void reloadCommunity() }, [reloadCommunity])

  const refreshMessages = useCallback(async (quiet = false) => {
    if (!selectedChannel || selectedChannel.channel_type === 'voice') { setMessages([]); return }
    if (!quiet) setLoadingMessages(true)
    try { setMessages(await loadCommunityMessages(selectedChannel.id)) }
    catch (cause) { setComposerError(cause instanceof Error ? cause.message : 'Messages could not be loaded.') }
    finally { setLoadingMessages(false); setRefreshing(false) }
  }, [selectedChannel])

  useEffect(() => { void refreshMessages() }, [refreshMessages])
  useEffect(() => {
    if (!selectedChannel || selectedChannel.channel_type === 'voice' || !isMember) return
    return subscribeToCommunityMessages(selectedChannel.id, () => {
      setRefreshing(true)
      void refreshMessages(true)
    })
  }, [isMember, refreshMessages, selectedChannel])

  useEffect(() => {
    const inviteToken = searchParams.get('invite')
    if (!inviteToken || isMember) return
    let active = true
    setBusy(true)
    void getCommunityInviteByToken(inviteToken)
      .then(async (invite) => {
        if (!active || !invite) return
        await acceptCommunityInvite(invite.token)
        navigate(`/communities/${invite.community_handle}`, { replace: true })
      }).catch((cause) => {
        if (active) setActionNotice(cause instanceof Error ? cause.message : 'This invitation could not be accepted.')
      }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [isMember, navigate, searchParams])

  async function join() {
    if (!community) return
    setBusy(true); setError(null)
    try {
      const result = await requestCommunityMembership(community.id, requestNote)
      if (result === 'joined') {
        setActionNotice('You joined the community.')
        await reloadCommunity()
      } else {
        setActionNotice('Your request is with the community team.')
        setCommunity((current) => current ? { ...current, viewer_request_status: 'pending' } : current)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not join this community.') }
    finally { setBusy(false) }
  }

  async function leave() {
    if (!community || !window.confirm(`Leave ${community.name}? You can rejoin if it is public.`)) return
    setBusy(true)
    try { await leaveCommunity(community.id); await reloadCommunity(); setActionNotice('You left the community.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not leave this community.') }
    finally { setBusy(false) }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!community || !selectedChannel || !user || !message.trim()) return
    setBusy(true); setComposerError(null)
    try {
      await sendCommunityMessage(community.id, selectedChannel.id, user.id, message)
      setMessage('')
      await refreshMessages(true)
    } catch (cause) { setComposerError(cause instanceof Error ? cause.message : 'Message could not be sent.') }
    finally { setBusy(false) }
  }

  async function createChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!community) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const id = await createCommunityChannel(community.id, String(data.get('name')), String(data.get('description') || ''), String(data.get('type')) as CommunityChannelType)
      const next = await loadCommunityChannels(community.id)
      setChannels(next); setDialog(null); navigate(`/communities/${community.handle}/channels/${id}`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Channel could not be created.') }
    finally { setBusy(false) }
  }

  async function openInviteDialog() {
    if (!community || !isManager) return
    setDialog('invite')
    setError(null)
    setActionNotice(null)
    setShareLinksCheckedAt(Date.now())
    setShareLinksLoading(true)
    try { setShareLinks(await loadCommunityShareLinks(community.id)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Share links could not be loaded.') }
    finally { setShareLinksLoading(false) }
  }

  async function copyShareLink(token: string) {
    if (!community) return
    const url = `${window.location.origin}/app/communities/${community.handle}?invite=${encodeURIComponent(token)}`
    try {
      await navigator.clipboard.writeText(url)
      setActionNotice('Community invite link copied.')
      setError(null)
    } catch {
      setError('Clipboard access is unavailable. The full link is shown below so you can copy it manually.')
    }
  }

  async function revokeShareLink(link: CommunityShareLink) {
    if (!community || !window.confirm('Revoke this link? Anyone who has it will no longer be able to join with it.')) return
    setBusy(true)
    setError(null)
    try {
      await revokeCommunityShareLink(link.id)
      setShareLinksCheckedAt(Date.now())
      setShareLinks(await loadCommunityShareLinks(community.id))
      setActionNotice('Community share link revoked.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Share link could not be revoked.') }
    finally { setBusy(false) }
  }

  async function invitePlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!community) return
    const form = event.currentTarget
    const data = new FormData(form)
    const username = String(data.get('username') || '').trim().replace(/^@/, '')
    setBusy(true); setError(null)
    try {
      const token = username
        ? await createCommunityInvite(community.id, username)
        : await createCommunityShareLink(community.id, shareLinkLifetime)
      if (!username) {
        setShareLinksCheckedAt(Date.now())
        try { setShareLinks(await loadCommunityShareLinks(community.id)) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'The link was created, but the share-link list could not be refreshed.') }
      }
      form.reset()
      await copyShareLink(token)
      if (username) setActionNotice(`Invite link copied for @${username}.`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invite could not be created.') }
    finally { setBusy(false) }
  }

  async function resolveRequest(request: CommunityJoinRequest, approved: boolean) {
    setBusy(true)
    try { await decideCommunityRequest(request.id, approved); setRequests((current) => current.filter((item) => item.id !== request.id)); setActionNotice(approved ? 'Player approved.' : 'Request declined.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Request could not be reviewed.') }
    finally { setBusy(false) }
  }

  async function submitMessageReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!targetMessage) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try { await reportCommunityMessage(targetMessage.id, String(data.get('reason') || '')); setDialog(null); setActionNotice('Report sent to community moderators.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Report could not be submitted.') }
    finally { setBusy(false) }
  }

  async function submitModeration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!targetMessage) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try { await moderateCommunityMessage(targetMessage.id, String(data.get('reason') || '')); setDialog(null); setTargetMessage(null); await refreshMessages(true); setActionNotice('Message removed and recorded in the community audit log.') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Message could not be removed.') }
    finally { setBusy(false) }
  }

  async function uploadAsset(form: HTMLFormElement, type: 'icon' | 'banner') {
    if (!community) return
    const file = (new FormData(form).get('image')) as File | null
    if (!file || file.size === 0) return
    setAssetBusy(true); setError(null)
    try { await uploadCommunityAsset(community.id, type, file); await reloadCommunity(); setActionNotice(`${type === 'icon' ? 'Community icon' : 'Banner'} updated.`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Image could not be saved.') }
    finally { setAssetBusy(false) }
  }

  if (loading) return <div className="mx-auto max-w-6xl space-y-4"><div className="h-7 w-40 animate-pulse rounded bg-white/[.06]"/><div className="h-36 animate-pulse rounded-2xl bg-white/[.05]"/><div className="h-[min(55vh,520px)] animate-pulse rounded-xl bg-white/[.04]"/></div>
  if (!community) return <div className="mx-auto max-w-4xl space-y-4"><Link to="/communities" className={`${quietButton} -ml-2`}><ArrowLeft size={15} /> Communities</Link>{error ? <p role="alert" className="rounded-lg border border-rose-400/25 p-4 text-sm text-rose-200">{error}</p> : <div className={`${card} px-6 py-14 text-center`}><h1 className="text-xl font-semibold text-ink">Community unavailable</h1><p className="mt-2 text-sm text-muted">This community may be private, archived, or no longer available to your account.</p><Link className={`${secondaryButton} mt-5`} to="/communities">Back to Communities</Link></div>}</div>

  const countLabel = `${community.member_count.toLocaleString()} ${community.member_count === 1 ? 'member' : 'members'}`

  return (
    <div className={`${isMember ? 'flex h-full min-h-0 flex-col gap-3 overflow-hidden' : 'mx-auto max-w-6xl space-y-4'} apx-communities-enter`}>
      <div className={`flex flex-wrap items-center justify-between gap-3 ${isMember ? 'shrink-0 rounded-xl border border-line bg-card px-3 py-2.5 sm:px-4' : ''}`}>
        {isMember ? <div className="flex min-w-0 items-center gap-3">
          {community.icon_url ? <img className="size-10 shrink-0 rounded-xl border border-line object-cover" src={community.icon_url} alt="" /> : <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-background text-accent-soft"><UsersRound size={19} /></span>}
          <div className="min-w-0"><div className="flex items-center gap-2"><h1 className="truncate text-base font-semibold text-ink">{community.name}</h1><VisibilityBadge visibility={community.visibility} /></div><p className="truncate text-[10px] text-muted">/c/{community.handle} · {countLabel}{community.primary_game ? ` · ${games.find((item) => item.id === community.primary_game)?.name ?? community.primary_game}` : ''}</p></div>
        </div> : <Link to="/communities" className={`${quietButton} -ml-2`}><ArrowLeft size={15} /> All communities</Link>}
        <div className="flex flex-wrap items-center gap-1.5">
          {isManager ? <button type="button" className={secondaryButton} onClick={() => void openInviteDialog()}><UserPlus size={14} /> Invite</button> : null}
          {isManager ? <button type="button" className={secondaryButton} onClick={() => setDialog('channel')}><Plus size={14} /> New channel</button> : null}
          {isManager ? <button type="button" className={`${activeView === 'requests' ? 'border-accent/30 text-accent-soft' : ''} ${secondaryButton}`} onClick={() => setActiveView((value) => value === 'requests' ? 'conversation' : 'requests')}>Requests {requests.length ? <span className="rounded-full bg-accent/20 px-1.5 py-0.5 text-[10px]">{requests.length}</span> : null}</button> : null}
          {isMember ? <button type="button" className={activeView === 'events' ? `${secondaryButton} border-accent/30 text-accent-soft` : secondaryButton} onClick={() => setActiveView((value) => value === 'events' ? 'conversation' : 'events')}><CalendarDays size={14} /> Events</button> : null}
          {isMember ? <button type="button" className={activeView === 'lfg' ? `${secondaryButton} border-accent/30 text-accent-soft` : secondaryButton} onClick={() => setActiveView((value) => value === 'lfg' ? 'conversation' : 'lfg')}><Gamepad2 size={14} /> LFG</button> : null}
          {isMember ? <button type="button" className={activeView === 'members' ? `${secondaryButton} border-accent/30 text-accent-soft` : secondaryButton} onClick={() => setActiveView((value) => value === 'members' ? 'conversation' : 'members')}><UsersRound size={14} /> Members</button> : null}
          {isMember && community.viewer_role !== 'owner' ? <button type="button" className={secondaryButton} onClick={() => void leave()} disabled={busy}><X size={14} /> Leave</button> : null}
        </div>
      </div>

      {!isMember ? <section className={`${card} relative overflow-hidden`}>
        {community.banner_url ? <div className="h-36 overflow-hidden bg-background sm:h-48"><img className="h-full w-full object-cover" src={community.banner_url} alt="" /></div>
          : <div aria-hidden="true" className="h-24 bg-gradient-to-r from-accent/15 via-card to-background sm:h-32" />}
        <div className="relative flex flex-wrap items-end gap-4 px-4 pb-4 sm:px-6">
          {community.icon_url ? <img className="-mt-12 size-20 rounded-2xl border-4 border-card bg-background object-cover sm:size-24" src={community.icon_url} alt="" />
            : <div className="-mt-12 grid size-20 place-items-center rounded-2xl border-4 border-card bg-background text-accent-soft sm:size-24"><UsersRound size={28} /></div>}
          <div className="min-w-0 flex-1 pb-1"><div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight text-ink">{community.name}</h1><VisibilityBadge visibility={community.visibility} /></div><p className="mt-1 text-xs text-muted">/c/{community.handle} · {countLabel}{community.primary_game ? ` · ${games.find((item) => item.id === community.primary_game)?.name ?? community.primary_game}` : ''}</p></div>
          {isManager ? <div className="flex flex-wrap gap-2 pb-1">
            <form onSubmit={(event) => { event.preventDefault(); void uploadAsset(event.currentTarget, 'icon') }}><label className={`${secondaryButton} cursor-pointer`}>{assetBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} Update icon<input className="sr-only" name="image" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { if (event.currentTarget.form) void uploadAsset(event.currentTarget.form, 'icon') }} /></label></form>
            <form onSubmit={(event) => { event.preventDefault(); void uploadAsset(event.currentTarget, 'banner') }}><label className={`${secondaryButton} cursor-pointer`}>{assetBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} Update banner<input className="sr-only" name="image" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { if (event.currentTarget.form) void uploadAsset(event.currentTarget.form, 'banner') }} /></label></form>
          </div> : null}
        </div>
        {community.description ? <p className="px-4 pb-4 text-sm leading-6 text-muted sm:px-6">{community.description}</p> : null}
        <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3 sm:px-6">
          <span className="rounded-full border border-line px-2.5 py-1 text-[10px] capitalize text-muted">{kindInfo?.label ?? community.kind}</span>
          {community.language ? <span className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[10px] text-muted"><Globe2 size={11} />{community.language}</span> : null}
          {community.region ? <span className="rounded-full border border-line px-2.5 py-1 text-[10px] text-muted">{community.region}</span> : null}
          {community.tags.map((tag) => <span key={tag} className="rounded-full border border-line px-2.5 py-1 text-[10px] text-muted">{tag}</span>)}
        </div>
      </section> : null}

      {error ? <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-400/[.05] px-3 py-2 text-sm text-rose-200">{error}</p> : null}
      {actionNotice ? <p role="status" className="rounded-lg border border-emerald-400/20 bg-emerald-400/[.04] px-3 py-2 text-sm text-emerald-200">{actionNotice}</p> : null}

      {!isMember ? <section className={`${card} grid gap-5 p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-6`}>
        <div><p className="text-[10px] font-semibold tracking-[.16em] text-accent-soft">COMMUNITY PREVIEW</p><h2 className="mt-2 text-lg font-semibold text-ink">{community.visibility === 'private' ? 'This community is invite only.' : 'See if this space fits you.'}</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted">{community.visibility === 'restricted' ? 'Membership requests are reviewed by community staff.' : community.visibility === 'private' ? 'Ask a member to share an invite link with you.' : 'Join the conversation and build something with the people here.'}</p>
          {community.guidelines ? <details className="mt-3 max-w-2xl rounded-lg border border-line p-3"><summary className="cursor-pointer text-xs font-medium text-ink">Read community guidelines</summary><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">{community.guidelines}</p></details> : null}</div>
        {community.visibility !== 'private' ? <div className="flex flex-col gap-2 sm:min-w-48">{community.visibility === 'restricted' && community.viewer_request_status === 'pending'
          ? <span className="inline-flex items-center justify-center gap-2 rounded-full border border-amber-300/20 px-4 py-2 text-xs text-amber-100"><Clock3 size={14} /> Request pending</span>
          : <><textarea className={`${field} min-h-16 resize-y text-xs sm:w-60`} value={requestNote} onChange={(event) => setRequestNote(event.target.value)} maxLength={500} placeholder={community.visibility === 'restricted' ? 'Add a short note (optional)' : 'Introduce yourself (optional)'} />
            <button type="button" className={primaryButton} onClick={() => void join()} disabled={busy}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <UsersRound size={14} />}{community.visibility === 'restricted' ? 'Request to join' : 'Join community'}</button></>}</div> : null}
      </section> : null}

      {isMember ? <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-xl border border-line bg-card xl:grid-cols-[216px_minmax(0,1fr)] 2xl:grid-cols-[56px_216px_minmax(0,1fr)_216px]">
        <aside className="hidden min-h-0 flex-col items-center gap-2 border-r border-line bg-background/45 py-3 2xl:flex" aria-label="Your communities">
          <Link to="/communities" title="Discover communities" aria-label="Discover communities" className="grid size-10 place-items-center rounded-2xl border border-line bg-card text-muted transition hover:rounded-xl hover:border-accent/35 hover:text-ink"><Compass size={17} /></Link>
          <div className="my-1 h-px w-7 bg-line" />
          <nav className="flex min-h-0 flex-col items-center gap-2 overflow-y-auto" aria-label="Joined communities">
            {(joinedCommunities.some((item) => item.id === community.id) ? joinedCommunities : [community, ...joinedCommunities]).map((item) => {
              const active = item.id === community.id
              return <Link key={item.id} to={`/communities/${item.handle}`} title={item.name} aria-label={item.name} aria-current={active ? 'page' : undefined} className={`grid size-10 shrink-0 place-items-center overflow-hidden rounded-2xl border transition-[border-radius,background-color,border-color] hover:rounded-xl ${active ? 'border-accent/45 bg-accent/10 text-accent-soft' : 'border-line bg-card text-muted hover:border-accent/25 hover:text-ink'}`}>
                {item.icon_url ? <img src={item.icon_url} alt="" className="h-full w-full object-cover" /> : <span className="text-xs font-semibold">{item.name.slice(0, 2).toUpperCase()}</span>}
              </Link>
            })}
          </nav>
          <Link to="/communities" title="Find a community" aria-label="Find a community" className="mt-auto grid size-10 place-items-center rounded-2xl border border-dashed border-line text-muted transition hover:border-accent/35 hover:text-accent-soft"><Plus size={17} /></Link>
        </aside>

        <aside className="hidden min-h-0 flex-col border-r border-line bg-background/25 xl:flex" aria-label="Community channels">
          <div className="border-b border-line p-3"><div className="flex items-center gap-2">{community.icon_url ? <img src={community.icon_url} alt="" className="size-8 rounded-lg object-cover" /> : <span className="grid size-8 place-items-center rounded-lg bg-accent/10 text-accent-soft"><UsersRound size={15} /></span>}<div className="min-w-0"><h2 className="truncate text-xs font-semibold text-ink">{community.name}</h2><p className="truncate text-[10px] text-muted">{community.description || 'Community space'}</p></div></div>
            <div className="mt-3 flex gap-1">{isManager ? <button type="button" className={`${secondaryButton} min-w-0 flex-1 px-2 py-1.5 text-[10px]`} onClick={() => void openInviteDialog()}><UserPlus size={12} /> Invite</button> : null}{isManager ? <button type="button" aria-label="Create channel" title="Create channel" className={`${quietButton} p-1.5`} onClick={() => setDialog('channel')}><Plus size={14} /></button> : null}</div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
            {categories.map((category) => <section key={category.id} className="mb-4">
              <div className="mb-1 flex items-center justify-between px-1"><h3 className="truncate text-[9px] font-semibold tracking-[.16em] text-muted">{category.name.toUpperCase()}</h3>{isManager ? <button type="button" aria-label={`Add channel to ${category.name}`} className={`${quietButton} p-1`} onClick={() => setDialog('channel')}><Plus size={12} /></button> : null}</div>
              <nav className="space-y-0.5">{channels.filter((channel) => channel.category_id === category.id).map((channel) => {
                const active = selectedChannel?.id === channel.id && activeView === 'conversation'
                return <Link key={channel.id} to={`/communities/${community.handle}/channels/${channel.id}`} onClick={() => setActiveView('conversation')} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${active ? 'bg-accent/10 text-ink' : 'text-muted hover:bg-white/[.04] hover:text-ink'}`}>
                  {channel.channel_type === 'announcement' ? <Megaphone size={13} className={active ? 'text-accent-soft' : ''} /> : channel.channel_type === 'voice' ? <Headphones size={13} className={active ? 'text-accent-soft' : ''} /> : <Hash size={13} className={active ? 'text-accent-soft' : ''} />}
                  <span className="min-w-0 flex-1 truncate">{channel.name}</span>
                </Link>
              })}</nav>
            </section>)}
            {channels.filter((channel) => !categories.some((category) => category.id === channel.category_id)).length ? <section className="mb-4"><h3 className="mb-1 px-1 text-[9px] font-semibold tracking-[.16em] text-muted">CHANNELS</h3><nav className="space-y-0.5">{channels.filter((channel) => !categories.some((category) => category.id === channel.category_id)).map((channel) => <Link key={channel.id} to={`/communities/${community.handle}/channels/${channel.id}`} onClick={() => setActiveView('conversation')} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs ${selectedChannel?.id === channel.id && activeView === 'conversation' ? 'bg-accent/10 text-ink' : 'text-muted hover:bg-white/[.04] hover:text-ink'}`}><Hash size={13} /><span className="truncate">{channel.name}</span></Link>)}</nav></section> : null}
            {channels.length === 0 ? <p className="px-2 py-4 text-xs text-muted">No active channels.</p> : null}
            {community.guidelines ? <details className="mt-4 border-t border-line pt-3"><summary className="cursor-pointer px-1 text-xs font-medium text-muted">Guidelines</summary><p className="mt-2 whitespace-pre-wrap px-1 text-[10px] leading-5 text-muted">{community.guidelines}</p></details> : null}
          </div>
          <div className="border-t border-line px-3 py-2.5"><p className="text-[9px] text-muted">You’re here as</p><p className="mt-1 inline-flex items-center gap-1.5 text-[10px] capitalize text-ink">{community.viewer_role === 'owner' ? <ShieldCheck size={12} className="text-accent-soft" /> : community.viewer_role === 'admin' || community.viewer_role === 'moderator' ? <Shield size={12} className="text-accent-soft" /> : <UsersRound size={12} />}{community.viewer_role}</p></div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden" aria-label="Community content">
          <nav className="flex gap-1 overflow-x-auto border-b border-line px-2 py-2 xl:hidden" aria-label="Community channels">{channels.map((channel) => <Link key={channel.id} to={`/communities/${community.handle}/channels/${channel.id}`} onClick={() => setActiveView('conversation')} className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] ${selectedChannel?.id === channel.id && activeView === 'conversation' ? 'border-accent/35 bg-accent/10 text-ink' : 'border-line text-muted'}`}>{channel.channel_type === 'voice' ? <Headphones size={11} className="mr-1 inline" /> : <Hash size={11} className="mr-1 inline" />}{channel.name}</Link>)}</nav>
          {activeView === 'events' ? <EventsPanel community={community} viewerId={user?.id ?? ''} isManager={isManager} onError={setError} onNotice={setActionNotice} />
            : activeView === 'lfg' ? <CommunityLfgPanel community={community} members={members} viewerId={user?.id ?? ''} isManager={isManager} onError={setError} onNotice={setActionNotice} />
            : activeView === 'members' ? <MemberPanel community={community} members={members} isOwner={community.viewer_role === 'owner'} busy={busy} onRoleChange={async (member, role) => { setBusy(true); try { await updateCommunityMemberRole(community.id, member.user_id, role); setMembers(await loadCommunityMembers(community.id)) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Member role could not be updated.') } finally { setBusy(false) } }} />
            : activeView === 'requests' && isManager ? <RequestPanel requests={requests} busy={busy} onResolve={(request, approved) => void resolveRequest(request, approved)} />
            : activeView === 'conversation' && selectedChannel?.channel_type === 'voice' ? <div className="grid flex-1 place-items-center p-6 text-center">
              <div className="max-w-md"><span className="mx-auto grid size-14 place-items-center rounded-2xl border border-accent/25 bg-accent/[.06] text-accent-soft"><Headphones size={24} /></span><p className="mt-4 text-[10px] font-semibold tracking-[.18em] text-accent-soft">COMMUNITY VOICE</p><h2 className="mt-2 text-xl font-semibold text-ink">{selectedChannel.name}</h2><p className="mt-2 text-sm leading-6 text-muted">Join the live conversation with current members of {community.name}. Your microphone stays off until you join.</p>
                <div className="mt-5 rounded-xl border border-line bg-background/60 p-4 text-left"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-ink">In voice</p><span className="text-[10px] text-muted">{voiceRoster.length} {voiceRoster.length === 1 ? 'member' : 'members'} · {voiceConnected ? 'connected' : 'not connected'}</span></div>{voiceRoster.length ? <div className="mt-3 flex flex-wrap gap-2">{voiceRoster.map((member) => <span key={member.id} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-1 text-[10px] text-ink"><Avatar size="xs" initials={member.display_name.slice(0, 2).toUpperCase()} avatarUrl={member.avatar_url} apxFallback={Boolean(member.avatar_url)} />{member.display_name}</span>)}</div> : <p className="mt-2 text-[10px] text-muted">No one is in this voice channel yet.</p>}</div>
              </div>
            </div>
            : <>
              <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-2">{selectedChannel?.channel_type === 'announcement' ? <Megaphone size={16} className="shrink-0 text-accent-soft" /> : selectedChannel?.channel_type === 'voice' ? <Headphones size={16} className="shrink-0 text-accent-soft" /> : <Hash size={16} className="shrink-0 text-accent-soft" />}<div className="min-w-0"><h2 className="truncate text-sm font-semibold text-ink">{selectedChannel?.name ?? 'Community'}</h2><p className="truncate text-xs text-muted">{selectedChannel?.description || community.name}</p></div></div>
                <button type="button" aria-label="Refresh conversation" className={`${quietButton} shrink-0 p-2`} onClick={() => { setRefreshing(true); void refreshMessages() }} disabled={refreshing}><span className={refreshing ? 'animate-spin' : ''}>↻</span></button>
              </header>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
                {loadingMessages ? <MessageSkeleton /> : messages.length ? messages.map((item) => <MessageRow key={item.id} message={item} isModerator={isModerator} onReport={() => { setTargetMessage(item); setDialog('report') }} onRemove={() => { setTargetMessage(item); setDialog('moderate') }} />)
                  : <div className="grid min-h-52 place-content-center text-center"><span className="mx-auto grid size-10 place-items-center rounded-xl border border-line bg-background text-accent-soft"><MessageSquare size={18} /></span><p className="mt-3 text-sm font-medium text-ink">The conversation starts here.</p><p className="mt-1 max-w-sm text-xs leading-5 text-muted">Share a useful thought, welcome a new member, or get a game session going.</p></div>}
              </div>
              {canWrite ? <form onSubmit={(event) => void sendMessage(event)} className="border-t border-line p-3 sm:p-4">
                <div className="flex items-end gap-2"><textarea className={`${field} min-h-11 max-h-36 resize-y`} value={message} maxLength={4000} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} placeholder={`Message #${selectedChannel?.name ?? 'community'}`} aria-label="Community message" />
                  <button type="submit" className={`${primaryButton} h-11 w-11 shrink-0 px-0`} disabled={busy || !message.trim()} aria-label="Send message">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={15} />}</button></div>
                {composerError ? <p role="alert" className="mt-2 text-xs text-rose-200">{composerError}</p> : <p className="mt-1.5 px-1 text-[10px] text-muted">Enter to send · Shift+Enter for a new line</p>}
              </form> : <div className="border-t border-line px-4 py-3 text-xs text-muted">{selectedChannel?.channel_type === 'announcement' ? 'Only community owners and admins can publish announcements.' : 'Join the community to take part in this conversation.'}</div>}
            </>}
          {selectedChannel?.channel_type === 'voice' ? <Suspense fallback={<div className="border-t border-line px-4 py-3 text-xs text-muted">Loading voice controls…</div>}>
            <DirectVoiceControl
              key={selectedChannel.id}
              communityChannelId={selectedChannel.id}
              channelName={`${community.name} · ${selectedChannel.name}`}
              currentUser={currentVoiceMember}
              members={voiceMembers}
              screenShareAllowed
              onConnectedChange={setVoiceConnected}
              onRosterChange={setVoiceRoster}
            />
          </Suspense> : null}
        </section>
        <aside className="hidden min-h-0 flex-col border-l border-line bg-background/25 2xl:flex" aria-label="Community members">
          <header className="border-b border-line p-3"><div className="flex items-center justify-between"><h2 className="text-xs font-semibold text-ink">Members</h2><span className="text-[10px] text-muted">{members.length}</span></div>
            <label className="relative mt-3 block"><Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" /><input className={`${field} h-8 py-1 pl-8 text-[10px]`} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Find a member" aria-label="Search community members" /></label>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
            {(['owner', 'admin', 'moderator', 'member'] as const).map((role) => {
              const matching = members.filter((member) => {
                if (member.role !== role) return false
                const query = memberSearch.trim().replace(/^@/, '').toLocaleLowerCase()
                return !query || `${member.profile?.display_name ?? ''} ${member.profile?.username ?? ''}`.toLocaleLowerCase().includes(query)
              })
              return matching.length ? <section key={role}>
                <h3 className="mb-1 px-1 text-[9px] font-semibold tracking-[.15em] text-muted">{role === 'owner' ? 'OWNER' : role === 'admin' ? 'ADMINS' : role === 'moderator' ? 'MODERATORS' : 'MEMBERS'} · {matching.length}</h3>
                <div className="space-y-0.5">{matching.map((member) => {
                  const name = member.profile?.display_name || 'APX player'
                  const content = <><Avatar size="xs" initials={name.slice(0, 2).toUpperCase()} avatarUrl={member.profile?.avatar_url} apxFallback={Boolean(member.profile)} /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] text-ink">{name}</span><span className="block truncate text-[9px] text-muted">@{member.profile?.username ?? 'player'}</span></span></>
                  return member.profile?.username
                    ? <Link key={member.user_id} to={`/players/${encodeURIComponent(member.profile.username)}`} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-white/[.04]">{content}</Link>
                    : <div key={member.user_id} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5">{content}</div>
                })}</div>
              </section> : null
            })}
            {members.length === 0 ? <p className="px-1 py-4 text-[10px] leading-5 text-muted">Member profiles are not available.</p> : null}
            {members.length > 0 && !members.some((member) => `${member.profile?.display_name ?? ''} ${member.profile?.username ?? ''}`.toLocaleLowerCase().includes(memberSearch.trim().replace(/^@/, '').toLocaleLowerCase())) ? <p className="px-1 py-4 text-[10px] text-muted">No matching members.</p> : null}
          </div>
        </aside>
      </div> : null}

      {dialog === 'channel' ? <Modal title="Create channel" onClose={() => setDialog(null)}>
        <form className="space-y-3" onSubmit={(event) => void createChannel(event)}><p className="text-xs leading-5 text-muted">Create a text, announcement, or live voice channel for your community.</p><label className="block space-y-1 text-xs text-muted">Channel name<input className={field} name="name" required minLength={2} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9 -]{1,31}" placeholder="strategy" /></label><label className="block space-y-1 text-xs text-muted">Description<input className={field} name="description" maxLength={240} placeholder="Plans, tips, and callouts" /></label><label className="block space-y-1 text-xs text-muted">Channel type<select className={field} name="type"><option value="text">Text conversation</option><option value="announcement">Announcements · staff post only</option><option value="voice">Voice chat · members can join live</option></select></label>{error ? <p role="alert" className="text-xs text-rose-200">{error}</p> : null}<div className="flex justify-end gap-2 pt-2"><button type="button" className={secondaryButton} onClick={() => setDialog(null)}>Cancel</button><button type="submit" className={primaryButton} disabled={busy}>{busy ? 'Creating…' : 'Create channel'}</button></div></form>
      </Modal> : null}
      {dialog === 'invite' ? <Modal title="Invite and share" onClose={() => setDialog(null)} panelClassName="max-w-xl">
        <div className="space-y-5">
          <form className="space-y-3" onSubmit={(event) => void invitePlayer(event)}>
            <p className="text-sm leading-6 text-muted">Send an APX player a private invitation, or create a share link that anyone can use to join.</p>
            <label className="block space-y-1 text-xs text-muted">APX username (optional)<input className={field} name="username" minLength={3} maxLength={20} pattern="@?[A-Za-z0-9_]{3,20}" placeholder="@player" /><span className="block text-[10px] leading-4 text-muted">Entering a username sends them a seven-day invitation and notification.</span></label>
            <label className="block space-y-1 text-xs text-muted">Share link duration<select className={field} value={shareLinkLifetime} onChange={(event) => setShareLinkLifetime(event.target.value as CommunityShareLinkLifetime)}><option value="permanent">Permanent · stays active until revoked</option><option value="six_hours">6 hours · unlimited joins while active</option><option value="one_time">One use · closes after the first join</option></select></label>
            {error ? <p role="alert" className="text-xs text-rose-200">{error}</p> : null}
            <div className="flex justify-end gap-2 border-b border-line pb-4"><button type="button" className={secondaryButton} onClick={() => setDialog(null)}>Close</button><button type="submit" className={primaryButton} disabled={busy}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Copy size={14} />}{busy ? 'Creating…' : 'Create and copy link'}</button></div>
          </form>
          <section aria-label="Community share links" className="space-y-3">
            <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-ink">Share links</h3><p className="mt-0.5 text-[10px] text-muted">Existing links are only visible to community owners and admins.</p></div><button type="button" className={`${quietButton} px-2 py-1.5 text-xs`} disabled={shareLinksLoading} onClick={() => { if (community) { setShareLinksCheckedAt(Date.now()); setShareLinksLoading(true); void loadCommunityShareLinks(community.id).then(setShareLinks).catch((cause) => setError(cause instanceof Error ? cause.message : 'Share links could not be loaded.')).finally(() => setShareLinksLoading(false)) } }}>{shareLinksLoading ? <LoaderCircle size={13} className="animate-spin" /> : 'Refresh'}</button></div>
            {shareLinksLoading && !shareLinks.length ? <p className="rounded-lg border border-line bg-background/40 px-3 py-4 text-xs text-muted">Loading links…</p> : shareLinks.length ? <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {shareLinks.map((link) => {
                const exhausted = link.max_uses !== null && link.use_count >= link.max_uses
                const expired = link.expires_at !== null && new Date(link.expires_at).getTime() <= shareLinksCheckedAt
                const active = !link.revoked_at && !exhausted && !expired
                const lifetimeLabel = link.link_lifetime === 'six_hours' ? '6 hours' : link.link_lifetime === 'one_time' ? 'One use' : link.link_lifetime === 'seven_days' ? '7 days' : 'Permanent'
                const validityLabel = link.revoked_at ? 'Revoked' : exhausted ? 'Used' : expired ? 'Expired' : link.expires_at ? `Expires ${new Date(link.expires_at).toLocaleString()}` : link.max_uses === null ? 'No expiration' : 'No time limit'
                const url = `${window.location.origin}/app/communities/${community?.handle}?invite=${encodeURIComponent(link.token)}`
                return <div key={link.id} className="rounded-xl border border-line bg-background/45 p-3">
                  <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-ink">{lifetimeLabel}<span className="ml-2 text-[10px] font-normal text-muted">{validityLabel}</span></p><span className="text-[10px] text-muted">{link.use_count}{link.max_uses === null ? ' joins' : ` / ${link.max_uses} uses`}</span></div>
                  <div className="mt-2 flex items-center gap-2"><input className={`${field} min-w-0 py-2 text-[10px]`} value={url} readOnly aria-label={`${lifetimeLabel} community share link`} /><button type="button" className={`${secondaryButton} shrink-0 px-3 py-2`} disabled={!active} onClick={() => void copyShareLink(link.token)} aria-label={`Copy ${lifetimeLabel} share link`}><Copy size={13} /></button><button type="button" className={`${quietButton} shrink-0 px-2 py-2 text-rose-200`} disabled={busy || !active} onClick={() => void revokeShareLink(link)} aria-label={`Revoke ${lifetimeLabel} share link`}>Revoke</button></div>
                </div>
              })}
            </div> : <p className="rounded-lg border border-line bg-background/40 px-3 py-4 text-xs text-muted">No share links are available yet.</p>}
          </section>
        </div>
      </Modal> : null}
      {dialog === 'report' ? <Modal title="Report community message" onClose={() => setDialog(null)}><form className="space-y-3" onSubmit={(event) => void submitMessageReport(event)}><p className="text-sm leading-5 text-muted">Tell the community moderators what needs their attention.</p><label className="block space-y-1 text-xs text-muted">Reason<textarea className={`${field} min-h-24 resize-y`} name="reason" minLength={8} maxLength={1000} required placeholder="Explain the issue" /></label>{error ? <p role="alert" className="text-xs text-rose-200">{error}</p> : null}<div className="flex justify-end gap-2 pt-2"><button type="button" className={secondaryButton} onClick={() => setDialog(null)}>Cancel</button><button type="submit" className={primaryButton} disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button></div></form></Modal> : null}
      {dialog === 'moderate' ? <Modal title="Remove community message" onClose={() => setDialog(null)}><form className="space-y-3" onSubmit={(event) => void submitModeration(event)}><p className="text-sm leading-5 text-muted">This removes the message for members and records the reason in the community audit log.</p><label className="block space-y-1 text-xs text-muted">Moderation reason<textarea className={`${field} min-h-24 resize-y`} name="reason" minLength={3} maxLength={500} required placeholder="Reason for removal" /></label>{error ? <p role="alert" className="text-xs text-rose-200">{error}</p> : null}<div className="flex justify-end gap-2 pt-2"><button type="button" className={secondaryButton} onClick={() => setDialog(null)}>Cancel</button><button type="submit" className="inline-flex items-center gap-2 rounded-full bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600" disabled={busy}>{busy ? 'Removing…' : 'Remove message'}</button></div></form></Modal> : null}
    </div>
  )
}

function EventsPanel({ community, viewerId, isManager, onError, onNotice }: { community: Community; viewerId: string; isManager: boolean; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [events, setEvents] = useState<CommunityEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showForm, setShowForm] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setEvents(await listCommunityEvents(community.id)) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Events could not be loaded.') }
    finally { setLoading(false) }
  }, [community.id, onError])

  useEffect(() => { void refresh() }, [refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true); onError(null)
    try {
      const starts = new Date(String(data.get('starts_at')))
      const ends = new Date(String(data.get('ends_at')))
      await createCommunityEvent(community.id, {
        title: String(data.get('title') || '').trim(), description: String(data.get('description') || '').trim(),
        type: String(data.get('event_type') || 'game_night'), game: String(data.get('game') || ''),
        startsAt: starts.toISOString(), endsAt: ends.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        capacity: String(data.get('capacity') || '') ? Number(data.get('capacity')) : null,
      })
      form.reset(); setShowForm(false); onNotice('Community event scheduled.'); await refresh()
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Event could not be scheduled.') }
    finally { setBusy(false) }
  }

  async function rsvp(item: CommunityEvent) {
    setBusy(true); onError(null)
    try {
      const attending = item.viewer_status !== 'attending' && item.viewer_status !== 'waitlist'
      const result = await rsvpCommunityEvent(item.id, attending)
      onNotice(result === 'attending' ? 'You’re on the attendee list.' : result === 'waitlist' ? 'The event is full; you’re on the waitlist.' : 'Your RSVP was removed.')
      await refresh()
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Your RSVP could not be saved.') }
    finally { setBusy(false) }
  }

  async function cancel(item: CommunityEvent) {
    if (!window.confirm(`Cancel “${item.title}”? Members will no longer be able to RSVP.`)) return
    setBusy(true); onError(null)
    try { await cancelCommunityEvent(item.id); onNotice('Community event cancelled.'); await refresh() }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Event could not be cancelled.') }
    finally { setBusy(false) }
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
      <div><h2 className="text-sm font-semibold text-ink">Community events</h2><p className="mt-1 text-xs text-muted">Real scheduled events and member RSVPs for {community.name}.</p></div>
      <div className="flex gap-2"><button type="button" className={secondaryButton} onClick={() => void refresh()} disabled={loading}><span className={loading ? 'animate-spin' : ''}>↻</span> Refresh</button>{isManager ? <button type="button" className={primaryButton} onClick={() => setShowForm((value) => !value)}><Plus size={14} />{showForm ? 'Close form' : 'Schedule event'}</button> : null}</div>
    </header>
    {showForm ? <form className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 sm:p-5" onSubmit={(event) => void submit(event)}>
      <label className="space-y-1 text-xs text-muted sm:col-span-2">Event title<input name="title" required minLength={3} maxLength={100} className={field} placeholder="Friday night ranked queue" /></label>
      <label className="space-y-1 text-xs text-muted">Event type<select name="event_type" className={field}>{[['game_night','Game night'],['scrim','Scrim'],['tournament','Tournament'],['watch_party','Watch party'],['meeting','Community meeting'],['creator_stream','Creator stream'],['training','Training'],['lfg_session','LFG session'],['other','Other']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="space-y-1 text-xs text-muted">Game<select name="game" className={field}><option value="">Community activity</option>{commonGames.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}</select></label>
      <label className="space-y-1 text-xs text-muted">Starts at<input name="starts_at" type="datetime-local" required className={field} /></label>
      <label className="space-y-1 text-xs text-muted">Ends at<input name="ends_at" type="datetime-local" required className={field} /></label>
      <label className="space-y-1 text-xs text-muted">Capacity (optional)<input name="capacity" type="number" min={2} max={500} className={field} placeholder="No limit" /></label>
      <label className="space-y-1 text-xs text-muted sm:col-span-2">Description<textarea name="description" maxLength={3000} className={`${field} min-h-20 resize-y`} placeholder="What should attendees know?" /></label>
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2"><p className="text-[10px] text-muted">Times use your current timezone and are stored with the event.</p><button type="submit" className={primaryButton} disabled={busy}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <CalendarDays size={14} />}{busy ? 'Scheduling…' : 'Schedule event'}</button></div>
    </form> : null}
    <div className="space-y-3 p-4 sm:p-5">
      {loading ? <div className="grid gap-3 md:grid-cols-2">{[0,1].map((i) => <div key={i} className="h-36 animate-pulse rounded-xl border border-line bg-white/[.025]" />)}</div>
        : events.length ? <div className="grid gap-3 md:grid-cols-2">{events.map((item) => {
          const date = new Date(item.starts_at)
          const time = new Intl.DateTimeFormat(undefined,{timeZone:item.time_zone,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(date)
          const full = item.capacity !== null && item.attending_count >= item.capacity
          return <article key={item.id} className={`${card} min-w-0 p-4`}>
            <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/20 bg-accent/[.07] text-accent-soft"><CalendarDays size={18} /></span><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-accent-soft">{item.event_type.replaceAll('_',' ')}{item.game ? ` · ${games.find((game) => game.id === item.game)?.name ?? item.game}` : ''}</p><h3 className="mt-1 truncate text-base font-semibold text-ink">{item.title}</h3><p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Clock3 size={12} />{time} · {item.time_zone}</p></div></div>
            {item.description ? <p className="mt-3 line-clamp-3 text-sm leading-5 text-muted">{item.description}</p> : null}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3"><span className="text-xs text-muted">{item.attending_count}{item.capacity ? ` / ${item.capacity}` : ''} attending{full && item.viewer_status !== 'attending' ? ' · full' : ''}</span><div className="flex flex-wrap gap-2">{item.host_id === viewerId || isManager ? <button type="button" className={`${secondaryButton} text-rose-200`} disabled={busy} onClick={() => void cancel(item)}>Cancel event</button> : null}<button type="button" className={item.viewer_status === 'attending' ? secondaryButton : primaryButton} disabled={busy} onClick={() => void rsvp(item)}>{item.viewer_status === 'attending' ? 'Cancel RSVP' : item.viewer_status === 'waitlist' ? 'Leave waitlist' : full ? 'Join waitlist' : 'RSVP'}</button></div></div>
          </article>
        })}</div>
        : <div className={`${card} px-5 py-10 text-center`}><CalendarDays size={22} className="mx-auto text-muted" /><h3 className="mt-3 text-sm font-semibold text-ink">No upcoming events</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted">{isManager ? 'Schedule a real community event and members can RSVP here.' : 'When the community schedules an event, it will appear here.'}</p>{isManager ? <button type="button" className={`${primaryButton} mt-4`} onClick={() => setShowForm(true)}><Plus size={14} /> Schedule the first event</button> : null}</div>}
    </div>
  </div>
}

function CommunityLfgPanel({ community, members, viewerId, isManager, onError, onNotice }: { community: Community; members: CommunityMember[]; viewerId: string; isManager: boolean; onError: (message: string | null) => void; onNotice: (message: string | null) => void }) {
  const [posts, setPosts] = useState<CommunityLfgPost[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [reporting, setReporting] = useState<CommunityLfgPost | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setPosts(await listCommunityLfg(community.id)) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Community sessions could not be loaded.') }
    finally { setLoading(false) }
  }, [community.id, onError])
  useEffect(() => { void refresh() }, [refresh])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true); onError(null)
    try {
      await createCommunityLfg(community.id, {
        title:String(data.get('title')||'').trim(),game:String(data.get('game')||''),platform:String(data.get('platform')||'').trim(),
        region:String(data.get('region')||'').trim(),mode:String(data.get('mode')||'').trim(),rankRange:String(data.get('rank')||'').trim(),
        partySize:Number(data.get('party_size')||5),micRequired:data.get('mic_required')==='on',playstyle:String(data.get('playstyle')||'').trim(),
        language:String(data.get('language')||'en').trim(),sessionMinutes:Number(data.get('duration')||120),
        partyMode:String(data.get('party_mode')||'open') as 'open'|'invite_only',description:String(data.get('description')||'').trim(),
        expiresHours:Number(data.get('expires')||12),
      })
      form.reset();setShowForm(false);onNotice('Your group session is live.');await refresh()
    } catch(cause) { onError(cause instanceof Error?cause.message:'Session could not be posted.') }
    finally {setBusy(false)}
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!reporting)return
    const reason=String(new FormData(event.currentTarget).get('reason')||'')
    setBusy(true);onError(null)
    try { await reportCommunityLfg(reporting.id,reason);setReporting(null);onNotice('Session report sent to community staff.') }
    catch(cause) {onError(cause instanceof Error?cause.message:'Session report could not be submitted.')}
    finally {setBusy(false)}
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold text-ink">Looking for group</h2><p className="mt-1 text-xs text-muted">Find a party in {community.name}. Posts expire automatically.</p></div><div className="flex gap-2"><button type="button" className={secondaryButton} onClick={() => void refresh()} disabled={loading}><span className={loading?'animate-spin':''}>↻</span> Refresh</button><button type="button" className={primaryButton} onClick={() => setShowForm((value)=>!value)}><Plus size={14}/>{showForm?'Close form':'Create session'}</button></div></header>
    {showForm ? <form className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 sm:p-5" onSubmit={(event)=>void submit(event)}>
      <label className="space-y-1 text-xs text-muted sm:col-span-2">Session title<input className={field} name="title" required minLength={3} maxLength={100} placeholder="Ranked Siege · need 2"/></label>
      <label className="space-y-1 text-xs text-muted">Game<select name="game" className={field} defaultValue={community.primary_game||''} required><option value="" disabled>Select game</option>{commonGames.map((game)=><option key={game.id} value={game.id}>{game.name}</option>)}</select></label>
      <label className="space-y-1 text-xs text-muted">Party size<input className={field} type="number" name="party_size" min={2} max={10} defaultValue={5}/></label>
      <label className="space-y-1 text-xs text-muted">Platform<input className={field} name="platform" maxLength={48} placeholder="PC, PlayStation, Xbox"/></label>
      <label className="space-y-1 text-xs text-muted">Region<input className={field} name="region" maxLength={80} placeholder="North America"/></label>
      <label className="space-y-1 text-xs text-muted">Mode<input className={field} name="mode" maxLength={80} placeholder="Ranked, casual, training"/></label>
      <label className="space-y-1 text-xs text-muted">Rank range<input className={field} name="rank" maxLength={80} placeholder="Optional"/></label>
      <label className="space-y-1 text-xs text-muted">Playstyle<input className={field} name="playstyle" maxLength={80} placeholder="Relaxed, competitive"/></label>
      <label className="space-y-1 text-xs text-muted">Session length<select name="duration" className={field} defaultValue="120"><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option><option value="240">4 hours</option><option value="720">12 hours</option></select></label>
      <label className="space-y-1 text-xs text-muted">Party access<select name="party_mode" className={field}><option value="open">Open · join instantly</option><option value="invite_only">Invite only · request to join</option></select></label>
      <label className="space-y-1 text-xs text-muted">Listing expires<select name="expires" className={field} defaultValue="12"><option value="1">1 hour</option><option value="6">6 hours</option><option value="12">12 hours</option><option value="24">24 hours</option></select></label>
      <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="mic_required" className="accent-accent"/> Microphone required</label>
      <label className="space-y-1 text-xs text-muted sm:col-span-2">Details<textarea className={`${field} min-h-16 resize-y`} name="description" maxLength={1000} placeholder="What should players know before joining?"/></label>
      <div className="flex justify-end sm:col-span-2"><button type="submit" className={primaryButton} disabled={busy}>{busy?<LoaderCircle size={14} className="animate-spin"/>:<Gamepad2 size={14}/>}Post session</button></div>
    </form>:null}
    <div className="space-y-3 p-4 sm:p-5">{loading ? <div className="grid gap-3 md:grid-cols-2">{[0,1].map((i)=><div key={i} className="h-40 animate-pulse rounded-xl border border-line bg-white/[.025]"/>)}</div>
      : posts.length ? <div className="grid gap-3 md:grid-cols-2">{posts.map((post)=>{
        const profile=members.find((member)=>member.user_id===post.creator_id)?.profile
        const hostName=profile?.display_name||'Community member'
        return <LfgCard key={post.id} post={post} hostName={hostName} viewerId={viewerId} isManager={isManager} busy={busy} onJoin={async()=>{setBusy(true);onError(null);try{const result=await joinCommunityLfg(post.id);onNotice(result==='requested'?'Request sent to the party host.':result==='waitlist'?'Party is full; you joined the waitlist.':result==='host'?'You created this session.':'You joined the party.');await refresh()}catch(cause){onError(cause instanceof Error?cause.message:'Could not join this session.')}finally{setBusy(false)}}} onLeave={async()=>{setBusy(true);try{await leaveCommunityLfg(post.id);onNotice('You left the party.');await refresh()}catch(cause){onError(cause instanceof Error?cause.message:'Could not leave this session.')}finally{setBusy(false)}}} onClose={async()=>{if(!window.confirm(`Close “${post.title}”?`))return;setBusy(true);try{await closeCommunityLfg(post.id);onNotice('Session closed.');await refresh()}catch(cause){onError(cause instanceof Error?cause.message:'Could not close this session.')}finally{setBusy(false)}}} onReport={()=>setReporting(post)} onError={onError} onNotice={onNotice} onRefresh={refresh}/>
      })}</div>
      : <div className={`${card} px-5 py-10 text-center`}><Gamepad2 size={22} className="mx-auto text-muted"/><h3 className="mt-3 text-sm font-semibold text-ink">No open sessions</h3><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-muted">Post a session with game, platform, party size, and requirements. Expired listings disappear automatically.</p><button type="button" className={`${primaryButton} mt-4`} onClick={()=>setShowForm(true)}><Plus size={14}/> Create the first session</button></div>}
    </div>
    {reporting?<Modal title="Report LFG session" onClose={()=>setReporting(null)}><form className="space-y-3" onSubmit={(event)=>void submitReport(event)}><p className="text-sm text-muted">Tell community staff what needs attention in “{reporting.title}”.</p><label className="block space-y-1 text-xs text-muted">Reason<textarea name="reason" className={`${field} min-h-24 resize-y`} minLength={8} maxLength={1000} required/></label><div className="flex justify-end gap-2"><button type="button" className={secondaryButton} onClick={()=>setReporting(null)}>Cancel</button><button className={primaryButton} type="submit" disabled={busy}>Send report</button></div></form></Modal>:null}
  </div>
}

function LfgCard({ post, hostName, viewerId, isManager, busy, onJoin, onLeave, onClose, onReport, onError, onNotice, onRefresh }: { post: CommunityLfgPost; hostName: string; viewerId: string; isManager: boolean; busy: boolean; onJoin:()=>Promise<void>; onLeave:()=>Promise<void>; onClose:()=>Promise<void>; onReport:()=>void; onError:(message:string|null)=>void; onNotice:(message:string|null)=>void; onRefresh:()=>Promise<void> }) {
  const [requests,setRequests]=useState<CommunityLfgRequest[]>([])
  const [showRequests,setShowRequests]=useState(false)
  const [reviewBusy,setReviewBusy]=useState(false)
  const isHost=post.creator_id===viewerId
  const full=post.status==='full'||post.participant_count>=post.party_size
  const status=post.viewer_status

  async function openRequests() {
    setShowRequests((value)=>!value)
    if(showRequests)return
    try{setRequests(await listCommunityLfgRequests(post.id))}catch(cause){onError(cause instanceof Error?cause.message:'Requests could not be loaded.')}
  }
  async function review(userId:string,approved:boolean){
    setReviewBusy(true)
    try{await decideCommunityLfgRequest(post.id,userId,approved);setRequests((current)=>current.filter((request)=>request.user_id!==userId));onNotice(approved?'Player joined the party.':'Request declined.');await onRefresh()}
    catch(cause){onError(cause instanceof Error?cause.message:'Request could not be reviewed.')}
    finally{setReviewBusy(false)}
  }

  return <article className={`${card} min-w-0 p-4`}>
    <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/20 bg-accent/[.07] text-accent-soft"><Gamepad2 size={18}/></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted"><span>{hostName}</span><span>·</span><span>{post.party_mode==='open'?'Open party':'Request to join'}</span><span>·</span><span>{full?'Full':'Open'}</span></div><h3 className="mt-1 truncate text-base font-semibold text-ink">{post.title}</h3><p className="mt-1 text-xs text-accent-soft">{games.find((game)=>game.id===post.game)?.name??post.game}{post.mode?` · ${post.mode}`:''}{post.rank_range?` · ${post.rank_range}`:''}</p></div></div>
    {post.description?<p className="mt-3 line-clamp-3 text-sm leading-5 text-muted">{post.description}</p>:null}
    <div className="mt-3 flex flex-wrap gap-1.5">{post.platform?<span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">{post.platform}</span>:null}{post.region?<span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">{post.region}</span>:null}{post.playstyle?<span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">{post.playstyle}</span>:null}{post.mic_required?<span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">Mic required</span>:null}<span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">{post.participant_count}/{post.party_size} players</span><span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">Expires {new Date(post.expires_at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</span></div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3"><span className="text-[10px] capitalize text-muted">{status==='host'?'Your session':status==='joined'?'You’re in the party':status==='requested'?'Request pending':status==='waitlist'?'You’re waitlisted':status==='declined'?'Request declined':'Looking for players'}</span><div className="flex flex-wrap justify-end gap-2">{isHost||isManager?<><button type="button" className={secondaryButton} onClick={()=>void openRequests()} disabled={busy}><UsersRound size={13}/> Requests</button><button type="button" className={`${secondaryButton} text-rose-200`} onClick={()=>void onClose()} disabled={busy}>Close listing</button></>:status==='joined'||status==='requested'||status==='waitlist'?<button type="button" className={secondaryButton} onClick={()=>void onLeave()} disabled={busy}>Leave</button>:<button type="button" className={primaryButton} onClick={()=>void onJoin()} disabled={busy||post.status==='closed'}>{post.party_mode==='invite_only'?<UserPlus size={13}/>:<UsersRound size={13}/>} {post.party_mode==='invite_only'?'Request to join':full?'Join waitlist':'Join party'}</button>}<button type="button" className={`${quietButton} p-2`} title="Report session" aria-label="Report session" onClick={onReport}><Flag size={13}/></button></div></div>
    {showRequests?(<div className="mt-3 border-t border-line pt-3"><p className="mb-2 text-[10px] font-semibold tracking-[.14em] text-muted">PARTY REQUESTS</p>{requests.length?requests.map((request)=>{const name=request.profile?.display_name||'APX player';return <div key={request.user_id} className="flex items-center gap-2 py-2"><Avatar initials={name.slice(0,2).toUpperCase()} avatarUrl={request.profile?.avatar_url} size="xs" apxFallback={Boolean(request.profile)}/><div className="min-w-0 flex-1"><p className="truncate text-xs text-ink">{name}</p><p className="truncate text-[10px] text-muted">@{request.profile?.username||'player'}</p></div><button type="button" className={`${secondaryButton} px-2 py-1 text-xs`} disabled={reviewBusy} onClick={()=>void review(request.user_id,false)}><X size={12}/></button><button type="button" className={`${primaryButton} px-2 py-1 text-xs`} disabled={reviewBusy} onClick={()=>void review(request.user_id,true)}><Check size={12}/></button></div>}):<p className="text-xs text-muted">No one is waiting for approval.</p>}</div>):null}
  </article>
}

function MemberPanel({ community, members, isOwner, busy, onRoleChange }: { community: Community; members: CommunityMember[]; isOwner: boolean; busy: boolean; onRoleChange: (member: CommunityMember, role: Exclude<CommunityRole, 'owner'>) => Promise<void> }) {
  return <div className="min-h-0 flex-1 overflow-y-auto"><header className="flex items-center justify-between border-b border-line px-4 py-4"><div><h2 className="text-sm font-semibold text-ink">Members</h2><p className="mt-1 text-xs text-muted">{members.length.toLocaleString()} visible in this community</p></div><UsersRound size={17} className="text-accent-soft" /></header>
    <div className="divide-y divide-line">{members.map((member) => { const profile = member.profile; const name = profile?.display_name || 'APX player'; return <div key={member.user_id} className="flex items-center gap-3 px-4 py-3"><Avatar size="sm" initials={name.slice(0, 2).toUpperCase()} avatarUrl={profile?.avatar_url} apxFallback={Boolean(profile)} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-ink">{name}</p><p className="truncate text-xs text-muted">@{profile?.username ?? 'player'}</p></div><span className="rounded-full border border-line px-2.5 py-1 text-[10px] capitalize text-muted">{member.role}</span>{isOwner && member.role !== 'owner' ? <select className="w-28 rounded-lg border border-line bg-background px-2 py-1.5 text-xs text-ink" aria-label={`Role for ${name}`} disabled={busy} value={member.role} onChange={(event) => void onRoleChange(member, event.target.value as Exclude<CommunityRole, 'owner'>)}><option value="member">Member</option><option value="moderator">Moderator</option><option value="admin">Admin</option></select> : null}{profile?.username ? <Link className={`${quietButton} p-1.5`} to={`/players/${encodeURIComponent(profile.username)}`} aria-label={`View ${name} profile`}><ChevronRight size={14} /></Link> : null}</div>})}
      {members.length === 0 ? <p className="p-6 text-center text-sm text-muted">Member profiles are not available.</p> : null}</div>
    <footer className="border-t border-line px-4 py-3 text-xs text-muted">Community: {community.name}</footer>
  </div>
}

function RequestPanel({ requests, busy, onResolve }: { requests: CommunityJoinRequest[]; busy: boolean; onResolve: (request: CommunityJoinRequest, approved: boolean) => void }) {
  return <div className="min-h-0 flex-1 overflow-y-auto"><header className="border-b border-line px-4 py-4"><h2 className="text-sm font-semibold text-ink">Membership requests</h2><p className="mt-1 text-xs text-muted">Review each request before adding the player.</p></header>
    <div className="divide-y divide-line">{requests.map((request) => { const applicant = request.applicant; const name = applicant?.display_name || 'APX player'; return <article key={request.id} className="flex flex-wrap items-start gap-3 px-4 py-4"><Avatar initials={name.slice(0,2).toUpperCase()} avatarUrl={applicant?.avatar_url} size="sm" apxFallback={Boolean(applicant)} /><div className="min-w-0 flex-1"><p className="text-sm font-medium text-ink">{name} <span className="font-normal text-muted">@{applicant?.username ?? 'player'}</span></p><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">{request.message || 'No note included.'}</p><p className="mt-2 text-[10px] text-muted">Requested {new Date(request.created_at).toLocaleDateString()}</p></div><div className="flex gap-2"><button type="button" className={secondaryButton} disabled={busy} onClick={() => onResolve(request, false)}><X size={13} /> Decline</button><button type="button" className={primaryButton} disabled={busy} onClick={() => onResolve(request, true)}><Check size={13} /> Approve</button></div></article>})}
      {!requests.length ? <div className="p-8 text-center"><ShieldCheck className="mx-auto text-muted" size={22} /><p className="mt-3 text-sm font-medium text-ink">No requests to review.</p><p className="mt-1 text-xs text-muted">New membership requests appear here.</p></div> : null}</div>
  </div>
}

function MessageRow({ message, isModerator, onReport, onRemove }: { message: CommunityMessage; isModerator: boolean; onReport: () => void; onRemove: () => void }) {
  const author = message.author
  const displayName = author?.display_name || 'APX player'
  return <article className="group flex gap-2.5" aria-label={`Message from ${displayName}`}>
    <Avatar initials={displayName.slice(0,2).toUpperCase()} avatarUrl={author?.avatar_url} size="sm" apxFallback={Boolean(author)} />
    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><span className="text-xs font-semibold text-ink">{displayName}</span><span className="text-[10px] text-muted">@{author?.username ?? 'player'}</span><time className="text-[10px] text-muted" dateTime={message.created_at}>{new Date(message.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>{message.edited_at ? <span className="text-[9px] text-muted">edited</span> : null}</div><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-ink/90">{message.body}</p>
    </div>
    <div className="flex shrink-0 items-start gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"><button type="button" className={`${quietButton} p-1.5`} aria-label="Report message" title="Report message" onClick={onReport}><Flag size={13} /></button>{isModerator ? <button type="button" className={`${quietButton} p-1.5 text-rose-300`} aria-label="Remove message" title="Remove message" onClick={onRemove}><Trash2 size={13} /></button> : null}</div>
  </article>
}

function CommunitySkeletonGrid() {
  return <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading communities">{Array.from({ length: 6 }, (_, index) => <div key={index} className={`${card} animate-pulse p-4`}><div className="h-14 rounded-lg bg-white/[.04]"/><div className="mt-4 h-10 w-2/3 rounded bg-white/[.05]"/><div className="mt-4 h-8 rounded bg-white/[.035]"/></div>)}</section>
}

function MessageSkeleton() {
  return <div className="space-y-4" aria-label="Loading messages">{Array.from({ length: 4 }, (_, index) => <div key={index} className="flex animate-pulse gap-3"><span className="size-8 rounded-full bg-white/[.06]"/><div className="flex-1 space-y-2"><div className="h-3 w-40 rounded bg-white/[.05]"/><div className="h-4 w-3/4 rounded bg-white/[.04]"/></div></div>)}</div>
}

function VisibilityBadge({ visibility }: { visibility: CommunityVisibility }) {
  const Icon = visibility === 'public' ? Globe2 : visibility === 'restricted' ? ShieldCheck : LockKeyhole
  const label = visibility === 'public' ? 'Public' : visibility === 'restricted' ? 'Approval required' : 'Invite only'
  return <span className="inline-flex items-center gap-1 rounded-full border border-line bg-background/70 px-2 py-1 text-[9px] text-muted"><Icon size={10} />{label}</span>
}

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="relative block"><span className="sr-only">{label}</span><select className={`${field} h-10 appearance-none pr-8 text-xs`} value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>{children}</select><ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" /></label>
}
