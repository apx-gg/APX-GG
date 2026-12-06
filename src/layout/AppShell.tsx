import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AnalysisModal } from '../components/AnalysisModal.tsx'
import { ReportModal } from '../components/ReportModal.tsx'
import { PresenceProvider } from '../context/PresenceContext.tsx'
import { FriendNicknameProvider } from '../context/FriendNicknameContext.tsx'
import { Sidebar } from './Sidebar.tsx'
import { TopBar } from './TopBar.tsx'
import { DailyReleaseDialog } from '../components/DailyReleaseDialog.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { latestPublishedRelease } from '../data/whatsNew.ts'
import { AppTour } from '../components/AppTour.tsx'
import { supabase } from '../lib/supabase.ts'
import { useAppState } from '../context/AppState.tsx'
import { applyAPXPreferences } from '../lib/preferences.ts'

export function AppShell() {
  const { pathname } = useLocation()
  const { setSidebarOpen, analysisOpen, reportId, notice } = useAppState()
  const { user } = useAuth()
  const userId = user?.id
  const { setNotificationSoundEnabled } = useAppState()
  const isCommunityWorkspace = /^\/communities\/[^/]+(?:\/channels\/[^/]+)?$/.test(pathname)
  const pageKey = isCommunityWorkspace ? '/communities/:workspace' : pathname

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
      <div className="flex h-dvh overflow-hidden bg-transparent text-ink">
        <div className="apx-app-ambient" aria-hidden="true" />
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className={`min-h-0 min-w-0 flex-1 overflow-x-hidden ${pathname === '/studio' ? 'apx-studio-main overflow-y-hidden' : 'overflow-y-auto'}`}>
            <div key={pageKey} className={pathname === '/studio' ? 'apx-page-enter apx-studio-page-shell h-full min-w-0' : isCommunityWorkspace ? 'apx-page-enter h-full min-w-0 p-2 sm:p-3' : 'apx-page-enter mx-auto w-full min-w-0 max-w-[1360px] px-4 py-5 sm:px-6 sm:py-6'}>
              <Outlet />
            </div>
          </main>
        </div>
        {analysisOpen && pathname !== '/studio' ? <AnalysisModal /> : null}
        {reportId && pathname !== '/studio' ? <ReportModal /> : null}
        {user && pathname !== '/studio' ? <DailyReleaseDialog key={`${user.id}:${latestPublishedRelease?.id ?? 'none'}`} userId={user.id} /> : null}
        {pathname !== '/studio' ? <AppTour /> : null}
        {notice ? (
          <div
            role="status"
            className="fixed bottom-4 left-1/2 z-[60] w-[min(420px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-6 text-ink shadow-xl"
          >
            {notice}
          </div>
        ) : null}
      </div>
      </FriendNicknameProvider>
    </PresenceProvider>
  )
}
