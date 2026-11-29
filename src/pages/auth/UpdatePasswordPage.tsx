import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { supabase } from '../../lib/supabase.ts'
import { field, primaryButton } from '../../styles/ui.ts'

export function UpdatePasswordPage() {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (password.length < 8 || !/[a-z]/i.test(password) || !/[0-9]/.test(password)) {
      setError('Password must be at least 8 characters and include a letter and a number.')
      return
    }
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    setSubmitting(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setSubmitting(false)
    if (updateError) setError('The reset link may have expired. Request a new link and try again.')
    else setSaved(true)
  }

  return (
    <AuthShell title="Choose a new password" description="Create a new password for your APX account.">
      {saved ? <div className="space-y-4"><AuthMessage tone="success">Your password has been updated.</AuthMessage><Link className={`${primaryButton} w-full`} to="/">Continue to APX.GG</Link></div> : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {error ? <AuthMessage>{error}</AuthMessage> : null}
          <label className="block space-y-1.5 text-sm text-ink">New password<input className={field} type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <p className="-mt-3 text-xs leading-5 text-muted">At least 8 characters, with at least one letter and one number.</p>
          <label className="block space-y-1.5 text-sm text-ink">Confirm new password<input className={field} type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
          <button className={`${primaryButton} w-full`} type="submit" disabled={submitting}>{submitting ? 'Updating password…' : 'Update password'}</button>
        </form>
      )}
    </AuthShell>
  )
}
