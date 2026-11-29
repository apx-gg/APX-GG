import { supabase } from './supabase.ts'

export const AVATAR_BUCKET = 'apx-profile-pictures'

/** The database stores a Storage path; older absolute URLs remain supported. */
export function getAvatarImageUrl(value?: string | null): string | undefined {
  if (!value) return undefined
  if (/^https?:\/\//i.test(value) || value.startsWith('data:')) return value
  if (!supabase) return undefined
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(value).data.publicUrl
}
