import { supabase } from '../lib/supabase.ts'

export type CommunityKind = 'friends' | 'competitive' | 'social' | 'creator' | 'game' | 'interest' | 'esports' | 'casual'
export type CommunityVisibility = 'public' | 'private' | 'restricted'
export type CommunityRole = 'owner' | 'admin' | 'moderator' | 'member'
export type CommunityChannelType = 'text' | 'announcement' | 'voice'
export type CommunityScope = 'discover' | 'joined'
export type CommunityShareLinkLifetime = 'permanent' | 'six_hours' | 'one_time'

export type Community = {
  id: string
  owner_id: string
  name: string
  handle: string
  description: string
  kind: CommunityKind
  visibility: CommunityVisibility
  primary_game: string
  language: string
  region: string
  guidelines: string
  tags: string[]
  icon_path: string | null
  banner_path: string | null
  icon_url: string | null
  banner_url: string | null
  created_at: string
  member_count: number
  viewer_is_member: boolean
  viewer_role: CommunityRole | null
  viewer_request_status: string | null
}

export type CommunityChannel = {
  id: string
  community_id: string
  category_id: string
  name: string
  description: string
  channel_type: CommunityChannelType
  position: number
}

export type CommunityCategory = {
  id: string
  community_id: string
  name: string
  position: number
}

export type CommunityMessage = {
  id: string
  community_id: string
  channel_id: string
  author_id: string
  body: string
  edited_at: string | null
  deleted_at: string | null
  created_at: string
  author: { id: string; username: string; display_name: string; avatar_url: string | null } | null
}

export type CommunityMember = {
  community_id: string
  user_id: string
  role: CommunityRole
  joined_at: string
  profile: { id: string; username: string; display_name: string; avatar_url: string | null } | null
}

export type CommunityJoinRequest = {
  id: string
  community_id: string
  user_id: string
  message: string
  created_at: string
  applicant: { id: string; username: string; display_name: string; avatar_url: string | null } | null
}

export type CommunityInvitePreview = {
  invite_id: string
  token: string
  community_id: string
  community_name: string
  community_handle: string
  community_description: string
  community_kind: CommunityKind
  expires_at: string | null
  link_lifetime: 'seven_days' | CommunityShareLinkLifetime
  invitee_id: string | null
}

export type CommunityShareLink = {
  id: string
  token: string
  link_lifetime: CommunityShareLinkLifetime | 'seven_days'
  expires_at: string | null
  use_count: number
  max_uses: number | null
  created_at: string
  revoked_at: string | null
}

export type CommunityJoinContext = { community_handle: string; status: string }

export type CommunityEvent = {
  id: string; community_id: string; host_id: string; title: string; description: string; event_type: string; game: string
  starts_at: string; ends_at: string; time_zone: string; capacity: number | null; status: string; created_at: string
  attending_count: number; viewer_status: 'attending' | 'waitlist' | null
}

export type CommunityLfgPost = {
  id: string; community_id: string; creator_id: string; title: string; game: string; platform: string; region: string; mode: string
  rank_range: string; party_size: number; mic_required: boolean; playstyle: string; language: string; session_minutes: number
  party_mode: 'open' | 'invite_only'; description: string; status: 'open' | 'full' | 'closed'; expires_at: string
  created_at: string; participant_count: number; viewer_status: 'host' | 'joined' | 'requested' | 'waitlist' | 'declined' | null
}

export type CommunityLfgRequest = {
  user_id: string; status: 'requested'; created_at: string
  profile: { username: string; display_name: string; avatar_url: string | null } | null
}

export type CommunityListOptions = {
  scope?: CommunityScope
  search?: string
  game?: string
  kind?: string
  sort?: 'recent' | 'members'
  limit?: number
  offset?: number
}

export type CreateCommunityInput = {
  name: string
  handle: string
  description: string
  kind: CommunityKind
  visibility: CommunityVisibility
  primaryGame: string
  language: string
  region: string
  guidelines: string
  tags: string[]
}

export type CreateCommunityLfgInput = {
  title: string; game: string; platform: string; region: string; mode: string; rankRange: string; partySize: number
  micRequired: boolean; playstyle: string; language: string; sessionMinutes: number; partyMode: 'open' | 'invite_only'
  description: string; expiresHours: number
}

function client() {
  if (!supabase) throw new Error('Communities are unavailable because APX is not connected to Supabase.')
  return supabase
}

function checked<T>(data: T | null, error: { message: string; code?: string } | null, action: string): T {
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /schema cache/i.test(error.message)) {
      throw new Error('APX Communities needs its database migration before it can load. Apply the APX Communities foundation migration and refresh.')
    }
    throw new Error(`${action}: ${error.message}`)
  }
  if (data === null) throw new Error(`${action}: no result was returned.`)
  return data
}

