import { supabase } from '../lib/supabase.ts'

export type ManualPresenceStatus = 'online' | 'away' | 'looking_for_match' | 'in_lobby' | 'in_match'
export type VisiblePresenceStatus = ManualPresenceStatus | 'offline'

export type PresencePreference = {
  user_id: string
  status: ManualPresenceStatus
  appear_offline: boolean
  updated_at: string
}

export type PresenceSession = {
  status: ManualPresenceStatus
  last_activity_at: string
  last_heartbeat_at: string
  activity_label?: 'Surfing APX' | null
  game_id: null
  game_state: null
}

function client() {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  return supabase
}

function explainPresenceError(error: { code?: string; message: string }): never {
  if (error.code === '42P01' || error.code === 'PGRST205') {
    throw new Error('Player presence is not configured yet. Review and apply the APX Social Phase 3 migration.')
  }
  throw new Error(`Presence could not be updated: ${error.message}`)
}

export async function loadPresencePreference(userId: string): Promise<PresencePreference> {
  const database = client()
  const { data, error } = await database
    .from('apx_presence_preferences')
    .select('user_id,status,appear_offline,updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) explainPresenceError(error)
  if (data) return data as PresencePreference

  const { data: created, error: createError } = await database
    .from('apx_presence_preferences')
    .insert({ user_id: userId })
    .select('user_id,status,appear_offline,updated_at')
    .single()
  if (createError) explainPresenceError(createError)
  return created as PresencePreference
}

export async function savePresencePreference(
  userId: string,
  update: Pick<PresencePreference, 'status' | 'appear_offline'>,
): Promise<void> {
  // Keep the immutable user_id out of the UPDATE payload. The database grants
  // users permission to change only their status and privacy preference.
  const { data, error } = await client()
    .from('apx_presence_preferences')
    .update(update)
    .eq('user_id', userId)
    .select('user_id')
    .maybeSingle()
  if (error) explainPresenceError(error)
  if (!data) throw new Error('Your presence settings were not found. Refresh APX and try again.')
}

export async function loadPresenceVisibleUserIds(userId: string): Promise<string[]> {
  const database = client()
  const [leftFriends, rightFriends, incoming, outgoing, ownBlocks] = await Promise.all([
    database.from('friendships').select('user_one_id,user_two_id').eq('user_one_id', userId),
    database.from('friendships').select('user_one_id,user_two_id').eq('user_two_id', userId),
    database.from('friend_requests').select('requester_id').eq('recipient_id', userId),
    database.from('friend_requests').select('recipient_id').eq('requester_id', userId),
    database.from('user_blocks').select('blocked_id').eq('blocker_id', userId),
  ])
  const results = [leftFriends, rightFriends, incoming, outgoing, ownBlocks]
  const failed = results.find((result) => result.error)
  if (failed?.error) explainPresenceError(failed.error)

  const blocked = new Set((ownBlocks.data ?? []).map((row) => row.blocked_id))
  const ids = new Set<string>()
  for (const row of leftFriends.data ?? []) ids.add(row.user_two_id)
  for (const row of rightFriends.data ?? []) ids.add(row.user_one_id)
  for (const row of incoming.data ?? []) ids.add(row.requester_id)
  for (const row of outgoing.data ?? []) ids.add(row.recipient_id)
  ids.delete(userId)
  for (const id of blocked) ids.delete(id)
  return [...ids]
}

export function effectivePresence(
  sessions: PresenceSession[],
  now = Date.now(),
): VisiblePresenceStatus {
  if (sessions.length === 0) return 'offline'
  const active = sessions
    .filter((session) => now - new Date(session.last_activity_at).getTime() < 30 * 60_000)
    .map((session) => session.status)
  if (active.length === 0) return 'away'

  const priority: ManualPresenceStatus[] = [
    'looking_for_match',
    'in_lobby',
    'in_match',
    'online',
    'away',
  ]
  return priority.find((status) => active.includes(status)) ?? 'online'
}

export function effectivePresenceActivity(
  sessions: PresenceSession[],
  now = Date.now(),
): string | null {
  if (effectivePresence(sessions, now) !== 'online') return null
  return sessions
    .filter((session) => session.status === 'online'
      && session.activity_label
      && now - new Date(session.last_activity_at).getTime() < 30 * 60_000)
    .sort((left, right) => Date.parse(right.last_activity_at) - Date.parse(left.last_activity_at))[0]
    ?.activity_label ?? null
}
