import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { AuthProvider } from './context/AuthContext.tsx'
import { AppStateProvider } from './context/AppState.tsx'
import { AppShell } from './layout/AppShell.tsx'
import { navigation } from './layout/navigation.ts'
import { HomePage } from './pages/HomePage.tsx'
import { WhatsNewPage } from './pages/WhatsNewPage.tsx'
import { FriendsPage } from './pages/FriendsPage.tsx'
import { SocialPage } from './pages/SocialPage.tsx'
import { PublicPlayerPage } from './pages/PublicPlayerPage.tsx'
import { MessagesPage } from './pages/MessagesPage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { SectionPlaceholder } from './pages/SectionPlaceholder.tsx'
import { StorePage } from './pages/StorePage.tsx'
import { ProgressionPage } from './pages/ProgressionPage.tsx'
import { AwardsPage } from './pages/AwardsPage.tsx'
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage.tsx'
import { LoginPage } from './pages/auth/LoginPage.tsx'
import { MfaChallengePage } from './pages/auth/MfaChallengePage.tsx'
import { RegisterPage } from './pages/auth/RegisterPage.tsx'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage.tsx'
import { SecuritySettingsPage } from './pages/auth/SecuritySettingsPage.tsx'
import { UpdatePasswordPage } from './pages/auth/UpdatePasswordPage.tsx'
import { DeveloperCenterPage } from './pages/DeveloperCenterPage.tsx'
import { TeamsPage } from './pages/TeamsPage.tsx'
import { PublicTeamProfilePage } from './pages/PublicTeamProfilePage.tsx'
import { RoadmapPage } from './pages/RoadmapPage.tsx'
import { CommunitiesPage } from './pages/CommunitiesPage.tsx'
import { GuestOnly, RequireAuth } from './components/auth/RouteGuards.tsx'

const ClipsPage = lazy(() => import('./pages/ClipsPage.tsx').then((module) => ({ default: module.ClipsPage })))
const StudioPage = lazy(() => import('./pages/StudioPage.tsx').then((module) => ({ default: module.StudioPage })))

function OnboardingTourRedirect() {
  const location = useLocation()
  return <Navigate to="/" replace state={{ startTour:true, replayTour:new URLSearchParams(location.search).has('replay') }} />
}

function App() {
  return (
    <BrowserRouter basename="/app">
      <AuthProvider>
        <AppStateProvider>
          <Routes>
            <Route path="/teams/:teamId" element={<PublicTeamProfilePage />} />
            <Route element={<GuestOnly />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
            </Route>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/auth/update-password" element={<UpdatePasswordPage />} />
            <Route path="/mfa/challenge" element={<MfaChallengePage />} />
            <Route element={<RequireAuth />}>
              <Route path="onboarding" element={<OnboardingTourRedirect />} />
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                <Route path="social" element={<SocialPage />} />
                <Route path="communities/:slug/channels/:channelId" element={<CommunitiesPage />} />
                <Route path="communities/:slug" element={<CommunitiesPage />} />
                {navigation
                  .filter((item) => item.to !== '/')
                  .map((item) => (
                    <Route
                      key={item.to}
                      path={item.to.slice(1)}
                      element={item.to === '/friends'
                        ? <FriendsPage />
                        : item.to === '/store'
                          ? <StorePage />
                        : item.to === '/progression'
                          ? <ProgressionPage />
                        : item.to === '/awards'
                          ? <AwardsPage />
                        : item.to === '/whats-new'
                          ? <WhatsNewPage />
                          : item.to === '/roadmap'
                            ? <RoadmapPage />
                          : item.to === '/communities'
                            ? <CommunitiesPage />
                          : item.to === '/social'
                            ? <SocialPage />
                            : item.to === '/messages'
                              ? <MessagesPage />
                          : item.to === '/studio'
                            ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading Studio…</p>}><StudioPage /></Suspense>
                            : item.to === '/clips'
                              ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading Clips…</p>}><ClipsPage /></Suspense>
                              : item.to === '/teams'
                                ? <TeamsPage />
                                : <SectionPlaceholder title={item.label} />}
                    />
                  ))}
                <Route path="players/:username" element={<PublicPlayerPage />} />
                <Route path="settings" element={<SecuritySettingsPage />} />
                <Route path="settings/security" element={<SecuritySettingsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="developer" element={<DeveloperCenterPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </AppStateProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
