export type RoadmapStatus =
  | 'not_started'
  | 'in_progress'
  | 'testing'
  | 'community_beta'
  | 'released'
  | 'on_hold'

export const ROADMAP_STATUS: Record<RoadmapStatus, { label: string; color: string; icon: string }> = {
  not_started: { label: 'Not started', color: '#EF4444', icon: 'circle' },
  in_progress: { label: 'In progress', color: '#EAB308', icon: 'loader-circle' },
  testing: { label: 'Testing', color: '#3B82F6', icon: 'flask-conical' },
  community_beta: { label: 'Community beta', color: '#A855F7', icon: 'users' },
  released: { label: 'Released', color: '#22C55E', icon: 'check-circle-2' },
  on_hold: { label: 'On hold', color: '#71717A', icon: 'pause-circle' },
}

export const ROADMAP_STATUSES = Object.keys(ROADMAP_STATUS) as RoadmapStatus[]

export const ROADMAP_SUPPORT_MESSAGES = [
  'See what we’re building next.',
  'The future of APX starts with you.',
  'Every update brings us closer.',
  'Watch APX evolve.',
  'Your feedback shapes what comes next.',
  'Built by gamers. Shaped by the community.',
  'From an idea to your everyday experience.',
] as const

export function resolveRoadmapSupportMessage(storedMessage: string | null, randomIndex: number) {
  if (storedMessage && ROADMAP_SUPPORT_MESSAGES.includes(storedMessage as typeof ROADMAP_SUPPORT_MESSAGES[number])) {
    return storedMessage
  }
  const index = Math.abs(Math.trunc(randomIndex)) % ROADMAP_SUPPORT_MESSAGES.length
  return ROADMAP_SUPPORT_MESSAGES[index]!
}

export const ROADMAP_CATEGORIES = [
  'APX Social', 'APX Communities', 'APX Teams', 'APX Intel', 'APX Performance',
  'APX AI', 'APX Store', 'APX Studio', 'APX Desktop', 'Security',
  'Accessibility', 'Performance improvements', 'General improvements',
] as const

export const ROADMAP_ICONS = [
  'sparkles', 'users', 'message-square', 'shield', 'gamepad-2',
  'chart-no-axes-combined', 'monitor', 'lightbulb', 'rocket', 'wrench', 'zap', 'trophy',
] as const

export type RoadmapFeature = {
  id: string
  title: string
  slug: string
  short_description: string
  description: string
  category: string
  status: RoadmapStatus
  icon: typeof ROADMAP_ICONS[number]
  cover_asset: string | null
  priority: number
  is_featured: boolean
  is_published: boolean
  voting_enabled: boolean
  release_window: string | null
  release_reference: string | null
  created_by?: string | null
  updated_by?: string | null
  created_at: string
  updated_at: string
  published_at: string | null
  released_at: string | null
  archived_at: string | null
}

export type RoadmapTask = {
  id: string
  feature_id: string
  title: string
  description: string
  status: RoadmapStatus
  display_order: number
  is_public: boolean
  public_note: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export type RoadmapUpdate = {
  id: string
  feature_id: string
  author_id: string | null
  author_name: string | null
  author_username: string | null
  title: string
  body: string
  is_published: boolean
  published_at: string | null
  created_at: string
  updated_at: string
}

export type RoadmapFollowPreferences = { status: boolean; updates: boolean; release: boolean }
export type RoadmapRecord = RoadmapFeature & {
  tasks: RoadmapTask[]
  updates: RoadmapUpdate[]
  vote_count: number
  has_voted: boolean
  is_following: boolean
  notification_preferences: RoadmapFollowPreferences
}

export function calculateRoadmapProgress(tasks: ReadonlyArray<{ status: RoadmapStatus }>) {
  const total = tasks.length
  const completed = tasks.filter((task) => task.status === 'released').length
  return { total, completed, percentage: total === 0 ? null : Math.round((completed / total) * 100) }
}

export function slugifyRoadmapTitle(title: string) {
  return title.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120)
}
