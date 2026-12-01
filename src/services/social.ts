import type { GameId } from '../types/index.ts'
import type { Profile } from '../types/auth.ts'
import { supabase } from '../lib/supabase.ts'

export type ProfileGame = {
  user_id: string
  game_id: GameId
  is_main: boolean
  platform: string | null
  in_game_username: string | null
  last_played_at: string | null
  updated_at: string
}

export type PlayerProfile = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url' | 'banner_url' | 'bio' | 'created_at'> & {
  team_badge_team_id: string | null
  games: ProfileGame[]
}

export type PlayerRequest = {
  id: string
  created_at: string
  player: PlayerProfile
}

export type SocialOverview = {
  friends: PlayerProfile[]
  favoriteIds: string[]
  incoming: PlayerRequest[]
  outgoing: PlayerRequest[]
  blocked: PlayerProfile[]
}

export type RelationshipStatus =
  | 'self'
  | 'none'
  | 'friends'
  | 'incoming_request'
  | 'outgoing_request'
  | 'blocked'

type RequestRow = {
  id: string
  requester_id: string
  recipient_id: string
  created_at: string
}

type FriendshipRow = {
  user_one_id: string
  user_two_id: string
}

type BlockRow = {
  blocker_id: string
  blocked_id: string
}

function needsProfileGamesExtension(error: { message: string; code?: string }): boolean {
  return error.code === '42703'
    || error.code === 'PGRST204'
    || /column .* (does not exist|not found)|could not find .* column/i.test(error.message)
}

function needsProfileColumn(error: { message: string; code?: string }, column: string): boolean {
  return (error.code === '42703' || error.code === 'PGRST204') && new RegExp(column, 'i').test(error.message)
}

function withProfileDefaults<T extends Record<string, unknown>>(rows: T[]): (T & { banner_url: string | null; bio: string | null; team_badge_team_id: string | null })[] {
  return rows.map((row) => ({
    ...row,
    banner_url: (row.banner_url as string | null | undefined) ?? null,
    bio: (row.bio as string | null | undefined) ?? null,
    team_badge_team_id: (row.team_badge_team_id as string | null | undefined) ?? null,
  }))
}

type ProfileFilters = { ids?: string[]; username?: string; search?: { term: string; currentUserId: string; limit: number } }

async function selectPlayerProfiles(filters: ProfileFilters) {
  let includeBanner = true
  let includeBio = true
  let includeTeamBadge = true
  while (true) {
    const columns = `id, username, display_name, avatar_url${includeBanner ? ', banner_url' : ''}${includeBio ? ', bio' : ''}${includeTeamBadge ? ', team_badge_team_id' : ''}, created_at`
    let query = db().from('profiles').select(columns)
    if (filters.ids) query = query.in('id', filters.ids)
    if (filters.username) query = query.eq('username', filters.username)
    if (filters.search) {
      query = query.ilike('username', `%${filters.search.term}%`)
        .neq('id', filters.search.currentUserId)
        .order('username')
        .limit(filters.search.limit)
    }
    const result = await query
    if (!result.error) {
      return { rows: withProfileDefaults((result.data ?? []) as unknown as Record<string, unknown>[]), error: null }
    }
    if (includeBanner && needsProfileColumn(result.error, 'banner_url')) {
      includeBanner = false
      continue
    }
    if (includeBio && needsProfileColumn(result.error, 'bio')) {
      includeBio = false
      continue
    }
    if (includeTeamBadge && needsProfileColumn(result.error, 'team_badge_team_id')) {
      includeTeamBadge = false
      continue
    }
    return { rows: [], error: result.error }
  }
}

function db() {
  if (!supabase) throw new Error('APX is not connected to Supabase. Check the local environment configuration.')
  return supabase
}

function fail(error: { message: string; code?: string; details?: string | null }, context: string): never {
  if (error.code === '42501') throw new Error('This player is blocked or the requested action is unavailable.')
  if (error.code === '23505') throw new Error(error.message)
  if (error.message.includes('profile_games_supported_game') || error.details?.includes('profile_games_supported_game')) {
    throw new Error('This game is not enabled yet. The APX Social profile-games migration must be applied.')
  }
  if (error.message.includes('profile_games') || error.message.includes('set_main_profile_game') || error.message.includes('profile_games_supported_game')) {
    throw new Error('Game profile settings are not enabled yet. The APX Social profile-games migration must be applied.')
  }
  throw new Error(`${context}: ${error.message}`)
}

