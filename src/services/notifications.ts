import type { Profile } from '../types/auth.ts'
import { supabase } from '../lib/supabase.ts'

export type NotificationKind =
  | 'friend_request_received'
  | 'friend_request_accepted'
  | 'message'
  | 'community'
  | 'community_invitation'
  | 'community_join_request'
  | 'community_join_approved'
  | 'community_join_declined'
  | 'community_lfg_request'
  | 'community_lfg_approved'
  | 'community_lfg_declined'
  | 'team_invitation'
  | 'feedback_received'
  | 'feedback_status_changed'
  | 'feedback_reply'
  | 'suggestion_status_changed'
  | 'suggestion_shipped'
  | 'release_published'
  | 'developer_bug_report'
  | 'developer_critical_bug'
  | 'developer_suggestion'
  | 'developer_feedback_reply'
  | 'economy_reward'
  | 'economy_level'
  | 'economy_achievement'
  | 'economy_purchase'
  | 'economy_event'
  | 'roadmap_update'
  | 'roadmap_release'

export type SocialNotification = {
  id: string
  recipient_id: string
  actor_id: string | null
  kind: NotificationKind
  event_id: string
  created_at: string
  read_at: string | null
  dismissed_at: string | null
  actor: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'> | null
}

type NotificationRow = Omit<SocialNotification, 'actor'> & {
  actor: SocialNotification['actor'] | SocialNotification['actor'][]
}

function client() {
  if (!supabase) throw new Error('APX is not connected to Supabase. Check the local environment configuration.')
  return supabase
}

function handleNotificationError(error: { code?: string; message: string }): never {
  if (error.code === '42P01' || error.code === 'PGRST205') {
    throw new Error('Persistent notifications are not configured yet. Review and apply the APX Social Phase 3 migration.')
  }
  throw new Error(`Notifications could not be loaded: ${error.message}`)
}

export async function loadNotifications(userId: string): Promise<SocialNotification[]> {
  const { data, error } = await client()
    .from('apx_notifications')
    .select('id,recipient_id,actor_id,kind,event_id,created_at,read_at,dismissed_at,actor:profiles!apx_notifications_actor_id_fkey(id,username,display_name,avatar_url)')
    .eq('recipient_id', userId)
    .is('dismissed_at', null)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) handleNotificationError(error)
  return ((data ?? []) as unknown as NotificationRow[]).map((row) => ({
    ...row,
    actor: Array.isArray(row.actor) ? row.actor[0] ?? null : row.actor,
  }))
}

export async function markNotificationRead(userId: string, notificationId: string): Promise<void> {
  const { error } = await client()
    .from('apx_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('recipient_id', userId)
    .is('read_at', null)
  if (error) handleNotificationError(error)
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const { error } = await client()
    .from('apx_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .is('read_at', null)
    .is('dismissed_at', null)
  if (error) handleNotificationError(error)
}

export async function dismissNotification(userId: string, notificationId: string): Promise<void> {
  const { error } = await client()
    .from('apx_notifications')
    .update({ dismissed_at: new Date().toISOString(), read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('recipient_id', userId)
    .is('dismissed_at', null)
  if (error) handleNotificationError(error)
}
