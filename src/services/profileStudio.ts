import { supabase } from '../lib/supabase.ts'

export const PROFILE_STUDIO_ACCENTS = [
  { id: 'crimson', label: 'APX Crimson', value: '#dc123b' },
  { id: 'arctic', label: 'Arctic White', value: '#d8e1ef' },
  { id: 'electric', label: 'Electric Blue', value: '#4287f5' },
  { id: 'violet', label: 'Violet', value: '#9a6bff' },
  { id: 'emerald', label: 'Emerald', value: '#39bd89' },
  { id: 'amber', label: 'Amber', value: '#e7a23b' },
  { id: 'graphite', label: 'Graphite', value: '#a7a7ad' },
  { id: 'rose', label: 'Rose', value: '#ef7293' },
] as const

export const PROFILE_STUDIO_BACKGROUNDS = [
  { id: 'midnight', label: 'Midnight', value: 'radial-gradient(ellipse at 50% 0%, #1d2028 0%, #101115 46%, #09090b 100%)' },
  { id: 'crimson-eclipse', label: 'Crimson Eclipse', value: 'radial-gradient(ellipse at 82% 2%, rgba(150,13,41,.38), transparent 43%), linear-gradient(145deg,#171216,#0b0b0d 62%)' },
  { id: 'obsidian', label: 'Obsidian', value: 'linear-gradient(145deg,#181819,#09090a 75%)' },
  { id: 'frost', label: 'Frost', value: 'radial-gradient(ellipse at 80% 0%,rgba(80,133,200,.2),transparent 48%),linear-gradient(145deg,#161b22,#0a0c10 72%)' },
  { id: 'aurora', label: 'Aurora', value: 'radial-gradient(ellipse at 88% 0%,rgba(53,151,120,.22),transparent 44%),radial-gradient(ellipse at 5% 55%,rgba(87,69,157,.16),transparent 46%),#0b0c0f' },
  { id: 'deep-space', label: 'Deep Space', value: 'radial-gradient(ellipse at 75% 0%,rgba(72,68,145,.3),transparent 45%),linear-gradient(155deg,#14131c,#08080b 75%)' },
  { id: 'minimal-gradient', label: 'Minimal Gradient', value: 'linear-gradient(150deg,#202024,#101012 53%,#09090a)' },
  { id: 'solid-black', label: 'Solid Black', value: '#080809' },
] as const

export const PROFILE_STUDIO_LAYOUTS = [
  { id: 'classic', label: 'Classic', description: 'A balanced player profile.' },
  { id: 'minimal', label: 'Minimal', description: 'Identity and about first.' },
  { id: 'competitive', label: 'Competitive', description: 'Games and team identity first.' },
  { id: 'creator', label: 'Creator', description: 'A clean profile for your APX presence.' },
  { id: 'showcase', label: 'Showcase', description: 'Bring your badges and milestones forward.' },
] as const

export type ProfileLayout = typeof PROFILE_STUDIO_LAYOUTS[number]['id']
export type ProfileModule = 'about' | 'favorite_games' | 'team_badge' | 'achievements'
export type ProfileStudioSettings = {
  layout: ProfileLayout
  accent_color: string
  background_id: typeof PROFILE_STUDIO_BACKGROUNDS[number]['id']
  banner_overlay: number
  module_order: ProfileModule[]
  module_visibility: Record<ProfileModule, boolean>
}

export const DEFAULT_PROFILE_STUDIO_SETTINGS: ProfileStudioSettings = {
  layout: 'classic',
  accent_color: '#dc123b',
  background_id: 'midnight',
  banner_overlay: 34,
  module_order: ['about', 'favorite_games', 'team_badge', 'achievements'],
  module_visibility: { about: true, favorite_games: true, team_badge: true, achievements: true },
}

export type ProfileStudioDraft = ProfileStudioSettings & { username: string; display_name: string; bio: string }
export type UsernameChangeStatus = {
  free_change_available: boolean
  paid_change_credits: number
  change_price_cents: number
}

export async function loadUsernameChangeStatus(): Promise<UsernameChangeStatus> {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  const { data, error } = await supabase.rpc('get_apx_username_change_status')
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') throw new Error('Username change eligibility could not be confirmed.')
  const value = row as Record<string, unknown>
  if (typeof value.free_change_available !== 'boolean') throw new Error('Username change eligibility could not be confirmed.')
  return {
    free_change_available: value.free_change_available,
    paid_change_credits: typeof value.paid_change_credits === 'number' ? value.paid_change_credits : 0,
    change_price_cents: typeof value.change_price_cents === 'number' ? value.change_price_cents : 100,
  }
}

