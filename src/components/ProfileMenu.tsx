import { Link } from 'react-router-dom'
import { demoUser } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { getInitials } from '../lib/username.ts'
import { focusRing } from '../styles/ui.ts'
import { Avatar } from './Avatar.tsx'
import { PresenceQuickMenu } from './PresenceQuickMenu.tsx'

export function ProfileMenu({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { pushNotice } = useAppState()
  const { profile, signOut } = useAuth()
  const displayName = profile?.display_name ?? demoUser.name
  const username = profile ? `@${profile.username}` : demoUser.title

  async function handleSignOut() {
    const result = await signOut()
    if (result.error) pushNotice('Could not sign out. Please try again.')
    else onToggle()
  }

  return (
    <div className="relative">
      <button
        type="button"
        className={`rounded-full ${focusRing}`}
        aria-label="Account menu"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Avatar initials={profile ? getInitials(displayName) : demoUser.initials} avatarUrl={profile?.avatar_url} apxFallback={Boolean(profile)} />
      </button>
      {open ? (
        <div className="apx-popover-enter absolute right-0 z-30 mt-2 w-60 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-xl">
          <div className="border-b border-line px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-x-1.5">
              <p className="text-sm text-ink">{displayName}</p>
              <PresenceQuickMenu />
            </div>
            <p className="text-[11px] text-muted">{username}</p>
          </div>
          <Link to="/profile" className="block px-3 py-2 text-sm text-ink hover:bg-white/5">
            View profile
          </Link>
          <Link to="/settings" className="block px-3 py-2 text-sm text-ink hover:bg-white/5">
            Security settings
          </Link>
          <button
            type="button"
            className={`block w-full px-3 py-2 text-left text-sm text-muted hover:bg-white/5 hover:text-ink ${focusRing}`}
            onClick={() => void handleSignOut()}
          >
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  )
}
