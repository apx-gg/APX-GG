import { supabase } from '../lib/supabase.ts'

export type Team = {
  id: string; name: string; tag: string; description: string; primary_game: string; region: string; time_zone: string
  visibility: 'private' | 'public'; recruitment_status: string; accent_color: string; secondary_accent_color: string; organization_name: string
  roster_visibility: 'members' | 'public'; recruitment_positions: string[]; recruitment_modes: string[]; recruitment_min_rank: string
  recruitment_min_experience: string; recruitment_description: string; application_questions: string[]
  avatar_path: string | null; avatar_url: string | null; banner_path: string | null; banner_url: string | null
  created_by: string; created_at: string; updated_at: string
}
export type TeamMember = {
  team_id: string; user_id: string; role: string; roster_group: string; roster_status: string; game_role: string; nickname: string; joined_at: string
  profile: { id: string; username: string; display_name: string; avatar_url: string | null; team_badge_team_id?: string | null; games?: { game_id: string; is_main: boolean; platform: string | null; in_game_username: string | null }[] }
}
export type TeamInvitation = { id: string; team_id: string; invitee_id: string; invited_by: string; role: string; token: string; expires_at: string; team?: Team }
export type TeamChannel = { id: string; team_id: string; name: string; description: string; staff_only: boolean; archived_at: string | null }
export type TeamMessage = { id: string; channel_id: string; author_id: string; body: string; created_at: string; profile?: { username: string; display_name: string; avatar_url: string | null; team_badge_team_id?: string | null } }
export type TeamScrim = { id: string; title: string; opponent: string; game: string; starts_at: string; time_zone: string; maps: string[]; status: string; notes: string }
export type TeamStrategy = { id: string; created_by: string; title: string; game: string; map_name: string; site: string; description: string; content: { version: number; objects: { x: number; y: number; label: string; color?: string }[] }; updated_at: string }
export type TeamAnnouncement = { id: string; team_id: string; author_id: string; title: string; body: string; pinned: boolean; trialist_visible: boolean; expires_at: string | null; created_at: string; updated_at: string; author?: { username: string; display_name: string } }
export type TeamActivity = { id: string; team_id: string; actor_id: string | null; action: string; resource_type: string; resource_id: string | null; details: Record<string, unknown>; created_at: string; actor?: { username: string; display_name: string } }
export type TeamApplication = { id: string; team_id: string; applicant_id: string; desired_role: string; answers: Record<string, string>; status: 'pending' | 'review' | 'accepted' | 'rejected'; reviewer_note: string; created_at: string; applicant?: { username: string; display_name: string; avatar_url: string | null } }
export type PublicTeamMember = { team_id: string; user_id: string; role: string; roster_group: string; game_role: string; nickname: string; joined_at: string; has_team_badge: boolean; profile: TeamMember['profile'] }
export type PublicTeamProfile = Pick<Team, 'id' | 'name' | 'tag' | 'description' | 'organization_name' | 'primary_game' | 'region' | 'visibility' | 'recruitment_status' | 'accent_color' | 'secondary_accent_color' | 'roster_visibility' | 'avatar_path' | 'banner_path' | 'recruitment_positions' | 'recruitment_modes' | 'recruitment_min_rank' | 'recruitment_min_experience' | 'recruitment_description' | 'application_questions' | 'created_at'> & { avatar_url: string | null; banner_url: string | null }

function db() { if (!supabase) throw new Error('APX is not connected to Supabase. Check the local environment configuration.'); return supabase }
function checked<T>(result: { data: T | null; error: { message: string } | null }, context: string): T {
  if (result.error) throw new Error(`${context}: ${result.error.message}`)
  if (result.data === null) throw new Error(`${context}: no data was returned`)
  return result.data
}
function isMissingProfileGameDetails(error: { message: string; code?: string }) {
  return error.code === '42703' || error.code === 'PGRST204'
    || /column .* (does not exist|not found)|could not find .* column/i.test(error.message)
}