export async function startUsernameChangeCheckout(): Promise<{ status: 'checkout' | 'credit_available'; url?: string }> {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  const { data, error } = await supabase.functions.invoke('apx-username-change', { body: { action: 'create' } })
  if (error) throw new Error(error.message || 'Username change checkout is unavailable.')
  if (data?.status === 'credit_available') return { status: 'credit_available' }
  if (data?.status !== 'checkout' || typeof data.url !== 'string') throw new Error('APX did not return a secure checkout link.')
  return { status: 'checkout', url: data.url }
}

export async function confirmUsernameChangeCheckout(sessionId: string): Promise<boolean> {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  const { data, error } = await supabase.functions.invoke('apx-username-change', {
    body: { action: 'confirm', session_id: sessionId },
  })
  if (error) throw new Error(error.message || 'Stripe has not confirmed this username change yet.')
  return data?.status === 'paid' || data?.status === 'credit_available'
}

function readSettings(row: Record<string, unknown> | null): ProfileStudioSettings {
  if (!row) return DEFAULT_PROFILE_STUDIO_SETTINGS
  const visible = row.module_visibility && typeof row.module_visibility === 'object'
    ? row.module_visibility as Record<string, unknown>
    : {}
  const modules = DEFAULT_PROFILE_STUDIO_SETTINGS.module_visibility
  const orderedModules = Array.isArray(row.module_order)
    ? [...new Set(row.module_order.filter((item): item is ProfileModule => item === 'about' || item === 'favorite_games' || item === 'team_badge' || item === 'achievements'))]
    : []
  for (const moduleId of DEFAULT_PROFILE_STUDIO_SETTINGS.module_order) {
    if (!orderedModules.includes(moduleId)) orderedModules.push(moduleId)
  }
  return {
    layout: PROFILE_STUDIO_LAYOUTS.some((item) => item.id === row.layout) ? row.layout as ProfileLayout : 'classic',
    accent_color: PROFILE_STUDIO_ACCENTS.find((item) => item.value === row.accent_color)?.value ?? '#dc123b',
    background_id: PROFILE_STUDIO_BACKGROUNDS.some((item) => item.id === row.background_id)
      ? row.background_id as ProfileStudioSettings['background_id'] : 'midnight',
    banner_overlay: typeof row.banner_overlay === 'number' ? Math.max(0, Math.min(75, row.banner_overlay)) : 34,
    module_order: orderedModules,
    module_visibility: {
      about: typeof visible.about === 'boolean' ? visible.about : modules.about,
      favorite_games: typeof visible.favorite_games === 'boolean' ? visible.favorite_games : modules.favorite_games,
      team_badge: typeof visible.team_badge === 'boolean' ? visible.team_badge : modules.team_badge,
      achievements: typeof visible.achievements === 'boolean' ? visible.achievements : modules.achievements,
    },
  }
}

export async function loadProfileStudioSettings(userId: string): Promise<ProfileStudioSettings> {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  const { data, error } = await supabase.from('apx_profile_studio')
    .select('layout,accent_color,background_id,banner_overlay,module_order,module_visibility')
    .eq('user_id', userId).maybeSingle()
  if (error) {
    if (/apx_profile_studio/i.test(error.message) || error.code === '42P01' || error.code === 'PGRST205') {
      throw new Error('Profile Studio settings need the APX profile studio migration before they can be saved.')
    }
    throw error
  }
  return readSettings(data as Record<string, unknown> | null)
}

export async function saveProfileStudioDraft(draft: ProfileStudioDraft, expectedProfileUpdatedAt: string): Promise<string> {
  if (!supabase) throw new Error('APX is not connected to Supabase.')
  const { data, error } = await supabase.rpc('save_apx_profile_studio', {
    p_username: draft.username,
    p_display_name: draft.display_name,
    p_bio: draft.bio,
    p_layout: draft.layout,
    p_accent_color: draft.accent_color,
    p_background_id: draft.background_id,
    p_banner_overlay: draft.banner_overlay,
    p_module_order: draft.module_order,
    p_module_visibility: draft.module_visibility,
    p_expected_profile_updated_at: expectedProfileUpdatedAt,
  })
  if (error) {
    if (/save_apx_profile_studio/i.test(error.message) || error.code === '42883' || error.code === 'PGRST202') {
      throw new Error('Profile Studio settings need the APX profile studio migration before they can be saved.')
    }
    if (error.code === '23505') throw new Error('That username is already in use.')
    if (error.code === '23514') throw new Error('One of the profile details is outside the allowed range.')
    if (error.code === 'P0001') throw new Error(error.message || 'Your profile changed on another device. Reload the latest profile before saving.')
    throw error
  }
  if (typeof data !== 'string') throw new Error('APX did not confirm the profile save. Your draft is still here.')
  return data
}