async function loadPlayers(ids: string[]): Promise<PlayerProfile[]> {
  const uniqueIds = [...new Set(ids)]
  if (uniqueIds.length === 0) return []
  const client = db()
  const [profileResult, fullGames] = await Promise.all([
    selectPlayerProfiles({ ids: uniqueIds }),
    client.from('profile_games')
      .select('user_id, game_id, is_main, platform, in_game_username, last_played_at, updated_at')
      .in('user_id', uniqueIds).order('is_main', { ascending: false }).order('game_id'),
  ])
  if (profileResult.error) fail(profileResult.error, 'Could not load player profiles')
  const profiles = profileResult.rows
  let gameRows: unknown[] | null = fullGames.data as unknown[] | null
  if (fullGames.error) {
    if (!needsProfileGamesExtension(fullGames.error)) fail(fullGames.error, 'Could not load player games')
    const legacyGames = await client.from('profile_games').select('user_id, game_id').in('user_id', uniqueIds).order('game_id')
    if (legacyGames.error) fail(legacyGames.error, 'Could not load player games')
    gameRows = legacyGames.data as unknown[] | null
  }

  const gamesByUser = new Map<string, ProfileGame[]>()
  for (const source of gameRows ?? []) {
    const row = source as Partial<ProfileGame> & { user_id: string; game_id: GameId }
    const normalized: ProfileGame = {
      user_id: row.user_id,
      game_id: row.game_id,
      is_main: row.is_main ?? false,
      platform: row.platform ?? null,
      in_game_username: row.in_game_username ?? null,
      last_played_at: row.last_played_at ?? null,
      updated_at: row.updated_at ?? '',
    }
    const current = gamesByUser.get(normalized.user_id) ?? []
    current.push(normalized)
    gamesByUser.set(normalized.user_id, current)
  }
  return (profiles as unknown as Omit<PlayerProfile, 'games'>[]).map((profile) => ({
    ...profile,
    games: gamesByUser.get(profile.id) ?? [],
  }))
}

async function requestViews(rows: RequestRow[], playerIdField: 'requester_id' | 'recipient_id'): Promise<PlayerRequest[]> {
  const players = await loadPlayers(rows.map((row) => row[playerIdField]))
  const playersById = new Map(players.map((player) => [player.id, player]))
  return rows.flatMap((row) => {
    const player = playersById.get(row[playerIdField])
    return player ? [{ id: row.id, created_at: row.created_at, player }] : []
  })
}

export async function searchPlayers(query: string, currentUserId: string, limit = 12): Promise<PlayerProfile[]> {
  const term = query.trim().toLowerCase()
  if (term.length < 2) return []
  const safeTerm = term.replaceAll('\\', '\\\\').replace(/[%_]/g, '\\$&')
  const { rows, error } = await selectPlayerProfiles({ search: { term: safeTerm, currentUserId, limit } })
  if (error) fail(error, 'Player search failed')
  const profiles = rows as unknown as Omit<PlayerProfile, 'games'>[]
  const players = await loadPlayers(profiles.map((profile) => profile.id))
  const ordered = new Map(players.map((player) => [player.id, player]))
  return profiles.flatMap((profile) => {
    const player = ordered.get(profile.id)
    return player ? [player] : []
  })
}

export async function getPublicPlayer(username: string): Promise<PlayerProfile | null> {
  const { rows, error } = await selectPlayerProfiles({ username: username.trim().toLowerCase() })
  if (error) fail(error, 'Could not load this player')
  if (!rows[0]) return null
  const [player] = await loadPlayers([rows[0].id as string])
  return player ?? null
}

export async function loadProfileGames(userId: string): Promise<ProfileGame[]> {
  const client = db()
  const { data, error } = await client
    .from('profile_games')
    .select('user_id, game_id, is_main, platform, in_game_username, last_played_at, updated_at')
    .eq('user_id', userId)
    .order('is_main', { ascending: false })
    .order('game_id')
  if (error) {
    if (!needsProfileGamesExtension(error)) fail(error, 'Could not load your game list')
    const legacy = await client.from('profile_games').select('user_id,game_id').eq('user_id', userId).order('game_id')
    if (legacy.error) fail(legacy.error, 'Could not load your game list')
    return ((legacy.data ?? []) as unknown as { user_id: string; game_id: GameId }[]).map((row) => ({
      ...row,
      is_main: false,
      platform: null,
      in_game_username: null,
      last_played_at: null,
      updated_at: '',
    }))
  }
  return (data ?? []) as unknown as ProfileGame[]
}

