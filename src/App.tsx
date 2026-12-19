import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { AuthProvider } from './context/AuthContext.tsx'
import { AppStateProvider } from './context/AppState.tsx'
import { AppShell } from './layout/AppShell.tsx'
import { navigation } from './layout/navigation.ts'
import { HomePage } from './pages/HomePage.tsx'
import { FriendsPage } from './pages/FriendsPage.tsx'
import { SocialPage } from './pages/SocialPage.tsx'
import { MessagesPage } from './pages/MessagesPage.tsx'
import { SectionPlaceholder } from './pages/SectionPlaceholder.tsx'
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage.tsx'
import { LoginPage } from './pages/auth/LoginPage.tsx'
import { MfaChallengePage } from './pages/auth/MfaChallengePage.tsx'
import { RegisterPage } from './pages/auth/RegisterPage.tsx'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage.tsx'
import { UpdatePasswordPage } from './pages/auth/UpdatePasswordPage.tsx'
import { GuestOnly, RequireAuth } from './components/auth/RouteGuards.tsx'

const LibraryPage = lazy(()=>import('./pages/LibraryPage.tsx'))
const IntelPage = lazy(() => import('./pages/IntelPage.tsx').then(m=>({default:m.IntelPage})))
const RigPage = lazy(() => import('./pages/RigPage.tsx').then(m=>({default:m.RigPage})))
const SettingsWorkspace = lazy(() => import('./pages/SettingsWorkspace.tsx').then(m=>({default:m.SettingsWorkspace})))
const DeveloperCenterPage = lazy(() => import('./pages/DeveloperCenterPage.tsx').then(m=>({default:m.DeveloperCenterPage})))
const StorePage = lazy(() => import('./pages/StorePage.tsx').then(m=>({default:m.StorePage})))
const RoadmapPage = lazy(() => import('./pages/RoadmapPage.tsx').then(m=>({default:m.RoadmapPage})))
const TeamsPage = lazy(() => import('./pages/TeamsPage.tsx').then(m=>({default:m.TeamsPage})))
const PublicTeamProfilePage = lazy(() => import('./pages/PublicTeamProfilePage.tsx').then(m=>({default:m.PublicTeamProfilePage})))
const CommunitiesPage = lazy(() => import('./pages/CommunitiesPage.tsx').then(m=>({default:m.CommunitiesPage})))
const AwardsPage = lazy(() => import('./pages/AwardsPage.tsx').then(m=>({default:m.AwardsPage})))
const ProgressionPage = lazy(() => import('./pages/ProgressionPage.tsx').then(m=>({default:m.ProgressionPage})))
const PublicPlayerPage = lazy(() => import('./pages/PublicPlayerPage.tsx').then(m=>({default:m.PublicPlayerPage})))
const ProfilePage = lazy(() => import('./pages/ProfilePage.tsx').then(m=>({default:m.ProfilePage})))
const WhatsNewPage = lazy(() => import('./pages/WhatsNewPage.tsx').then(m=>({default:m.WhatsNewPage})))
const ClipsPage = lazy(() => import('./pages/ClipsPage.tsx').then((module) => ({ default: module.ClipsPage })))

function OnboardingTourRedirect() {
  const location = useLocation()
  return <Navigate to="/" replace state={{ startTour:true, replayTour:new URLSearchParams(location.search).has('replay') }} />
}

import {desktopBridge as lifecycleBridge} from './platform/desktop.ts'
import {publishPolicy,activityChanged} from './resourcePolicy.ts'
import {SessionNotice} from './library/SessionNotice.tsx'
import {DiscoveryLifecycle} from './library/AutomaticDiscovery.tsx'
function AppFocusLifecycle() {
  const path=useLocation().pathname
  useEffect(()=>{
    if(!lifecycleBridge.isAvailable)return
    const api=lifecycleBridge.studio.resources()
    const key=path.split('/')[1]??''
    const route:Record<string,string>={'my-rig':'Rig',messages:'Messages',teams:'Teams',communities:'Communities',intel:'Intel',social:'Social',friends:'Social',settings:'Settings',studio:'Studio'}
    let live=true
    const off=api.onResourcePolicy(publishPolicy)
    void api.resourceRoute(route[key]??'Core').then(p=>{if(live)publishPolicy(p)}).catch(()=>{})
    return ()=>{live=false;off()}
  },[path])
  useEffect(() => {
    const sync = () => {
      activityChanged()
      const idle = document.hidden || !document.hasFocus()
      document.documentElement.dataset.apxWindowIdle = idle ? 'true' : 'false'
      window.dispatchEvent(new CustomEvent('apx:window-activity', { detail: { active: !idle, hidden: document.hidden } }))
    }
    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', sync)
      document.removeEventListener('visibilitychange', sync)
      delete document.documentElement.dataset.apxWindowIdle
    }
  }, [])
  return null
}

function App() {
  return (
    <BrowserRouter basename="/app">
      <AppFocusLifecycle />
      <AuthProvider>
        <AppStateProvider>
          <Routes>
            <Route path="/teams/:teamId" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><PublicTeamProfilePage /></Suspense>} />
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
              <Route element={<><DiscoveryLifecycle/><SessionNotice/><AppShell /></>}>
                <Route index element={<HomePage />} />
                <Route path="social" element={<SocialPage />} />
                <Route path="communities/:slug/channels/:channelId" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><CommunitiesPage /></Suspense>} />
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
                          ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><StorePage /></Suspense>
                        : item.to === '/progression'
                          ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><ProgressionPage /></Suspense>
                        : item.to === '/awards'
                          ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><AwardsPage /></Suspense>
                        : item.to === '/whats-new'
                          ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><WhatsNewPage /></Suspense>
                          : item.to === '/roadmap'
                            ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><RoadmapPage /></Suspense>
                          : item.to === '/communities'
                            ? <CommunitiesPage />
                          : item.to === '/social'
                            ? <SocialPage />
                            : item.to === '/messages'
                              ? <MessagesPage />
                          : item.to === '/studio'
                            ? null
                            : item.to === '/library'
                              ? <Suspense fallback={<p role="status">Loading library…</p>}><LibraryPage /></Suspense>
                            : item.to === '/intel'
                              ? <Suspense fallback={<p role="status">Loading Intel…</p>}><IntelPage /></Suspense>
                            : item.to === '/my-rig'
                              ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><RigPage /></Suspense>
                            : item.to === '/clips'
                              ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading Clips…</p>}><ClipsPage /></Suspense>
                              : item.to === '/teams'
                                ? <Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><TeamsPage /></Suspense>
                                : <SectionPlaceholder title={item.label} />}
                    />
                  ))}
                <Route path="players/:username" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><PublicPlayerPage /></Suspense>} />
                <Route path="settings/:category?" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><SettingsWorkspace /></Suspense>} />
                <Route path="profile" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><ProfilePage /></Suspense>} />
                <Route path="developer" element={<Suspense fallback={<p className="p-5 text-sm text-muted" role="status">Loading…</p>}><DeveloperCenterPage /></Suspense>} />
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