export async function loadTeams(userId: string) {
  const client = db()
  const memberships = checked(await client.from('apx_team_members').select('*').eq('user_id', userId), 'Could not load your team memberships') as Omit<TeamMember,'profile'>[]
  const ids = memberships.map((m) => m.team_id)
  if (!ids.length) return [] as (Team & { membership: Omit<TeamMember,'profile'>; member_count: number })[]
  const teams = checked(await client.from('apx_teams').select('*').in('id', ids).order('created_at'), 'Could not load teams') as Team[]
  const imagePaths = teams.flatMap((team) => team.avatar_path ? [team.avatar_path] : [])
  const bannerPaths = teams.flatMap((team) => team.banner_path ? [team.banner_path] : [])
  const signedImages = imagePaths.length
    ? checked(await client.storage.from('apx-team-assets').createSignedUrls(imagePaths, 60 * 60), 'Could not load team images')
    : []
  const imageByPath = new Map(signedImages.flatMap((item) => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []))
  const signedBanners = bannerPaths.length ? checked(await client.storage.from('apx-team-assets').createSignedUrls(bannerPaths, 60 * 60), 'Could not load team banners') : []
  const bannerByPath = new Map(signedBanners.flatMap((item) => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []))
  for (const team of teams) team.avatar_url = team.avatar_path ? imageByPath.get(team.avatar_path) ?? null : null
  for (const team of teams) team.banner_url = team.banner_path ? bannerByPath.get(team.banner_path) ?? null : null
  const counts = await Promise.all(ids.map(async (id) => {
    const result = await client.from('apx_team_members').select('user_id', { count: 'exact', head: true }).eq('team_id', id)
    if (result.error) throw new Error(`Could not load roster size: ${result.error.message}`)
    return [id, result.count ?? 0] as const
  }))
  const countById = new Map(counts)
  return teams.map((team) => ({ ...team, membership: memberships.find((m) => m.team_id === team.id)!, member_count: countById.get(team.id) ?? 0 }))
}

async function uploadTeamImage(teamId: string, file: File, kind: 'avatar' | 'banner') {
  const client = db()
  const extensionByMime: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
  const extension = extensionByMime[file.type]
  if (!extension || file.size > 5 * 1024 * 1024) throw new Error('Choose a JPG, PNG, or WebP image up to 5 MiB.')
  try { const image = await createImageBitmap(file); image.close() } catch { throw new Error('That image could not be opened. Choose a valid JPG, PNG, or WebP file.') }
  const column = kind === 'avatar' ? 'avatar_path' : 'banner_path'
  const path = `${teamId}/${kind}/${crypto.randomUUID()}.${extension}`
  const uploaded = await client.storage.from('apx-team-assets').upload(path, file, { contentType: file.type, upsert: false })
  if (uploaded.error) throw new Error(`Could not upload team ${kind}: ${uploaded.error.message}`)
  const current = await client.from('apx_teams').select(column).eq('id', teamId).single()
  if (current.error) { await client.storage.from('apx-team-assets').remove([path]); throw new Error(`Could not read current team ${kind}: ${current.error.message}`) }
  const oldPath = (current.data as unknown as Record<string, string | null>)[column]
  const updated = await client.from('apx_teams').update({ [column]: path, updated_at: new Date().toISOString() }).eq('id', teamId)
  if (updated.error) { await client.storage.from('apx-team-assets').remove([path]); throw new Error(`Could not update team ${kind}: ${updated.error.message}`) }
  if (oldPath) await client.storage.from('apx-team-assets').remove([oldPath])
}

export async function updateTeamBanner(teamId: string, file: File) { await uploadTeamImage(teamId, file, 'banner') }

