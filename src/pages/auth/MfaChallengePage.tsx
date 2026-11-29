import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { supabase } from '../../lib/supabase.ts'
import { field, primaryButton, secondaryButton } from '../../styles/ui.ts'

type VerifiedTotpFactor = {
  id: string
  friendly_name?: string
  status: string
}

export function MfaChallengePage() {
  const { user, loading, assuranceLoading, currentLevel, nextLevel, refreshAssurance } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [factors, setFactors] = useState<VerifiedTotpFactor[]>([])
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loadingFactors, setLoadingFactors] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [showRecoveryNote, setShowRecoveryNote] = useState(false)
  const userId = user?.id
  const destination = (location.state as { from?: string } | null)?.from ?? '/'

  useEffect(() => {
    if (loading) return
    if (!userId) {
      navigate('/login', { replace: true })
      return
    }
    if (!supabase) {
      setError('Supabase is not configured.')
      setLoadingFactors(false)
      return
    }

    let active = true
    void supabase.auth.mfa.listFactors().then(({ data, error: factorsError }) => {
      if (!active) return
      if (factorsError) {
        setError('We could not load your authenticator factors. Please sign in again.')
      } else {
        const verifiedFactors = (data.totp ?? []).filter((factor) => factor.status === 'verified')
        setFactors(verifiedFactors)
        setFactorId((current) => current || verifiedFactors[0]?.id || '')
      }
      setLoadingFactors(false)
    }).catch(() => {
      if (!active) return
      setError('We could not reach Supabase to load your authenticators.')
      setLoadingFactors(false)
    })
    return () => {
      active = false
    }
  }, [loading, navigate, userId])

  if (!loading && user && !assuranceLoading && currentLevel === 'aal2') {
    return <Navigate to={destination} replace />
  }
  if (!loading && user && !assuranceLoading && nextLevel !== 'aal2') {
    return <Navigate to="/" replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!supabase || !factorId) {
      setError('No verified authenticator is available for this account.')
      return
    }
    if (!/^\d{6,8}$/.test(code.trim())) {
      setError('Enter the current code from your authenticator app.')
      return
    }

    setSubmitting(true)
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code: code.trim(),
    })
    setSubmitting(false)

    if (verifyError) {
      setError('That authenticator code was not accepted. Check the selected authenticator and try its current code.')
      return
    }
    await refreshAssurance()
    navigate(destination, { replace: true })
  }

  return (
    <AuthShell title="Two-factor verification" description="Enter a current code from one of your APX authenticator apps.">
      {error ? <AuthMessage>{error}</AuthMessage> : null}
      {loadingFactors ? <p role="status" className="text-sm text-muted">Loading verified authenticators…</p> : factors.length === 0 ? (
        <div className="space-y-4">
          <AuthMessage>No verified authenticator was found for this account.</AuthMessage>
          <Link className={`${primaryButton} w-full`} to="/login">Return to sign in</Link>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {factors.length > 1 ? (
            <label className="block space-y-1.5 text-sm text-ink">
              Authenticator
              <select className={field} value={factorId} onChange={(event) => setFactorId(event.target.value)}>
                {factors.map((factor) => <option key={factor.id} value={factor.id}>{factor.friendly_name || 'Authenticator'}</option>)}
              </select>
            </label>
          ) : <p className="text-sm text-muted">Using {factors[0]?.friendly_name || 'your authenticator'}.</p>}
          <label className="block space-y-1.5 text-sm text-ink">
            Verification code
            <input className={`${field} tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
          </label>
          <button className={`${primaryButton} w-full`} type="submit" disabled={submitting}>{submitting ? 'Verifying…' : 'Verify and continue'}</button>
          <button className={`${secondaryButton} w-full`} type="button" onClick={() => setShowRecoveryNote((shown) => !shown)}>
            Lost access to an authenticator?
          </button>
          {showRecoveryNote ? (
            <AuthMessage tone="info">
              Choose your backup authenticator above if you enrolled one. If you lose access to both devices, APX.GG has no automatic MFA bypass or reset yet. There is no automated reset or support workflow yet; account recovery will require a future manual identity review. A password reset alone will not bypass MFA. Never send anyone your authenticator codes.
            </AuthMessage>
          ) : null}
        </form>
      )}
    </AuthShell>
  )
}
