import { supabase } from '../lib/supabase.ts'
import type { RoadmapFeature, RoadmapFollowPreferences, RoadmapRecord, RoadmapTask, RoadmapUpdate, RoadmapStatus } from '../lib/roadmap.ts'

const emptyPreferences: RoadmapFollowPreferences = { status: true, updates: true, release: true }

function client() {
  if (!supabase) throw new Error('APX is not connected. Try again after the connection is restored.')
  return supabase
}

function throwIfError(error: { code?: string; message: string } | null): void {
  if (!error) return
  if (error.code === '42501') throw new Error('Your account is not allowed to make that roadmap change.')
  if (error.code === '42P01' || error.code === '42883' || error.code === 'PGRST202' || error.code === 'PGRST205') {
    throw new Error('The APX Roadmap database migration is not installed yet.')
  }
  throw new Error(error.message || 'APX could not load the roadmap. Please try again.')
}

export async function loadRoadmap({ includeDrafts = false }: { includeDrafts?: boolean } = {}): Promise<RoadmapRecord[]> {
  const db = client()
  let featureQuery = db.from('apx_roadmap_features')
    .select('id,title,slug,short_description,description,category,status,icon,cover_asset,priority,is_featured,is_published,voting_enabled,release_window,release_reference,created_at,updated_at,published_at,released_at,archived_at')
    .is('archived_at', null)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: false })
  if (!includeDrafts) featureQuery = featureQuery.eq('is_published', true)
  const { data: featureRows, error: featureError } = await featureQuery
  throwIfError(featureError)
  const features = (featureRows ?? []) as RoadmapFeature[]
  if (features.length === 0) return []

  const ids = features.map((feature) => feature.id)
  const [taskResult, updateResult, voteResult, followResult] = await Promise.all([
    db.from('apx_roadmap_tasks').select('id,feature_id,title,description,status,display_order,is_public,public_note,completed_at,created_at,updated_at').in('feature_id', ids).order('display_order').order('created_at'),
    db.from('apx_roadmap_updates').select('id,feature_id,author_id,title,body,is_published,published_at,created_at,updated_at').in('feature_id', ids).eq('is_published', true).order('published_at', { ascending: false }),
    db.rpc('get_apx_roadmap_vote_state', { p_feature_ids: ids }),
    db.from('apx_roadmap_follows').select('feature_id,user_id,notification_preferences').order('created_at', { ascending: false }),
  ])
  throwIfError(taskResult.error); throwIfError(updateResult.error); throwIfError(voteResult.error); throwIfError(followResult.error)

  const tasks = (taskResult.data ?? []) as RoadmapTask[]
  const updates = (updateResult.data ?? []) as Omit<RoadmapUpdate, 'author_name' | 'author_username'>[]
  const votes = (voteResult.data ?? []) as { feature_id: string; vote_count: number; has_voted: boolean }[]
  const follows = (followResult.data ?? []) as { feature_id: string; user_id: string; notification_preferences: Partial<RoadmapFollowPreferences> }[]
  const authors = [...new Set(updates.map((update) => update.author_id).filter((id): id is string => Boolean(id)))]
  const profileNames = new Map<string, { display_name: string; username: string }>()
  if (authors.length) {
    const { data } = await db.from('profiles').select('id,display_name,username').in('id', authors)
    for (const row of data ?? []) profileNames.set(row.id, { display_name: row.display_name, username: row.username })
  }

  const tasksByFeature = new Map<string, RoadmapTask[]>()
  for (const task of tasks) tasksByFeature.set(task.feature_id, [...(tasksByFeature.get(task.feature_id) ?? []), task])
  const updatesByFeature = new Map<string, RoadmapUpdate[]>()
  for (const update of updates) {
    const author = update.author_id ? profileNames.get(update.author_id) : undefined
    const hydrated = { ...update, author_name: author?.display_name ?? null, author_username: author?.username ?? null }
    updatesByFeature.set(update.feature_id, [...(updatesByFeature.get(update.feature_id) ?? []), hydrated])
  }
  const voteByFeature = new Map(votes.map((vote) => [vote.feature_id, vote]))
  const followByFeature = new Map(follows.map((follow) => [follow.feature_id, follow]))

  return features.map((feature) => {
    const vote = voteByFeature.get(feature.id)
    const follow = followByFeature.get(feature.id)
    return {
      ...feature,
      tasks: tasksByFeature.get(feature.id) ?? [],
      updates: updatesByFeature.get(feature.id) ?? [],
      vote_count: Number(vote?.vote_count ?? 0),
      has_voted: vote?.has_voted ?? false,
      is_following: Boolean(follow),
      notification_preferences: { ...emptyPreferences, ...(follow?.notification_preferences ?? {}) },
    }
  })
}

export async function toggleRoadmapVote(featureId: string): Promise<boolean> {
  const { data, error } = await client().rpc('toggle_apx_roadmap_vote', { p_feature_id: featureId })
  throwIfError(error)
  return data === true
}

export async function toggleRoadmapFollow(featureId: string): Promise<boolean> {
  const { data, error } = await client().rpc('toggle_apx_roadmap_follow', { p_feature_id: featureId })
  throwIfError(error)
  return data === true
}

export async function setRoadmapFollowPreferences(featureId: string, preferences: RoadmapFollowPreferences): Promise<void> {
  const { error } = await client().rpc('set_apx_roadmap_follow_preferences', { p_feature_id: featureId, p_preferences: preferences })
  throwIfError(error)
}

export async function saveRoadmapFeature(feature: Partial<RoadmapFeature> & Pick<RoadmapFeature, 'title' | 'slug' | 'category' | 'status'> & { archived?: boolean }): Promise<string> {
  const { data, error } = await client().rpc('admin_save_apx_roadmap_feature', { p_feature: feature })
  throwIfError(error)
  if (typeof data !== 'string') throw new Error('The roadmap draft could not be confirmed as saved.')
  return data
}

export async function publishRoadmapFeature(featureId: string): Promise<void> {
  const { error } = await client().rpc('admin_publish_apx_roadmap_feature', { p_feature_id: featureId })
  throwIfError(error)
}

export async function saveRoadmapTask(task: { id?: string | null; feature_id: string; title: string; description: string; status: RoadmapStatus; display_order: number; is_public: boolean; public_note: string | null }): Promise<string> {
  const { data, error } = await client().rpc('admin_save_apx_roadmap_task', {
    p_id: task.id || null, p_feature_id: task.feature_id, p_title: task.title, p_description: task.description,
    p_status: task.status, p_display_order: task.display_order, p_is_public: task.is_public, p_public_note: task.public_note,
  })
  throwIfError(error)
  if (typeof data !== 'string') throw new Error('The checklist item could not be confirmed as saved.')
  return data
}

export async function deleteRoadmapTask(taskId: string): Promise<void> {
  const { error } = await client().rpc('admin_delete_apx_roadmap_task', { p_id: taskId })
  throwIfError(error)
}

export async function publishRoadmapUpdate(featureId: string, title: string, body: string): Promise<void> {
  const { error } = await client().rpc('admin_publish_apx_roadmap_update', { p_feature_id: featureId, p_title: title, p_body: body })
  throwIfError(error)
}

export function subscribeToRoadmap(onChange: () => void) {
  const db = client()
  const channel = db.channel('apx-public-roadmap')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_roadmap_features' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_roadmap_tasks' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_roadmap_updates' }, onChange)
    .subscribe()
  return () => { void db.removeChannel(channel) }
}
