import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/PageHeader.tsx'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { APXPreferencesSettings } from '../../components/APXPreferencesSettings.tsx'
import { OverlaySettingsPanel } from '../../components/OverlaySettingsPanel.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { supabase } from '../../lib/supabase.ts'
import { card, field, primaryButton, secondaryButton } from '../../styles/ui.ts'

type TotpFactor = {
  id: string
  friendly_name: string
  status: 'verified' | 'unverified'
  created_at: string
}

type PendingEnrollment = {
  id: string
  friendlyName: string
  qrCode: string
}

export function SecuritySettingsPage() {
  const { refreshAssurance } = useAuth()
  const [factors, setFactors] = useState<TotpFactor[]>([])
  const [pending, setPending] = useState<PendingEnrollment | null>(null)
  const [verificationCode, setVerificationCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)

  const verifiedFactors = useMemo(() => factors.filter((factor) => factor.status === 'verified'), [factors])
  const hasUnverifiedFactor = factors.some((factor) => factor.status === 'unverified')
  const canAddFactor = factors.length < 2 && !hasUnverifiedFactor

  const loadFactors = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.')
      setLoading(false)
      return
    }
    try {
      const { data, error: listError } = await supabase.auth.mfa.listFactors()
      if (listError) setError('Could not load authenticator settings. Please reload the page.')
      else setFactors((data.totp ?? []) as TotpFactor[])
    } catch {
      setError('Could not reach Supabase to load authenticator settings.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFactors()
  }, [loadFactors])

  async function handleEnroll() {
    setError(null)
    setNotice(null)
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    if (!canAddFactor) {
      setError('APX supports up to two authenticator apps. Remove an old or pending factor before adding another.')
      return
    }

    setWorking(true)
    const friendlyName = verifiedFactors.length === 0 ? 'Primary authenticator' : 'Backup authenticator'
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    })
    setWorking(false)

    if (enrollError || !data?.totp?.qr_code) {
      setError('Could not start authenticator setup. Please try again.')
      return
    }

    // Keep the QR only in component memory; do not persist or log the TOTP secret.
    setPending({ id: data.id, friendlyName: data.friendly_name || friendlyName, qrCode: data.totp.qr_code })
    setVerificationCode('')
    await loadFactors()
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!supabase || !pending) return
    if (!/^\d{6,8}$/.test(verificationCode.trim())) {
      setError('Enter the current code shown in your authenticator app.')
      return
    }

    setWorking(true)
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: pending.id })
    if (challengeError || !challenge) {
      setWorking(false)
      setError('Could not start verification. Keep this page open and try again.')
      return
    }
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: pending.id,
      challengeId: challenge.id,
      code: verificationCode.trim(),
    })
    setWorking(false)

    if (verifyError) {
      setError('That code was not accepted. Use the newest code and try again.')
      return
    }

    setPending(null)
    setVerificationCode('')
    setNotice(`${pending.friendlyName} verified and enabled.`)
    await Promise.all([loadFactors(), refreshAssurance()])
  }

  async function handleRemove(factor: TotpFactor) {
    const warning = factor.status === 'verified' && verifiedFactors.length === 1
      ? 'This is your only verified authenticator. Removing it will turn off two-factor sign-in. Continue?'
      : `Remove ${factor.friendly_name || 'this authenticator'} from your APX account?`
    if (!window.confirm(warning)) return
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }

    setError(null)
    setNotice(null)
    setWorking(true)
    const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id })
    setWorking(false)
    if (removeError) {
      setError('Could not remove this authenticator. For a verified factor, confirm your current session has passed MFA and try again.')
      return
    }
    if (pending?.id === factor.id) setPending(null)
    setNotice(`${factor.friendly_name || 'Authenticator'} removed.`)
    await Promise.all([loadFactors(), refreshAssurance()])
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="ACCOUNT SECURITY"
        title="Authenticator security"
        description="Use a TOTP authenticator app such as Google Authenticator, Microsoft Authenticator, or 1Password. APX.GG does not support SMS verification."
      />
      <APXPreferencesSettings />
      <OverlaySettingsPanel />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-card px-4 py-3">
        <p className="text-sm text-muted">Want to revisit the APX introduction?</p>
        <Link to="/onboarding?replay=1" className={`${secondaryButton} py-1.5 text-xs`}>Replay APX introduction</Link>
      </div>
      {error ? <div className="mb-4"><AuthMessage>{error}</AuthMessage></div> : null}
      {notice ? <div className="mb-4"><AuthMessage tone="success">{notice}</AuthMessage></div> : null}

      <section className={`${card} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-ink">Two-factor authentication</p>
            <p className="mt-1 text-sm leading-6 text-muted">
              {verifiedFactors.length > 0
                ? `${verifiedFactors.length} verified authenticator${verifiedFactors.length === 1 ? '' : 's'} active.`
                : 'No authenticator is active. Setup is complete only after you verify a code.'}
            </p>
          </div>
          {verifiedFactors.length > 0 ? <span className="rounded-full border border-emerald-400/25 bg-emerald-400/[0.07] px-2.5 py-1 text-xs text-emerald-200">Enabled</span> : <span className="rounded-full border border-line px-2.5 py-1 text-xs text-muted">Not enabled</span>}
        </div>

        {loading ? <p role="status" className="mt-5 text-sm text-muted">Loading authenticator settings…</p> : (
          <div className="mt-5 space-y-3">
            {factors.map((factor) => (
              <div key={factor.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-background p-3">
                <div>
                  <p className="text-sm text-ink">{factor.friendly_name || 'Authenticator app'}</p>
                  <p className="mt-1 text-xs text-muted">{factor.status === 'verified' ? 'Verified and active' : 'Setup not verified'}</p>
                </div>
                <button type="button" className={`${secondaryButton} px-3 py-1.5 text-xs`} disabled={working} onClick={() => void handleRemove(factor)}>
                  {factor.status === 'verified' ? 'Remove' : 'Cancel setup'}
                </button>
              </div>
            ))}
            {canAddFactor && !pending ? (
              <button type="button" className={`${primaryButton} mt-2`} disabled={working} onClick={() => void handleEnroll()}>
                {working ? 'Starting setup…' : verifiedFactors.length === 0 ? 'Add primary authenticator' : 'Add backup authenticator'}
              </button>
            ) : null}
          </div>
        )}

        {pending ? (
          <div className="mt-5 rounded-xl border border-line bg-background p-4 sm:p-5">
            <p className="text-sm font-medium text-ink">Set up {pending.friendlyName.toLowerCase()}</p>
            <p className="mt-1 text-sm leading-6 text-muted">Scan this QR code with your authenticator app. The setup secret is contained in the QR code and is kept only in this page’s memory.</p>
            <div className="mt-4 flex justify-center rounded-lg bg-white p-4">
              <img className="h-48 w-48" src={pending.qrCode} alt="QR code for authenticator setup" />
            </div>
            <form className="mt-4 space-y-3" onSubmit={handleVerify}>
              <label className="block space-y-1.5 text-sm text-ink">
                Enter a current authenticator code to verify
                <input className={`${field} tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, ''))} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={primaryButton} disabled={working}>{working ? 'Verifying…' : 'Verify and enable'}</button>
                <button type="button" className={secondaryButton} disabled={working} onClick={() => {
                  const factor = factors.find((item) => item.id === pending.id)
                  if (factor) void handleRemove(factor)
                  else setPending(null)
                }}>Cancel setup</button>
              </div>
            </form>
          </div>
        ) : null}
      </section>

      <section className={`${card} mt-4 p-5`}>
        <h2 className="text-sm font-medium text-ink">Keep a backup authenticator</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          You can register one primary and one backup TOTP authenticator. If both are lost, APX.GG has no automated reset or MFA bypass yet. A password reset does not bypass MFA; account recovery will require a manual identity review by APX support. Do not share one-time codes with anyone.
        </p>
      </section>
    </div>
  )
}
