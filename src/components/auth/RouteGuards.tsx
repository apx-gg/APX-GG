import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.tsx'
import { supabase } from '../../lib/supabase.ts'
import { AuthShell } from './AuthShell.tsx'
import { AuthMessage } from './AuthMessage.tsx'
import { primaryButton, secondaryButton } from '../../styles/ui.ts'

function LoadingState() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background text-sm text-muted" role="status">
      Restoring your APX session…
    </div>
  )
}

export function GuestOnly() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingState />
  return user ? <Navigate to="/" replace /> : <Outlet />
}

export function RequireAuth() {
  const {
    user,
    profile,
    loading,
    profileLoading,
    profileError,
    assuranceLoading,
    assuranceError,
    mfaRequired,
    signOut,
    refreshAssurance,
  } = useAuth()
  const location = useLocation()
  const [signOutError, setSignOutError] = useState<string | null>(null)

  if (loading) return <LoadingState />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (assuranceLoading || profileLoading) return <LoadingState />
  if (assuranceError) {
    return (
      <AuthShell title="Confirm your session" description="APX could not verify your authentication level yet.">
        <AuthMessage>{assuranceError}</AuthMessage>
        <button type="button" className={`${secondaryButton} mt-4 w-full`} onClick={() => void refreshAssurance()}>
          Retry check
        </button>
      </AuthShell>
    )
  }
  if (mfaRequired) return <Navigate to="/mfa/challenge" replace state={{ from: location.pathname }} />
  if (!profile) {
    return (
      <AuthShell title="Profile setup needed" description="Your account is signed in, but APX could not load its profile.">
        <AuthMessage>{profileError ?? 'Your APX profile could not be loaded.'}</AuthMessage>
        <p className="mt-4 text-sm leading-6 text-muted">
          The profiles database migration must be applied in Supabase before authenticated dashboard access can finish setup.
        </p>
        {signOutError ? <p role="alert" className="mt-3 text-sm text-rose-300">{signOutError}</p> : null}
        <button type="button" className={`${primaryButton} mt-5 w-full`} onClick={async () => {
          const result = await signOut()
          if (result.error) setSignOutError('Could not sign out. Please try again.')
        }}>
          Sign out
        </button>
      </AuthShell>
    )
  }
  return <OnboardingGate><Outlet /></OnboardingGate>
}

function OnboardingGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  const [status, setStatus] = useState<'loading' | 'ready' | 'onboarding' | 'touring'>('loading')
  const db = supabase
  const skipGate = !user || location.pathname === '/onboarding' || !db

  useEffect(() => {
    let active = true
    if (!user || location.pathname === '/onboarding' || !db) return
    void db.from('apx_onboarding_state').select('completed_at,status,tour_completed_at').eq('user_id', user.id).maybeSingle().then(({ data, error }) => {
      if (!active) return
      // A missing migration must never lock an authenticated player out.
      setStatus(error || !data || data.status === 'tour_complete' || data.tour_completed_at ? 'ready' : data.status === 'tour_in_progress' ? 'touring' : 'onboarding')
    })
    return () => { active = false }
  }, [db, location.pathname, user])

  const effectiveStatus = skipGate ? 'ready' : status
  if (effectiveStatus === 'loading') return <LoadingState />
  if (effectiveStatus === 'onboarding') return <Navigate to="/" replace state={{ startTour:true }} />
  if (effectiveStatus === 'touring' && location.pathname !== '/') return <Navigate to="/" replace />
  return <>{children}</>
}
