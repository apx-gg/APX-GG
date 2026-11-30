import { useState } from 'react'
import { cn } from '../lib/cn.ts'
import { getAvatarImageUrl } from '../lib/avatar.ts'
import type { FriendStatus } from '../types/index.ts'

const statusColor: Record<FriendStatus, string> = {
  online: 'bg-emerald-400',
  recent: 'bg-amber-300',
  offline: 'bg-zinc-600',
}

export function Avatar({
  initials,
  size = 'md',
  status,
  avatarUrl,
  apxFallback = false,
}: {
  initials: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  status?: FriendStatus
  avatarUrl?: string | null
  apxFallback?: boolean
}) {
  const resolvedAvatarUrl = getAvatarImageUrl(avatarUrl)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const imageFailed = failedUrl === resolvedAvatarUrl

  return (
    <span className="relative inline-flex shrink-0">
      <span
        className={cn(
          'grid place-items-center overflow-hidden rounded-full bg-accent-muted font-medium text-accent-soft',
          size === 'xs' ? 'h-7 w-7 text-[9px]' : size === 'sm' ? 'h-8 w-8 text-[11px]' : size === 'lg' ? 'h-16 w-16 text-base' : 'h-9 w-9 text-xs',
        )}
      >
        {resolvedAvatarUrl && !imageFailed ? (
          <img className="h-full w-full object-cover" src={resolvedAvatarUrl} alt="" onError={() => setFailedUrl(resolvedAvatarUrl)} />
        ) : apxFallback ? (
          <span aria-hidden="true" className="grid h-full w-full place-items-center bg-accent-muted text-sm font-semibold text-accent-soft">A</span>
        ) : <span aria-hidden="true">{initials}</span>}
      </span>
      {status ? (
        <span
          className={cn(
            'absolute bottom-0 right-0 h-2 w-2 rounded-full ring-2 ring-card',
            statusColor[status],
          )}
          aria-hidden="true"
        />
      ) : null}
    </span>
  )
}