async function signedAsset(path: string | null | undefined): Promise<string | null> {
  if (!path) return null
  const { data, error } = await client().storage.from('apx-community-assets').createSignedUrl(path, 3600)
  return error ? null : data.signedUrl
}

async function withAssets(rows: Community[]): Promise<Community[]> {
  return Promise.all(rows.map(async (community) => ({
    ...community,
    member_count: Number(community.member_count ?? 0),
    icon_url: await signedAsset(community.icon_path),
    banner_url: await signedAsset(community.banner_path),
  })))
}

export async function listCommunities(options: CommunityListOptions = {}): Promise<Community[]> {
  const { data, error } = await client().rpc('apx_list_communities', {
    p_scope: options.scope ?? 'discover',
    p_search: options.search?.trim() ?? '',
    p_game: options.game ?? '',
    p_kind: options.kind ?? '',
    p_sort: options.sort ?? 'recent',
    p_limit: options.limit ?? 24,
    p_offset: options.offset ?? 0,
  })
  return withAssets(checked((data ?? []) as Community[], error, 'Communities could not be loaded'))
}

export async function getCommunity(handle: string): Promise<Community | null> {
  const { data, error } = await client().rpc('apx_get_community_context', { p_handle: handle })
  const rows = checked((data ?? []) as Community[], error, 'Community could not be loaded')
  return (await withAssets(rows))[0] ?? null
}

export async function createCommunity(input: CreateCommunityInput): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community', {
    p_name: input.name,
    p_handle: input.handle,
    p_description: input.description,
    p_kind: input.kind,
    p_visibility: input.visibility,
    p_primary_game: input.primaryGame,
    p_language: input.language,
    p_region: input.region,
    p_guidelines: input.guidelines,
    p_tags: input.tags,
  })
  return checked(data as string | null, error, 'Community could not be created')
}

export async function requestCommunityMembership(communityId: string, message = ''): Promise<'joined' | 'request_pending'> {
  const { data, error } = await client().rpc('apx_request_community_membership', { p_community_id: communityId, p_message: message })
  return checked(data as 'joined' | 'request_pending' | null, error, 'Could not join this community')
}

export async function leaveCommunity(communityId: string): Promise<void> {
  const { error } = await client().rpc('apx_leave_community', { p_community_id: communityId })
  if (error) checked(null, error, 'Could not leave this community')
}

export async function loadCommunityChannels(communityId: string): Promise<CommunityChannel[]> {
  const { data, error } = await client().from('apx_community_channels')
    .select('id,community_id,category_id,name,description,channel_type,position')
    .eq('community_id', communityId).is('archived_at', null)
    .order('position').order('created_at')
  return checked((data ?? []) as CommunityChannel[], error, 'Channels could not be loaded')
}

export async function loadCommunityCategories(communityId: string): Promise<CommunityCategory[]> {
  const { data, error } = await client().from('apx_community_categories')
    .select('id,community_id,name,position')
    .eq('community_id', communityId)
    .order('position').order('id')
  return checked((data ?? []) as CommunityCategory[], error, 'Community sections could not be loaded')
}

export async function createCommunityChannel(communityId: string, name: string, description: string, type: CommunityChannelType): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community_channel', {
    p_community_id: communityId, p_name: name, p_description: description, p_type: type,
  })
  return checked(data as string | null, error, 'Channel could not be created')
}

export async function loadCommunityMessages(channelId: string, before?: string, limit = 50): Promise<CommunityMessage[]> {
  let query = client().from('apx_community_messages')
    .select('id,community_id,channel_id,author_id,body,edited_at,deleted_at,created_at,author:profiles!apx_community_messages_author_id_fkey(id,username,display_name,avatar_url)')
    .eq('channel_id', channelId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit)
  if (before) query = query.lt('created_at', before)
  const { data, error } = await query
  const rows = checked((data ?? []) as unknown as CommunityMessage[], error, 'Messages could not be loaded')
  return rows.reverse()
}

export async function sendCommunityMessage(communityId: string, channelId: string, authorId: string, body: string): Promise<void> {
  const { error } = await client().from('apx_community_messages').insert({
    community_id: communityId, channel_id: channelId, author_id: authorId, body: body.trim(),
  })
  if (error) checked(null, error, 'Message could not be sent')
}

export async function reportCommunityMessage(messageId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('apx_report_community_message', { p_message_id: messageId, p_reason: reason })
  if (error) checked(null, error, 'Message could not be reported')
}

export async function moderateCommunityMessage(messageId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('apx_moderate_community_message', { p_message_id: messageId, p_reason: reason })
  if (error) checked(null, error, 'Message could not be removed')
}