export async function loadSocialOverview(userId: string): Promise<SocialOverview> {
  const client = db()
  const [leftFriends, rightFriends, incomingRows, outgoingRows, blockRows, favoriteRows] = await Promise.all([
    client.from('friendships').select('user_one_id,user_two_id').eq('user_one_id', userId),
    client.from('friendships').select('user_one_id,user_two_id').eq('user_two_id', userId),
    client.from('friend_requests').select('id,requester_id,recipient_id,created_at').eq('recipient_id', userId).order('created_at', { ascending: false }),
    client.from('friend_requests').select('id,requester_id,recipient_id,created_at').eq('requester_id', userId).order('created_at', { ascending: false }),
    client.from('user_blocks').select('blocker_id,blocked_id').eq('blocker_id', userId),
    client.from('apx_friend_favorites').select('friend_id').eq('owner_id', userId),
  ])
  for (const [result, label] of [
    [leftFriends, 'Could not load friends'],
    [rightFriends, 'Could not load friends'],
    [incomingRows, 'Could not load incoming requests'],
    [outgoingRows, 'Could not load outgoing requests'],
    [blockRows, 'Could not load blocked players'],
    [favoriteRows, 'Could not load favorite friends'],
  ] as const) {
    if (result.error) fail(result.error, label)
  }

  const friendRows = [
    ...((leftFriends.data ?? []) as unknown as FriendshipRow[]),
    ...((rightFriends.data ?? []) as unknown as FriendshipRow[]),
  ]
  const friendIds = friendRows.map((row) => row.user_one_id === userId ? row.user_two_id : row.user_one_id)
  const requestsIn = (incomingRows.data ?? []) as unknown as RequestRow[]
  const requestsOut = (outgoingRows.data ?? []) as unknown as RequestRow[]
  const blocks = (blockRows.data ?? []) as unknown as BlockRow[]
  const [friends, incoming, outgoing, blocked] = await Promise.all([
    loadPlayers(friendIds),
    requestViews(requestsIn, 'requester_id'),
    requestViews(requestsOut, 'recipient_id'),
    loadPlayers(blocks.map((block) => block.blocked_id)),
  ])
  return { friends, incoming, outgoing, blocked, favoriteIds: ((favoriteRows.data ?? []) as { friend_id: string }[]).map((row) => row.friend_id) }
}

export async function setFriendFavorite(userId: string, friendId: string, favorite: boolean): Promise<void> {
  if (!userId || userId === friendId) throw new Error('You can only favorite another player who is your friend.')
  const client = db()
  if (favorite) {
    const { data: relationship, error: relationshipError } = await client
      .from('friendships').select('user_one_id').eq('user_one_id', userId).eq('user_two_id', friendId).maybeSingle()
    if (relationshipError) fail(relationshipError, 'Could not verify friendship')
    if (!relationship) {
      const { data: reverse, error: reverseError } = await client
        .from('friendships').select('user_two_id').eq('user_two_id', userId).eq('user_one_id', friendId).maybeSingle()
      if (reverseError) fail(reverseError, 'Could not verify friendship')
      if (!reverse) throw new Error('Only current friends can be added to favorites.')
    }
    const { error } = await client.from('apx_friend_favorites').insert({ owner_id: userId, friend_id: friendId })
    if (error && error.code !== '23505') fail(error, 'Could not favorite friend')
    return
  }
  const { error } = await client.from('apx_friend_favorites').delete().eq('owner_id', userId).eq('friend_id', friendId)
  if (error) fail(error, 'Could not remove friend from favorites')
}

