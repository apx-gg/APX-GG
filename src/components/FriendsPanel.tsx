import { MessageSquare } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { friends } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { card, focusRing } from '../styles/ui.ts'
import type { Friend, FriendStatus } from '../types/index.ts'
import { Avatar } from './Avatar.tsx'

const statusLabel: Record<FriendStatus, string> = {
  online: 'Online',
  recent: 'Recently active',
  offline: 'Offline',
}

export function FriendsPanel({ variant }: { variant: 'rail' | 'page' }) {
  const [selectedId, setSelectedId] = useState<string | null>(friends[0]?.id ?? null)
  const selected = friends.find((friend) => friend.id === selectedId) ?? null
  const { ensureThread } = useAppState()
  const navigate = useNavigate()

  function openMessage(friend: Friend) {
    ensureThread(friend.id)
    navigate(`/messages?thread=${friend.id}`)
  }

  const list = (
    <ul className={cn(variant === 'rail' && 'space-y-1', variant === 'page' && 'space-y-1')}>
      {friends.map((friend) => {
        const active = friend.id === selectedId
        return (
          <li key={friend.id}>
            <button
              type="button"
              onClick={() => setSelectedId(friend.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors',
                focusRing,
                active ? 'bg-white/[0.04]' : 'hover:bg-white/[0.04]',
              )}
            >
              <Avatar initials={friend.initials} avatarUrl={friend.avatarUrl} size="sm" status={friend.status} />
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink">{friend.username}</span>
                <span className="block truncate text-[11px] text-muted">
                  {statusLabel[friend.status]}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  const detail = selected ? (
    <div className={cn(variant === 'rail' ? 'mt-3 border-t border-line pt-3' : `${card} p-4`)}>
      <div className="flex items-center gap-3">
        <Avatar initials={selected.initials} avatarUrl={selected.avatarUrl} status={selected.status} />
        <div>
          <p className="text-sm font-medium text-ink">{selected.username}</p>
          <p className="text-[11px] text-muted">{statusLabel[selected.status]}</p>
        </div>
      </div>
      <p className="mt-3 text-sm leading-6 text-muted">{selected.detail}</p>
      <button
        type="button"
        className={`mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent-soft hover:text-ink ${focusRing}`}
        onClick={() => openMessage(selected)}
      >
        <MessageSquare size={15} />
        Message
      </button>
    </div>
  ) : null

  if (variant === 'rail') {
    return (
      <aside className={`${card} p-3 xl:sticky xl:top-0`}>
        <div className="mb-2 flex items-center justify-between px-2">
          <h2 className="text-sm font-medium text-ink">Friends</h2>
          <span className="text-[11px] text-muted">Sample</span>
        </div>
        {list}
        {detail}
      </aside>
    )
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className={`${card} p-2`}>{list}</div>
      {detail}
    </div>
  )
}