export async function loadCommunityMembers(communityId: string): Promise<CommunityMember[]> {
  const { data, error } = await client().from('apx_community_members')
    .select('community_id,user_id,role,joined_at,profile:profiles!apx_community_members_user_id_fkey(id,username,display_name,avatar_url)')
    .eq('community_id', communityId).order('joined_at')
  return checked((data ?? []) as unknown as CommunityMember[], error, 'Members could not be loaded')
}

export async function loadCommunityRequests(communityId: string): Promise<CommunityJoinRequest[]> {
  const { data, error } = await client().from('apx_community_join_requests')
    .select('id,community_id,user_id,message,created_at,applicant:profiles!apx_community_join_requests_user_id_fkey(id,username,display_name,avatar_url)')
    .eq('community_id', communityId).eq('status', 'pending').order('created_at')
  return checked((data ?? []) as unknown as CommunityJoinRequest[], error, 'Join requests could not be loaded')
}

export async function decideCommunityRequest(requestId: string, approved: boolean, note = ''): Promise<void> {
  const { error } = await client().rpc('apx_decide_community_join_request', { p_request_id: requestId, p_approved: approved, p_note: note })
  if (error) checked(null, error, 'Join request could not be reviewed')
}

export async function getCommunityJoinContext(requestId: string): Promise<CommunityJoinContext | null> {
  const { data, error } = await client().rpc('apx_get_community_join_context', { p_request_id: requestId })
  const rows = checked((data ?? []) as CommunityJoinContext[], error, 'Community request could not be opened')
  return rows[0] ?? null
}

export async function updateCommunityMemberRole(communityId: string, userId: string, role: Exclude<CommunityRole, 'owner'>): Promise<void> {
  const { error } = await client().rpc('apx_update_community_member_role', { p_community_id: communityId, p_user_id: userId, p_role: role })
  if (error) checked(null, error, 'Member role could not be updated')
}

export async function createCommunityInvite(communityId: string, username?: string, maxUses = 1): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community_invite', {
    p_community_id: communityId, p_username: username?.trim() ?? null, p_max_uses: maxUses,
  })
  return checked(data as string | null, error, 'Invite could not be created')
}

export async function createCommunityShareLink(communityId: string, lifetime: CommunityShareLinkLifetime): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community_share_link', {
    p_community_id: communityId, p_lifetime: lifetime,
  })
  return checked(data as string | null, error, 'Community share link could not be created')
}

export async function loadCommunityShareLinks(communityId: string): Promise<CommunityShareLink[]> {
  const { data, error } = await client().from('apx_community_invites')
    .select('id,token,link_lifetime,expires_at,use_count,max_uses,created_at,revoked_at')
    .eq('community_id', communityId).is('invitee_id', null).order('created_at', { ascending: false })
  return checked((data ?? []) as CommunityShareLink[], error, 'Community share links could not be loaded')
}

export async function revokeCommunityShareLink(inviteId: string): Promise<void> {
  const { error } = await client().rpc('apx_revoke_community_share_link', { p_invite_id: inviteId })
  if (error) checked(null, error, 'Community share link could not be revoked')
}

export async function getCommunityInvite(inviteId: string): Promise<CommunityInvitePreview | null> {
  const { data, error } = await client().rpc('apx_preview_community_invite', { p_invite_id: inviteId, p_token: null })
  const rows = checked((data ?? []) as CommunityInvitePreview[], error, 'Invite could not be loaded')
  return rows[0] ?? null
}

export async function getCommunityInviteByToken(token: string): Promise<CommunityInvitePreview | null> {
  const { data, error } = await client().rpc('apx_preview_community_invite', { p_invite_id: null, p_token: token })
  const rows = checked((data ?? []) as CommunityInvitePreview[], error, 'Invite could not be loaded')
  return rows[0] ?? null
}

export async function acceptCommunityInvite(token: string): Promise<string> {
  const { data, error } = await client().rpc('apx_accept_community_invite', { p_token: token })
  return checked(data as string | null, error, 'Invite could not be accepted')
}

export async function uploadCommunityAsset(communityId: string, type: 'icon' | 'banner', file: File): Promise<string> {
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
  if (!allowedTypes.includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG, or WebP image no larger than 5 MiB.')
  }
  const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1]
  const path = `${communityId}/${type}-${crypto.randomUUID()}.${extension}`
  const { error: uploadError } = await client().storage.from('apx-community-assets').upload(path, file, {
    cacheControl: '3600', contentType: file.type, upsert: false,
  })
  if (uploadError) checked(null, uploadError, 'Community image could not be uploaded')
  const column = type === 'icon' ? 'icon_path' : 'banner_path'
  const { error: updateError } = await client().from('apx_communities').update({ [column]: path, updated_at: new Date().toISOString() }).eq('id', communityId)
  if (updateError) checked(null, updateError, 'Community image could not be saved')
  return path
}