export async function getRelationshipStatus(userId: string, targetId: string): Promise<RelationshipStatus> {
  const { data, error } = await db().rpc('get_player_relationship_status', { p_target_user_id: targetId })
  if (!error && typeof data === 'string') return data as RelationshipStatus

  // The Phase 2 extension migration is local until it is explicitly approved.
  // This fallback keeps the Phase 1 relationship actions usable meanwhile.
  const client = db()
  const [friendOne, friendTwo, incoming, outgoing, ownBlock] = await Promise.all([
    client.from('friendships').select('user_one_id').eq('user_one_id', userId).eq('user_two_id', targetId).maybeSingle(),
    client.from('friendships').select('user_two_id').eq('user_two_id', userId).eq('user_one_id', targetId).maybeSingle(),
    client.from('friend_requests').select('id').eq('requester_id', targetId).eq('recipient_id', userId).maybeSingle(),
    client.from('friend_requests').select('id').eq('requester_id', userId).eq('recipient_id', targetId).maybeSingle(),
    client.from('user_blocks').select('blocker_id').eq('blocker_id', userId).eq('blocked_id', targetId).maybeSingle(),
  ])
  if ([friendOne, friendTwo, incoming, outgoing, ownBlock].some((result) => result.error)) {
    fail((friendOne.error ?? friendTwo.error ?? incoming.error ?? outgoing.error ?? ownBlock.error)!, 'Could not load relationship status')
  }
  if (ownBlock.data) return 'blocked'
  if (friendOne.data || friendTwo.data) return 'friends'
  if (incoming.data) return 'incoming_request'
  if (outgoing.data) return 'outgoing_request'
  if (!error) return 'none'
  return 'none'
}

export async function sendFriendRequest(targetId: string): Promise<void> {
  const { error } = await db().rpc('send_friend_request', { p_recipient_id: targetId })
  if (error) fail(error, 'Could not send friend request')
}

export async function acceptFriendRequest(requestId: string): Promise<void> {
  const { error } = await db().rpc('accept_friend_request', { p_request_id: requestId })
  if (error) fail(error, 'Could not accept friend request')
}

export async function declineFriendRequest(requestId: string): Promise<void> {
  const { error } = await db().rpc('decline_friend_request', { p_request_id: requestId })
  if (error) fail(error, 'Could not decline friend request')
}

export async function cancelFriendRequest(requestId: string): Promise<void> {
  const { error } = await db().rpc('cancel_friend_request', { p_request_id: requestId })
  if (error) fail(error, 'Could not cancel friend request')
}

export async function removeFriend(targetId: string): Promise<void> {
  const { error } = await db().rpc('remove_friend', { p_friend_user_id: targetId })
  if (error) fail(error, 'Could not remove friend')
}

export async function blockPlayer(targetId: string): Promise<void> {
  const { error } = await db().rpc('block_user', { p_blocked_user_id: targetId })
  if (error) fail(error, 'Could not block player')
}

export async function unblockPlayer(targetId: string): Promise<void> {
  const { error } = await db().rpc('unblock_user', { p_blocked_user_id: targetId })
  if (error) fail(error, 'Could not unblock player')
}

export async function addProfileGame(userId: string, gameId: GameId, setMain: boolean): Promise<boolean> {
  const { error } = await db().from('profile_games').insert({ user_id: userId, game_id: gameId })
  if (error) fail(error, 'Could not add game')
  if (setMain) {
    const { error: mainError } = await db().rpc('set_main_profile_game', { p_game_id: gameId })
    if (mainError) {
      // The Phase 1 schema supports game selection, but main-game designation
      // arrives in the local Phase 2 migration. Keep the valid selection in
      // Phase 1 rather than undoing it when that optional RPC is absent.
      if (mainError.code === 'PGRST202' || mainError.code === '42883') return false
      await db().from('profile_games').delete().eq('user_id', userId).eq('game_id', gameId)
      fail(mainError, 'Could not select main game')
    }
    return true
  }
  return false
}

export async function removeProfileGame(userId: string, gameId: GameId): Promise<void> {
  const { error } = await db().from('profile_games').delete().eq('user_id', userId).eq('game_id', gameId)
  if (error) fail(error, 'Could not remove game')
}

export async function setMainProfileGame(gameId: GameId): Promise<void> {
  const { error } = await db().rpc('set_main_profile_game', { p_game_id: gameId })
  if (error) fail(error, 'Could not change main game')
}

export async function updateProfileGame(
  userId: string,
  gameId: GameId,
  fields: Pick<ProfileGame, 'platform' | 'in_game_username' | 'last_played_at'>,
): Promise<void> {
  const { data, error } = await db()
    .from('profile_games')
    .update(fields)
    .eq('user_id', userId)
    .eq('game_id', gameId)
    .select('game_id')
    .maybeSingle()
  if (error) fail(error, 'Could not update game details')
  if (!data) throw new Error('This game is no longer on your profile. Refresh and try again.')
}
