import { supabase } from './supabase.ts'

export const BANNER_BUCKET = 'apx-profile-banners'

/** Profile rows store a Storage path, while legacy absolute URLs remain usable. */
export function getBannerImageUrl(value?: string | null): string | undefined {
  if (!value) return undefined
  if (/^https?:\/\//i.test(value) || value.startsWith('data:') || value.startsWith('/')) return value
  if (!supabase) return undefined
  return supabase.storage.from(BANNER_BUCKET).getPublicUrl(value).data.publicUrl
}

export function isOwnBannerPath(path: string, userId: string): boolean {
  const parts = path.split('/')
  return parts.length === 2
    && parts[0] === userId
    && /^banner-[a-f0-9-]+\.webp$/i.test(parts[1])
}
