import { lazy, Suspense, useEffect, useState } from 'react'
import { UNSAFE_LocationContext, useLocation, useNavigationType, useOutlet } from 'react-router-dom'
import { AnalysisModal } from '../components/AnalysisModal.tsx'
import { ReportModal } from '../components/ReportModal.tsx'
import { PresenceProvider } from '../context/PresenceContext.tsx'
import { FriendNicknameProvider } from '../context/FriendNicknameContext.tsx'
import { NotificationCenterProvider } from '../context/NotificationCenterContext.tsx'
import { WorkspaceNavigation } from './WorkspaceNavigation.tsx'
import { GlobalActivityIndicators } from './GlobalActivityIndicators.tsx'
import { migrateNavigationMode, useNavigationMode } from './navigationPreference.ts'
import { navigation } from './navigation.ts'
import { TopBar } from './TopBar.tsx'
import { DailyReleaseDialog } from '../components/DailyReleaseDialog.tsx'
import {returnHub} from '../library/hub.ts'
import {Link as HubBack} from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { latestPublishedRelease } from '../data/whatsNew.ts'
import { AppTour } from '../components/AppTour.tsx'
import { supabase } from '../lib/supabase.ts'
import { useAppState } from '../context/AppState.tsx'
import { applyAPXPreferences } from '../lib/preferences.ts'
import { desktopBridge } from '../platform/desktop.ts'

const StudioPage = lazy(() => import('../pages/StudioPage.tsx').then((module) => ({ default: module.StudioPage })))

export function AppShell() {
  const location = useLocation()
  const { pathname } = location
  const navigationType = useNavigationType()
  const outlet = useOutlet()
  const { setSidebarOpen, analysisOpen, reportId, notice, pushNotificationNotice } = useAppState()
  const { user } = useAuth()
  const userId = user?.id
  const hubReturn=userId&&location.state?.hubOwner===userId?returnHub(location.state.fromHub):''
  const workspace = '/' + (pathname.split('/')[1] ?? '')
  const studioActive = desktopBridge.isAvailable && workspace === '/studio'
  const [studioOpened, setStudioOpened] = useState(studioActive)
  if (studioActive && !studioOpened) setStudioOpened(true)
  const { setNotificationSoundEnabled } = useAppState()
  const home = workspace === '/'
  const preference = useNavigationMode(userId)
  const mode = home && preference === 'focus-mode' ? 'normal' : preference
  const immersive = !home && mode !== 'normal'
  // Release account-specific Intel caches and abort reads when leaving the feed.
  const retain = workspace !== '/library' && workspace !== '/intel' && navigation.some((item) => item.to === workspace)
  const entry = { location, navigationType, outlet }
  const [visited, setVisited] = useState(() => new Map<string, typeof entry>())
  if (!studioActive && retain && visited.get(workspace)?.location !== location) {
    setVisited(new Map(visited).set(workspace, entry))
  }
  const destinations = new Map<string, string>()
  for (const [route, page] of visited) {
    destinations.set(route, page.location.pathname + page.location.search + page.location.hash)
  }
  useEffect(() => { if (userId) migrateNavigationMode(userId) }, [userId])
  useEffect(() => desktopBridge.overlay.onCritical((event) => {
    pushNotificationNotice(event.title, event.detail, '/studio')
  }), [pushNotificationNotice])

  useEffect(() => {
    let active = true
    if (!userId || !supabase) { document.documentElement.dataset.apxReducedMotion = 'false'; return }
    void supabase.from('apx_onboarding_state').select('answers').eq('user_id', userId).maybeSingle().then(({ data }) => {
      if (!active) return
      const answers = (data?.answers as Record<string, unknown> | null) ?? {}
      const prefs = (answers.preferences as Record<string, unknown> | undefined) ?? {}
      applyAPXPreferences(prefs as import('../lib/preferences.ts').APXPreferences, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? Boolean(answers.reduced_motion))
      if (typeof prefs.notificationSound === 'boolean') setNotificationSoundEnabled(prefs.notificationSound)
    })
    return () => { active = false }
  }, [setNotificationSoundEnabled, userId])

  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname, setSidebarOpen])

  return (
    <PresenceProvider>
      <FriendNicknameProvider>
      <NotificationCenterProvider>
      <div className={`flex h-dvh overflow-hidden bg-transparent text-ink ${studioActive ? 'apx-studio-active' : ''}`}>
        <div className="apx-app-ambient" aria-hidden="true" />
        <WorkspaceNavigation mode={mode} destinations={destinations} showRailNotifications={!home} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar immersive={immersive} navigationDocked={mode === 'always-visible'} />
          {hubReturn&&<HubBack className="block bg-black/60 px-4 py-1 text-sm text-accent-soft hover:underline" to={hubReturn}>← Return to Game Hub</HubBack>}
          <main className={`apx-workspace-viewport min-h-0 min-w-0 flex-1 overflow-hidden ${studioActive ? 'apx-studio-main' : ''}`}>
            {studioOpened ? <div key={userId} hidden={!studioActive} className="apx-page-enter apx-studio-page-shell h-full min-w-0">
              <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading Studio…</p>}>
                <StudioPage active={studioActive} />
              </Suspense>
            </div> : null}
            {[...visited].map(([route, page]) => (
              <div key={route} hidden={studioActive || route !== workspace} className="apx-workspace-page">
                <div className={route === '/' ? 'mx-auto w-full min-w-0 max-w-[1360px] px-4 py-5 sm:px-6 sm:py-6' : 'apx-workspace-content'}>
                  <UNSAFE_LocationContext.Provider value={page}>
                    {page.outlet}
                  </UNSAFE_LocationContext.Provider>
                </div>
              </div>
            ))}
            {!studioActive && !retain ? <div className="apx-workspace-page">
              <div className={workspace === '/settings' ? 'h-full min-w-0' : immersive ? 'apx-workspace-content' : 'mx-auto w-full max-w-[1360px] px-4 py-5 sm:px-6 sm:py-6'}>{outlet}</div>
            </div> : null}
          </main>
        </div>
        {!home ? <GlobalActivityIndicators /> : null}
        {analysisOpen && !studioActive ? <AnalysisModal /> : null}
        {reportId && !studioActive ? <ReportModal /> : null}
        {user && !studioActive ? <DailyReleaseDialog key={`${user.id}:${latestPublishedRelease?.id ?? 'none'}`} userId={user.id} /> : null}
        {home ? <AppTour /> : null}
        {notice ? (
          <div
            role="status"
            className="fixed bottom-4 left-1/2 z-[60] w-[min(420px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-6 text-ink shadow-xl"
          >
            {notice}
          </div>
        ) : null}
      </div>
      </NotificationCenterProvider>
      </FriendNicknameProvider>
    </PresenceProvider>
  )
}
