import { PanelLeft, Settings, Wrench, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Avatar } from '../components/Avatar.tsx'
import { Logo } from '../components/Logo.tsx'
import { NotificationMenu } from '../components/NotificationMenu.tsx'
import { demoUser } from '../data/library.ts'
import { useAuth } from '../context/AuthContext.tsx'
import { getInitials } from '../lib/username.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'
import { navSections, navigation } from './navigation.ts'
import { latestPublishedRelease, releaseReadKey, releaseUpdateCount, type ReleaseNotes } from '../data/whatsNew.ts'
import { useLocation } from 'react-router-dom'
import { isFeedbackAdmin } from '../services/feedback.ts'
import { loadPublicReleases } from '../services/developer.ts'
import { toReleaseNotes } from '../lib/releases.ts'
import { supabase } from '../lib/supabase.ts'

export function Sidebar({ compact = false, showNotifications = true, destinations, onNavigate, onNavigationSettings }: {
  compact?: boolean
  showNotifications?: boolean
  destinations?: ReadonlyMap<string, string>
  onNavigate?: () => void
  onNavigationSettings?: () => void
} = {}) {
  const { sidebarOpen, setSidebarOpen } = useAppState()
  const { profile, user } = useAuth()
  const userId = user?.id
  const { pathname } = useLocation()
  const [canOpenDeveloperCenter, setCanOpenDeveloperCenter] = useState(false)
  const [latestRelease, setLatestRelease] = useState<ReleaseNotes | null>(latestPublishedRelease)
  const [tourAllowsReleasePing, setTourAllowsReleasePing] = useState(!supabase)
  const [notificationsOpen, setNotificationsOpen] = useState(false)

  useEffect(() => { setNotificationsOpen(false) }, [pathname])

  useEffect(() => {
    let live = true
    if (!userId) return
    void isFeedbackAdmin().then((allowed) => { if (live) setCanOpenDeveloperCenter(allowed) }).catch(() => { if (live) setCanOpenDeveloperCenter(false) })
    return () => { live = false }
  }, [userId])
  useEffect(() => {
    let live = true
    if (!userId) return
    void loadPublicReleases().then((releases) => {
      if (live && releases.length) setLatestRelease(toReleaseNotes(releases[0]))
    }).catch(() => {
      if (live) setLatestRelease(latestPublishedRelease)
    })
    return () => { live = false }
  }, [userId])
  useEffect(() => {
    if (!userId || !supabase) { setTourAllowsReleasePing(true); return }
    let live = true
    const updateTourGate = (status: string | null | undefined) => {
      if (live) setTourAllowsReleasePing(status !== 'tour_in_progress')
    }
    void supabase.from('apx_onboarding_state').select('status').eq('user_id', userId).maybeSingle().then(({ data, error }) => {
      if (!error) updateTourGate(data?.status)
    })
    const channel = supabase
      .channel(`sidebar-release-ping:${userId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'apx_onboarding_state', filter: `user_id=eq.${userId}` }, (payload) => {
        updateTourGate((payload.new as { status?: string }).status)
      })
      .subscribe()
    const onTourCompleted = () => updateTourGate('tour_complete')
    window.addEventListener('apx-tour-completed', onTourCompleted)
    return () => {
      live = false
      window.removeEventListener('apx-tour-completed', onTourCompleted)
      void supabase?.removeChannel(channel)
    }
  }, [userId])
  const hasUnseenRelease = Boolean(profile && latestRelease && releaseUpdateCount(latestRelease) > 1
    && tourAllowsReleasePing
    && pathname !== '/whats-new'
    && !hasReadLatestRelease(profile.id, latestRelease.id))
  const displayName = profile?.display_name ?? demoUser.name
  const usernameLabel = profile ? `@${profile.username}` : demoUser.title

  return (
    <>
      {!compact && sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-[65] bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}
      <aside
        id="apx-primary-sidebar"
        className={cn(
          'apx-tour-sidebar apx-app-glass flex flex-col',
          compact ? 'apx-sidebar-compact' : 'fixed inset-y-0 left-0 w-56 transition-transform duration-200 lg:static lg:z-40 lg:translate-x-0 lg:visible',
          !compact && (sidebarOpen ? 'visible z-[70] translate-x-0' : 'invisible z-40 -translate-x-full'),
        )}
      >
        {!compact ? <div className="apx-shell-header flex shrink-0 items-center border-b border-line px-4">
          <Logo className="w-[9.48rem]" />
          <button type="button" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)}
            className={`ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink lg:hidden ${focusRing}`}>
            <X size={16} />
          </button>
        </div> : null}

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-4" aria-label="Primary">
          {navSections.map((section) => (
            <div key={section}>
              <p className="px-3 pb-1.5 text-[10px] font-medium tracking-[0.16em] text-muted">
                {section.toUpperCase()}
              </p>
              <ul className="space-y-0.5">
                {navigation
                  .filter((item) => item.section === section)
                  .map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={destinations?.get(item.to) ?? item.to}
                        end={item.end}
                        title={compact ? item.label : undefined}
                        aria-label={compact ? item.label : undefined}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'relative flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] transition-[background-color,color,transform] duration-150',
                            focusRing,
                            isActive
                              ? 'apx-nav-active font-medium text-accent-soft'
                              : 'text-muted hover:bg-white/[0.04] hover:text-ink',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <span
                              className={cn(
                              'absolute -left-3 top-0 h-full w-[3px] origin-center scale-y-75 bg-accent transition-[opacity,transform] duration-200',
                                isActive ? 'scale-y-100 opacity-100' : 'scale-y-75 opacity-0',
                              )}
                              aria-hidden="true"
                            />
                            <item.icon size={16} strokeWidth={1.75} />
                            <span className="apx-nav-label flex min-w-0 flex-1 items-center justify-between gap-2">
                              {!compact ? item.label : null}
                              {item.to === '/whats-new' && hasUnseenRelease ? <span className="apx-whats-new-ping" aria-label="New updates" title="New updates" /> : null}
                            </span>
                          </>
                        )}
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="apx-sidebar-account space-y-1 border-t border-line p-3">
          {compact && showNotifications ? <NotificationMenu open={notificationsOpen} onToggle={() => setNotificationsOpen((value) => !value)} /> : null}
          {onNavigationSettings ? <button type="button" onClick={onNavigationSettings} aria-label="Workspace navigation settings" title="Workspace navigation settings"
            className={`grid w-full place-items-center rounded-md py-2 text-muted hover:bg-white/5 hover:text-ink ${focusRing}`}>
            <PanelLeft size={16} aria-hidden="true" />
          </button> : null}
          <NavLink
            to="/profile"
            aria-label={compact ? 'Profile' : undefined}
            title={compact ? 'Profile' : undefined}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 transition-colors',
                focusRing,
                isActive ? 'bg-accent-muted' : 'hover:bg-white/[0.04]',
              )
            }
          >
            <Avatar initials={profile ? getInitials(displayName) : demoUser.initials} size="sm" avatarUrl={profile?.avatar_url} apxFallback={Boolean(profile)} />
            <span className="min-w-0">
              <span className="block truncate text-sm text-ink">{displayName}</span>
              <span className="block truncate text-[11px] text-muted">{usernameLabel}</span>
            </span>
          </NavLink>
          <NavLink
            to="/settings"
            aria-label={compact ? 'Settings' : undefined}
            title={compact ? 'Settings' : undefined}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-muted transition-colors hover:bg-white/[0.04] hover:text-ink',
                focusRing,
                isActive && 'bg-accent-muted text-ink',
              )
            }
          >
            <Settings size={16} strokeWidth={1.75} />
            <span>Settings</span>
          </NavLink>
          {user && canOpenDeveloperCenter ? <NavLink
            to="/developer"
            aria-label={compact ? 'Developer Center' : undefined}
            title={compact ? 'Developer Center' : undefined}
            onClick={onNavigate}
            className={({ isActive }) => cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-muted transition-colors hover:bg-white/[0.04] hover:text-ink',
              focusRing,
              isActive && 'bg-accent-muted text-ink',
            )}
          >
            <Wrench size={16} strokeWidth={1.75} />
            <span>Developer Center</span>
          </NavLink> : null}
          <p className="px-2 pt-1 text-[11px] text-muted">{profile ? "Signed in securely" : "Demonstration profile"}</p>
        </div>
      </aside>
    </>
  )
}

function hasReadLatestRelease(userId: string, releaseId: string): boolean {
  try {
    return window.localStorage.getItem(releaseReadKey(userId, releaseId)) === 'read'
  } catch {
    return false
  }
}
