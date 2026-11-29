import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.tsx'
import { AppStateProvider } from './context/AppState.tsx'
import { AppShell } from './layout/AppShell.tsx'
import { navigation } from './layout/navigation.ts'
import { HomePage } from './pages/HomePage.tsx'
import { FriendsPanel } from './components/FriendsPanel.tsx'
import { MessagesPage } from './pages/MessagesPage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { SectionPlaceholder } from './pages/SectionPlaceholder.tsx'
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage.tsx'
import { LoginPage } from './pages/auth/LoginPage.tsx'
import { MfaChallengePage } from './pages/auth/MfaChallengePage.tsx'
import { RegisterPage } from './pages/auth/RegisterPage.tsx'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage.tsx'
import { SecuritySettingsPage } from './pages/auth/SecuritySettingsPage.tsx'
import { UpdatePasswordPage } from './pages/auth/UpdatePasswordPage.tsx'
import { GuestOnly, RequireAuth } from './components/auth/RouteGuards.tsx'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppStateProvider>
          <Routes>
            <Route element={<GuestOnly />}>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
            </Route>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/auth/update-password" element={<UpdatePasswordPage />} />
            <Route path="/mfa/challenge" element={<MfaChallengePage />} />
            <Route element={<RequireAuth />}>
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                {navigation
                  .filter((item) => item.to !== '/')
                  .map((item) => (
                    <Route
                      key={item.to}
                      path={item.to.slice(1)}
                    element={item.to === '/friends'
                      ? <FriendsPanel variant="page" />
                      : item.to === '/messages'
                        ? <MessagesPage />
                        : <SectionPlaceholder title={item.label} />}
                    />
                  ))}
                <Route path="settings" element={<SecuritySettingsPage />} />
                <Route path="settings/security" element={<SecuritySettingsPage />} />
                <Route path="profile" element={<ProfilePage />} />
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
