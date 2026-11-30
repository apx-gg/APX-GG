import { supabase } from '../lib/supabase.ts'

export type DeveloperReleaseItem = {
  id?: string
  item_type: 'feature' | 'improvement' | 'bug_fix' | 'known_issue'
  title: string
  summary: string
  how_to_use: string[]
  details: string[]
  position?: number
}

export type DeveloperRelease = {
  id: string
  version: string
  status: 'draft' | 'published'
  released_at: string | null
  published_at: string | null
  created_at: string
  updated_at: string
  items: DeveloperReleaseItem[]
}

export type BetaTester = {
  user_id: string
  username: string
  display_name: string
  joined_at: string
  active: boolean
  account_status: string
}

export type DeveloperProfileMatch = { user_id: string; username: string; display_name: string }
export type DeveloperMetrics = {
  open_bugs: number
  critical_bugs: number
  new_suggestions: number
  awaiting_review: number
  in_progress: number
  recently_resolved: number
  active_beta_testers: number
  current_version: string | null
}
export type DeveloperActivity = {
  id: string
  actor_username: string | null
  event_type: string
  subject: string
  details: Record<string, unknown>
  created_at: string
}

function db() {
  if (!supabase) throw new Error('APX is not connected. Try again after the connection is restored.')
  return supabase
}

function throwIfError(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === '42501') throw new Error('Developer access is required for this action.')
  if (error.code === '42P01' || error.code === '42883' || error.code === 'PGRST202') {
    throw new Error('Developer workspace data is not configured yet. Apply the APX Developer Workspace migration first.')
  }
  throw new Error('APX could not complete that developer action. Please retry.')
}

export async function loadPublicReleases(): Promise<DeveloperRelease[]> {
  const { data, error } = await db().from('apx_releases')
    .select('id,version,status,released_at,published_at,created_at,updated_at,items:apx_release_items(id,item_type,title,summary,how_to_use,details,position)')
    .eq('status', 'published').order('released_at', { ascending: false })
  throwIfError(error)
  return (data ?? []) as unknown as DeveloperRelease[]
}

export async function loadDeveloperMetrics(): Promise<DeveloperMetrics> {
  const { data, error } = await db().rpc('admin_apx_developer_metrics')
  throwIfError(error)
  const value = Array.isArray(data) ? data[0] : data
  if (!value || typeof value !== 'object') throw new Error('Developer metrics could not be loaded.')
  return value as DeveloperMetrics
}

export async function loadDeveloperReleases(): Promise<DeveloperRelease[]> {
  const { data, error } = await db().rpc('admin_list_apx_releases')
  throwIfError(error)
  return (data ?? []) as DeveloperRelease[]
}

export async function saveDeveloperRelease(release: Omit<Pick<DeveloperRelease, 'id' | 'version' | 'released_at' | 'items'>, 'id'> & { id: string | null }): Promise<string> {
  const { data, error } = await db().rpc('save_apx_release', {
    p_id: release.id,
    p_version: release.version,
    p_released_at: release.released_at,
    p_items: release.items.map(({ item_type, title, summary, how_to_use, details }) => ({ item_type, title, summary, how_to_use, details })),
  })
  throwIfError(error)
  return data as string
}

export async function publishDeveloperRelease(releaseId: string): Promise<void> {
  const { error } = await db().rpc('publish_apx_release', { p_id: releaseId })
  throwIfError(error)
}

export async function loadBetaTesters(search = '', active: boolean | null = null): Promise<BetaTester[]> {
  const { data, error } = await db().rpc('admin_list_apx_beta_testers', { p_search: search || null, p_active: active })
  throwIfError(error)
  return (data ?? []) as BetaTester[]
}

export async function searchProfilesForBeta(search: string): Promise<DeveloperProfileMatch[]> {
  const { data, error } = await db().rpc('admin_search_apx_profiles', { p_search: search })
  throwIfError(error)
  return (data ?? []) as DeveloperProfileMatch[]
}

export async function setBetaTester(userId: string, active: boolean): Promise<void> {
  const { error } = await db().rpc('set_apx_beta_tester', { p_user_id: userId, p_active: active })
  throwIfError(error)
}

export async function loadDeveloperActivity(): Promise<DeveloperActivity[]> {
  const { data, error } = await db().rpc('admin_list_apx_developer_activity')
  throwIfError(error)
  return (data ?? []) as DeveloperActivity[]
}
