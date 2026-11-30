import { useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnalysisModal } from '../components/AnalysisModal.tsx'
import { ReportModal } from '../components/ReportModal.tsx'
import { useAppState } from '../context/AppState.tsx'
import { PresenceProvider } from '../context/PresenceContext.tsx'
import { FriendNicknameProvider } from '../context/FriendNicknameContext.tsx'
import { Sidebar } from './Sidebar.tsx'
import { TopBar } from './TopBar.tsx'
import { DailyReleaseDialog } from '../components/DailyReleaseDialog.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { latestPublishedRelease } from '../data/whatsNew.ts'

export function AppShell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { setSidebarOpen, analysisOpen, reportId, notice } = useAppState()
  const { user } = useAuth()

  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname, setSidebarOpen])

  return (
    <PresenceProvider>
      <FriendNicknameProvider>
      <div className="flex h-dvh overflow-hidden bg-background text-ink">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
            <div key={pathname} className="apx-page-enter mx-auto w-full min-w-0 max-w-[1360px] px-4 py-5 sm:px-6 sm:py-6">
              <Outlet />
            </div>
          </main>
        </div>
        {analysisOpen ? <AnalysisModal /> : null}
        {reportId ? <ReportModal /> : null}
        {user ? <DailyReleaseDialog key={`${user.id}:${latestPublishedRelease?.id ?? 'none'}`} userId={user.id} onReadMore={() => navigate('/whats-new')} /> : null}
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
