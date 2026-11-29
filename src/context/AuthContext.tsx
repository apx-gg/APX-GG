import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase.ts'
import type { Profile } from '../types/auth.ts'

type AuthContextValue = {
  user: User | null
  session: Session | null
  profile: Profile | null
  loading: boolean
  sessionError: string | null
  profileLoading: boolean
  profileError: string | null
  refreshProfile: () => Promise<void>
  assuranceLoading: boolean
  assuranceError: string | null
  currentLevel: string | null
  nextLevel: string | null
  mfaRequired: boolean
  refreshAssurance: () => Promise<void>
  signOut: () => Promise<{ error: string | null }>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [assuranceLoading, setAssuranceLoading] = useState(false)
  const [assuranceError, setAssuranceError] = useState<string | null>(null)
  const [currentLevel, setCurrentLevel] = useState<string | null>(null)
  const [nextLevel, setNextLevel] = useState<string | null>(null)
  const user = session?.user ?? null
  const userId = user?.id

  const refreshProfile = useCallback(async () => {
    if (!userId || !supabase) return
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()
    if (!error) setProfile(data as Profile | null)
  }, [userId])

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }

    let active = true
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setSessionError(null)
    })

    let timeoutId: number | undefined
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error('Session restoration timed out.')), 15000)
    })

    void Promise.race([supabase.auth.getSession(), timeout])
      .then(({ data: sessionData, error }) => {
        if (!active) return
        setSession(sessionData.session)
        setSessionError(error ? 'Your saved sign-in session could not be restored.' : null)
      })
      .catch(() => {
        if (active) {
          setSessionError('APX could not finish restoring your sign-in session. Try opening the verification link again or sign in.')
        }
      })
      .finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId)
        if (active) setLoading(false)
      })

    return () => {
      active = false
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      data.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId || !supabase) {
      setProfile(null)
      setProfileError(null)
      setProfileLoading(false)
      return
    }

    let active = true
    setProfile(null)
    setProfileError(null)
    setProfileLoading(true)

    void supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        setProfile(data as Profile | null)
        setProfileError(
          error
            ? 'We could not load your APX profile. Confirm the profiles database migration has been applied.'
            : data
              ? null
              : 'Your APX profile is missing. The profiles database migration may not be applied.',
        )
        setProfileLoading(false)
      })

    return () => {
      active = false
    }
  }, [userId])

  const refreshAssurance = useCallback(async () => {
    if (!userId || !supabase) {
      setCurrentLevel(null)
      setNextLevel(null)
      setAssuranceLoading(false)
      return
    }

    setAssuranceLoading(true)
    setAssuranceError(null)
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (error) {
      setAssuranceError('We could not verify your sign-in security level. Please retry or sign in again.')
      setCurrentLevel(null)
      setNextLevel(null)
    } else {
      setCurrentLevel(data.currentLevel)
      setNextLevel(data.nextLevel)
    }
    setAssuranceLoading(false)
  }, [userId])

  useEffect(() => {
    void refreshAssurance()
  }, [refreshAssurance])

  const signOut = useCallback(async () => {
    if (!supabase) return { error: 'Supabase is not configured.' }
    const { error } = await supabase.auth.signOut()
    return { error: error?.message ?? null }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      loading,
      sessionError,
      profileLoading,
      profileError,
      refreshProfile,
      assuranceLoading,
      assuranceError,
      currentLevel,
      nextLevel,
      mfaRequired: nextLevel === 'aal2' && currentLevel !== 'aal2',
      refreshAssurance,
      signOut,
    }),
    [
      user,
      session,
      profile,
      loading,
      sessionError,
      profileLoading,
      profileError,
      refreshProfile,
      assuranceLoading,
      assuranceError,
      currentLevel,
      nextLevel,
      refreshAssurance,
      signOut,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