export function subscribeToCommunityMessages(channelId: string, onChange: () => void): () => void {
  const channel = client().channel(`apx-community-messages:${channelId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_community_messages', filter: `channel_id=eq.${channelId}` }, onChange)
    .subscribe()
  return () => { void client().removeChannel(channel) }
}

export async function listCommunityEvents(communityId: string): Promise<CommunityEvent[]> {
  const { data, error } = await client().rpc('apx_list_community_events', { p_community_id: communityId, p_limit: 30, p_offset: 0 })
  return checked((data ?? []) as CommunityEvent[], error, 'Community events could not be loaded')
}

export async function createCommunityEvent(communityId: string, input: {
  title: string; description: string; type: string; game: string; startsAt: string; endsAt: string; timeZone: string; capacity: number | null
}): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community_event', {
    p_community_id: communityId, p_title: input.title, p_description: input.description, p_event_type: input.type,
    p_game: input.game, p_starts_at: input.startsAt, p_ends_at: input.endsAt, p_time_zone: input.timeZone, p_capacity: input.capacity,
  })
  return checked(data as string | null, error, 'Community event could not be created')
}

export async function rsvpCommunityEvent(eventId: string, attending: boolean): Promise<'attending' | 'waitlist' | 'not_attending'> {
  const { data, error } = await client().rpc('apx_rsvp_community_event', { p_event_id: eventId, p_attending: attending })
  return checked(data as 'attending' | 'waitlist' | 'not_attending' | null, error, 'Event response could not be saved')
}

export async function cancelCommunityEvent(eventId: string): Promise<void> {
  const { error } = await client().rpc('apx_cancel_community_event', { p_event_id: eventId })
  if (error) checked(null, error, 'Community event could not be cancelled')
}

export async function listCommunityLfg(communityId: string): Promise<CommunityLfgPost[]> {
  const { data, error } = await client().rpc('apx_list_community_lfg', { p_community_id: communityId, p_limit: 30, p_offset: 0 })
  return checked((data ?? []) as CommunityLfgPost[], error, 'Community sessions could not be loaded')
}

export async function createCommunityLfg(communityId: string, input: CreateCommunityLfgInput): Promise<string> {
  const { data, error } = await client().rpc('apx_create_community_lfg', {
    p_community_id: communityId, p_title: input.title, p_game: input.game, p_platform: input.platform, p_region: input.region,
    p_mode: input.mode, p_rank_range: input.rankRange, p_party_size: input.partySize, p_mic_required: input.micRequired,
    p_playstyle: input.playstyle, p_language: input.language, p_session_minutes: input.sessionMinutes,
    p_party_mode: input.partyMode, p_description: input.description, p_expires_hours: input.expiresHours,
  })
  return checked(data as string | null, error, 'Looking-for-group post could not be created')
}

export async function joinCommunityLfg(postId: string): Promise<'host' | 'joined' | 'requested' | 'waitlist'> {
  const { data, error } = await client().rpc('apx_join_community_lfg', { p_post_id: postId })
  return checked(data as 'host' | 'joined' | 'requested' | 'waitlist' | null, error, 'Could not join this session')
}

export async function leaveCommunityLfg(postId: string): Promise<void> {
  const { error } = await client().rpc('apx_leave_community_lfg', { p_post_id: postId })
  if (error) checked(null, error, 'Could not leave this session')
}

export async function closeCommunityLfg(postId: string): Promise<void> {
  const { error } = await client().rpc('apx_close_community_lfg', { p_post_id: postId })
  if (error) checked(null, error, 'Could not close this session')
}

export async function reportCommunityLfg(postId: string, reason: string): Promise<void> {
  const { error } = await client().rpc('apx_report_community_lfg', { p_post_id: postId, p_reason: reason })
  if (error) checked(null, error, 'Session could not be reported')
}

export async function listCommunityLfgRequests(postId: string): Promise<CommunityLfgRequest[]> {
  const { data, error } = await client().rpc('apx_list_community_lfg_requests', { p_post_id: postId })
  return checked((data ?? []) as CommunityLfgRequest[], error, 'Session requests could not be loaded')
}

export async function decideCommunityLfgRequest(postId: string, userId: string, approved: boolean): Promise<void> {
  const { error } = await client().rpc('apx_decide_community_lfg_request', { p_post_id: postId, p_user_id: userId, p_approved: approved })
  if (error) checked(null, error, 'Session request could not be reviewed')
}