export async function updateTeamAvatar(teamId: string, file: File) {
  const client = db()
  const extensionByMime: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
  let uploadFile: File | Blob = file
  let extension = extensionByMime[file.type]
  if (file.type === 'image/svg+xml') {
    if (file.size > 512 * 1024) throw new Error('Choose an SVG team picture up to 512 KiB.')
    const source = await file.text()
    const document = new DOMParser().parseFromString(source, 'image/svg+xml')
    const root = document.documentElement
    if (root.localName !== 'svg' || document.querySelector('parsererror') || !root.getAttribute('viewBox')) throw new Error('Choose a valid SVG with a viewBox.')
    const allowedElements = new Set(['svg','g','path','rect','circle','ellipse','line','polyline','polygon','defs','clipPath','linearGradient','radialGradient','stop'])
    const allowedAttributes = new Set(['xmlns','viewBox','width','height','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','opacity','fill-opacity','stroke-opacity','transform','d','cx','cy','r','rx','ry','x','y','x1','y1','x2','y2','points','offset','gradientUnits','gradientTransform','stop-color','stop-opacity','clip-path','id','preserveAspectRatio'])
    for (const element of Array.from(root.querySelectorAll('*')).concat(root)) {
      if (!allowedElements.has(element.localName)) throw new Error('This SVG contains an unsupported element.')
      for (const attribute of Array.from(element.attributes)) {
        if (!allowedAttributes.has(attribute.name) || /javascript:|https?:|data:|url\((?!#[\w-]+\))/i.test(attribute.value)) throw new Error('This SVG contains an unsupported or external reference.')
      }
    }
    uploadFile = new Blob([new XMLSerializer().serializeToString(root)], { type: file.type })
    extension = 'svg'
  } else {
    if (!extension || file.size > 5 * 1024 * 1024) throw new Error('Choose a JPG, PNG, WebP, or SVG image.')
    try { const image = await createImageBitmap(file); image.close() }
    catch { throw new Error('That image could not be opened. Choose a valid JPG, PNG, or WebP file.') }
  }
  const path = `${teamId}/avatar/${crypto.randomUUID()}.${extension}`
  const upload = await client.storage.from('apx-team-assets').upload(path, uploadFile, { contentType: file.type, upsert: false })
  if (upload.error) throw new Error(`Could not upload team picture: ${upload.error.message}`)
  const { data: oldTeam, error: readError } = await client.from('apx_teams').select('avatar_path').eq('id', teamId).single()
  if (readError) {
    await client.storage.from('apx-team-assets').remove([path])
    throw new Error(`Could not read current team picture: ${readError.message}`)
  }
  const { data: previous, error } = await client.from('apx_teams').update({ avatar_path: path, updated_at: new Date().toISOString() }).eq('id', teamId).select('avatar_path').single()
  if (error) {
    await client.storage.from('apx-team-assets').remove([path])
    throw new Error(`Could not update team picture: ${error.message}`)
  }
  if (oldTeam.avatar_path && oldTeam.avatar_path !== previous?.avatar_path) {
    const cleanup = await client.storage.from('apx-team-assets').remove([oldTeam.avatar_path])
    if (cleanup.error) throw new Error('Team picture updated, but the previous image could not be removed.')
  }
}

export async function saveTeamProfile(teamId: string, changes: Pick<Team, 'name' | 'tag' | 'description' | 'primary_game' | 'region' | 'time_zone' | 'visibility' | 'roster_visibility' | 'accent_color' | 'secondary_accent_color' | 'organization_name' | 'recruitment_status' | 'recruitment_positions' | 'recruitment_modes' | 'recruitment_min_rank' | 'recruitment_min_experience' | 'recruitment_description' | 'application_questions'>) {
  const result = await db().from('apx_teams').update({ ...changes, tag: changes.tag.trim().toUpperCase(), updated_at: new Date().toISOString() }).eq('id', teamId)
  if (result.error) throw new Error(`Could not save team profile: ${result.error.message}`)
}

export async function updateTeamRosterStatus(teamId: string, userId: string, status: string) {
  if (!['active', 'inactive', 'on_leave', 'released'].includes(status)) throw new Error('Choose a valid roster status.')
  const result = await db().from('apx_team_members').update({ roster_status: status }).eq('team_id', teamId).eq('user_id', userId)
  if (result.error) throw new Error(`Could not update roster status: ${result.error.message}`)
}

export async function loadTeamAnnouncements(teamId: string): Promise<TeamAnnouncement[]> {
  const client = db()
  const data = checked(await client.from('apx_team_announcements').select('*').eq('team_id', teamId).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(25), 'Could not load announcements') as TeamAnnouncement[]
  if (!data.length) return []
  const profiles = checked(await client.from('profiles').select('id,username,display_name').in('id', [...new Set(data.map((item) => item.author_id))]), 'Could not load announcement authors') as ({ id: string; username: string; display_name: string })[]
  const byId = new Map(profiles.map((profile) => [profile.id, profile]))
  return data.map((announcement) => ({ ...announcement, author: byId.get(announcement.author_id) }))
}

export async function saveTeamAnnouncement(input: { id?: string; team_id: string; author_id: string; title: string; body: string; pinned: boolean; trialist_visible: boolean; expires_at: string | null }) {
  const client = db()
  if (input.id) {
    const { id, ...changes } = input
    const result = await client.from('apx_team_announcements').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id)
    if (result.error) throw new Error(`Could not update announcement: ${result.error.message}`)
    return
  }
  const result = await client.from('apx_team_announcements').insert(input)
  if (result.error) throw new Error(`Could not publish announcement: ${result.error.message}`)
}

export async function deleteTeamAnnouncement(id: string) {
  const result = await db().from('apx_team_announcements').delete().eq('id', id)
  if (result.error) throw new Error(`Could not delete announcement: ${result.error.message}`)
}

export async function loadTeamActivity(teamId: string): Promise<TeamActivity[]> {
  const client = db()
  const data = checked(await client.from('apx_team_activity').select('*').eq('team_id', teamId).order('created_at', { ascending: false }).limit(12), 'Could not load team activity') as TeamActivity[]
  if (!data.length) return []
  const actorIds = [...new Set(data.flatMap((item) => item.actor_id ? [item.actor_id] : []))]
  if (!actorIds.length) return data
  const profiles = checked(await client.from('profiles').select('id,username,display_name').in('id', actorIds), 'Could not load activity actors') as ({ id: string; username: string; display_name: string })[]
  const byId = new Map(profiles.map((profile) => [profile.id, profile]))
  return data.map((item) => ({ ...item, actor: item.actor_id ? byId.get(item.actor_id) : undefined }))
}

export async function loadTeamApplications(teamId: string): Promise<TeamApplication[]> {
  const client = db()
  const data = checked(await client.from('apx_team_applications').select('*').eq('team_id', teamId).order('created_at', { ascending: false }).limit(50), 'Could not load team applications') as TeamApplication[]
  if (!data.length) return []
  const profiles = checked(await client.from('profiles').select('id,username,display_name,avatar_url').in('id', [...new Set(data.map((item) => item.applicant_id))]), 'Could not load applicants') as ({ id: string; username: string; display_name: string; avatar_url: string | null })[]
  const byId = new Map(profiles.map((profile) => [profile.id, profile]))
  return data.map((item) => ({ ...item, applicant: byId.get(item.applicant_id) }))
}

export async function reviewTeamApplication(id: string, status: 'review' | 'accepted' | 'rejected', note = '') {
  const result = await db().rpc('apx_review_team_application', { p_application_id: id, p_status: status, p_reviewer_note: note })
  if (result.error) throw new Error(`Could not review application: ${result.error.message}`)
}

export async function loadPublicTeam(teamId: string): Promise<PublicTeamProfile | null> {
  const client = db()
  const result = await client.from('apx_public_team_profiles').select('*').eq('id', teamId).maybeSingle()
  if (result.error) throw new Error(`Could not load public team profile: ${result.error.message}`)
  if (!result.data) return null
  const team = result.data as PublicTeamProfile
  const paths = [team.avatar_path, team.banner_path].filter((path): path is string => Boolean(path))
  const signed = paths.length ? checked(await client.storage.from('apx-team-assets').createSignedUrls(paths, 60 * 60), 'Could not load team profile images') : []
  const byPath = new Map(signed.flatMap((image) => image.path && image.signedUrl ? [[image.path, image.signedUrl] as const] : []))
  team.avatar_url = team.avatar_path ? byPath.get(team.avatar_path) ?? null : null
  team.banner_url = team.banner_path ? byPath.get(team.banner_path) ?? null : null
  return team
}

export async function loadPublicTeamRoster(teamId: string): Promise<PublicTeamMember[]> {
  const rows = checked(await db().from('apx_public_team_roster').select('team_id,user_id,role,roster_group,game_role,nickname,joined_at,username,display_name,avatar_url,has_team_badge').eq('team_id', teamId).order('joined_at'), 'Could not load public roster') as (Omit<PublicTeamMember, 'profile'> & { username: string; display_name: string; avatar_url: string | null })[]
  return rows.map(({ username, display_name, avatar_url, ...member }) => ({ ...member, profile: { id: member.user_id, username, display_name, avatar_url } }))
}

export async function loadFriendTeamBadges(players: { id: string; team_badge_team_id?: string | null }[]) {
  const eligible = players.filter((player) => player.team_badge_team_id)
  if (!eligible.length) return new Map<string, Pick<PublicTeamProfile, 'id' | 'name' | 'tag' | 'accent_color' | 'avatar_url'>>()
  const userIds = eligible.map((player) => player.id)
  const teamIds = [...new Set(eligible.map((player) => player.team_badge_team_id!))]
  const roster = checked(await db().from('apx_public_team_roster')
    .select('team_id,user_id,has_team_badge')
    .in('team_id', teamIds).in('user_id', userIds).eq('has_team_badge', true), 'Could not load public team badges') as { team_id: string; user_id: string; has_team_badge: boolean }[]
  const visibleTeamsByPlayer = new Map(roster.map((item) => [item.user_id, item.team_id]))
  const visibleTeamIds = [...new Set(roster.map((item) => item.team_id))]
  if (!visibleTeamIds.length) return new Map()
  const publicTeams = await Promise.all(visibleTeamIds.map((teamId) => loadPublicTeam(teamId)))
  const teamsById = new Map(publicTeams.filter((team): team is PublicTeamProfile => Boolean(team)).map((team) => [team.id, team]))
  return new Map([...visibleTeamsByPlayer].flatMap(([userId, teamId]) => {
    const team = teamsById.get(teamId)
    return team ? [[userId, { id: team.id, name: team.name, tag: team.tag, accent_color: team.accent_color, avatar_url: team.avatar_url }] as const] : []
  }))
}

export async function submitTeamApplication(input: { team_id: string; applicant_id: string; desired_role: string; answers: Record<string, string> }) {
  const result = await db().from('apx_team_applications').insert(input)
  if (result.error) throw new Error(`Could not submit application: ${result.error.message}`)
}

export async function setProfileTeamBadge(teamId: string | null) {
  const result = await db().rpc('apx_set_profile_team_badge', { p_team_id: teamId })
  if (result.error) throw new Error(`Could not update team badge: ${result.error.message}`)
}

export async function loadTeamRoster(teamId: string): Promise<TeamMember[]> {
  const client = db()
  const members = checked(await client.from('apx_team_members').select('*').eq('team_id', teamId).order('joined_at'), 'Could not load team roster') as Omit<TeamMember,'profile'>[]
  if (!members.length) return []
  const profiles = checked(await client.from('profiles').select('id,username,display_name,avatar_url,team_badge_team_id').in('id', members.map((m) => m.user_id)), 'Could not load team profiles') as TeamMember['profile'][]
  const fullGameProfiles = await client.from('profile_games')
    .select('user_id,game_id,is_main,platform,in_game_username')
    .in('user_id', members.map((m) => m.user_id))
  let gameRows: { user_id: string; game_id: string; is_main: boolean; platform: string | null; in_game_username: string | null }[]
  if (fullGameProfiles.error) {
    if (!isMissingProfileGameDetails(fullGameProfiles.error)) throw new Error(`Could not load roster game profiles: ${fullGameProfiles.error.message}`)
    const legacyGameProfiles = checked(await client.from('profile_games').select('user_id,game_id').in('user_id', members.map((m) => m.user_id)), 'Could not load roster game profiles') as { user_id: string; game_id: string }[]
    gameRows = legacyGameProfiles.map((game) => ({ ...game, is_main: false, platform: null, in_game_username: null }))
  } else {
    gameRows = (fullGameProfiles.data ?? []) as typeof gameRows
  }
  const byId = new Map(profiles.map((p) => [p.id,p]))
  const gamesByUser = new Map<string, typeof gameRows>()
  for (const game of gameRows) gamesByUser.set(game.user_id, [...(gamesByUser.get(game.user_id) ?? []), game])
  return members.flatMap((member) => { const profile = byId.get(member.user_id); return profile ? [{ ...member, profile: { ...profile, games: gamesByUser.get(member.user_id) ?? [] } }] : [] })
}

export async function loadInvitations(userId: string): Promise<TeamInvitation[]> {
  const client = db()
  const invites = checked(await client.from('apx_team_invitations').select('*').eq('invitee_id', userId).is('accepted_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }), 'Could not load team invitations') as TeamInvitation[]
  if (!invites.length) return []
  const teams = checked(await client.from('apx_teams').select('*').in('id', invites.map((i) => i.team_id)), 'Could not load invitation teams') as Team[]
  const byId = new Map(teams.map((t) => [t.id,t]))
  return invites.map((invite) => ({ ...invite, team: byId.get(invite.team_id) }))
}

export async function createTeam(input: { name: string; tag: string; game: string; region: string; timeZone: string; description: string }) {
  return checked(await db().rpc('apx_create_team', { p_name: input.name, p_tag: input.tag.toUpperCase(), p_game: input.game, p_region: input.region, p_time_zone: input.timeZone, p_description: input.description }), 'Could not create team') as string
}
export async function inviteTeamMember(teamId: string, username: string, role: string) {
  return checked(await db().rpc('apx_invite_team_member', { p_team_id: teamId, p_username: username, p_role: role }), 'Could not invite player') as string
}
export async function acceptTeamInvitation(token: string) {
  return checked(await db().rpc('apx_accept_team_invitation', { p_token: token }), 'Could not accept invitation') as string
}
export async function declineTeamInvitation(id: string) {
  const result = await db().rpc('apx_decline_team_invitation', { p_invitation_id: id })
  if (result.error) throw new Error(`Could not decline invitation: ${result.error.message}`)
}
export async function removeTeamMember(teamId: string, userId: string) {
  const result = await db().rpc('apx_remove_team_member', { p_team_id: teamId, p_user_id: userId })
  if (result.error) throw new Error(`Could not remove team member: ${result.error.message}`)
}
export async function leaveTeam(teamId: string) {
  const result = await db().rpc('apx_leave_team', { p_team_id: teamId })
  if (result.error) throw new Error(`Could not leave team: ${result.error.message}`)
}
export async function deleteTeam(teamId: string) {
  const result = await db().rpc('apx_delete_team', { p_team_id: teamId })
  if (result.error) throw new Error(`Could not delete team: ${result.error.message}`)
}
export async function transferTeamOwnership(teamId: string, newOwnerId: string) {
  const result = await db().rpc('apx_transfer_team_ownership', { p_team_id: teamId, p_new_owner_id: newOwnerId })
  if (result.error) throw new Error(`Could not transfer ownership: ${result.error.message}`)
}
export async function updateTeamMemberRole(teamId: string, userId: string, role: string) {
  const result = await db().rpc('apx_update_team_member_role', { p_team_id: teamId, p_user_id: userId, p_role: role })
  if (result.error) throw new Error(`Could not update role: ${result.error.message}`)
}
export async function loadTeamChannels(teamId: string): Promise<TeamChannel[]> {
  return checked(await db().from('apx_team_channels').select('*').eq('team_id', teamId).is('archived_at', null).order('created_at'), 'Could not load channels') as TeamChannel[]
}
export async function createTeamChannel(input: Omit<TeamChannel,'id'|'archived_at'> & { created_by: string }) {
  return checked(await db().from('apx_team_channels').insert(input).select('*').single(), 'Could not create channel') as TeamChannel
}
export async function renameTeamChannel(channelId: string, name: string) {
  const normalized = name.trim().toLowerCase().replaceAll(' ', '-')
  if (!/^[a-z0-9-]{2,32}$/.test(normalized)) throw new Error('Use 2–32 letters, numbers, or hyphens for the channel name.')
  const result = await db().from('apx_team_channels').update({ name: normalized }).eq('id', channelId)
  if (result.error) throw new Error(`Could not rename channel: ${result.error.message}`)
}
export async function loadTeamMessages(channelId: string): Promise<TeamMessage[]> {
  const client = db()
  const messages = checked(await client.from('apx_team_messages').select('id,channel_id,author_id,body,created_at').eq('channel_id', channelId).is('deleted_at', null).order('created_at').limit(100), 'Could not load channel messages') as TeamMessage[]
  if (!messages.length) return []
  const profiles = checked(await client.from('profiles').select('id,username,display_name,avatar_url,team_badge_team_id').in('id', [...new Set(messages.map((m) => m.author_id))]), 'Could not load message authors') as ({ id: string } & NonNullable<TeamMessage['profile']>)[]
  const byId = new Map(profiles.map((p) => [p.id,p]))
  return messages.map((m) => ({ ...m, profile: byId.get(m.author_id) }))
}
export async function sendTeamMessage(input: { team_id: string; channel_id: string; author_id: string; body: string }) {
  const result = await db().from('apx_team_messages').insert(input)
  if (result.error) throw new Error(`Could not send message: ${result.error.message}`)
}
export async function loadScrims(teamId: string): Promise<TeamScrim[]> {
  return checked(await db().from('apx_team_scrims').select('*').eq('team_id', teamId).order('starts_at'), 'Could not load scrims') as TeamScrim[]
}
export async function createScrim(input: { team_id: string; title: string; opponent: string; game: string; starts_at: string; time_zone: string; created_by: string }) {
  return checked(await db().from('apx_team_scrims').insert(input).select('*').single(), 'Could not schedule scrim') as TeamScrim
}
export async function loadStrategies(teamId: string): Promise<TeamStrategy[]> {
  return checked(await db().from('apx_team_strategies').select('*').eq('team_id', teamId).is('archived_at', null).order('updated_at', { ascending: false }), 'Could not load strategies') as TeamStrategy[]
}
export async function saveStrategy(input: { id?: string; team_id: string; title: string; game: string; map_name: string; site: string; description: string; content: TeamStrategy['content']; created_by: string; updated_by: string }) {
  const client = db()
  if (input.id) {
    const { id, ...changes } = input
    return checked(await client.from('apx_team_strategies').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id).select('*').single(), 'Could not save strategy') as TeamStrategy
  }
  return checked(await client.from('apx_team_strategies').insert(input).select('*').single(), 'Could not save strategy') as TeamStrategy
}
