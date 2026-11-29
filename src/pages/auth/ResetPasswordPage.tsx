import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { supabase } from '../../lib/supabase.ts'
import { field, primaryButton } from '../../styles/ui.ts'

export function ResetPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!supabase) {
      setError('Supabase is not configured. Check the local environment settings.')
      return
    }
    setSubmitting(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/update-password`,
    })
    setSubmitting(false)
    if (resetError) setError('We could not send a reset link. Please try again shortly.')
    else setSent(true)
  }

  return (
    <AuthShell title="Reset your password" description="Enter your account email and we’ll send a secure reset link." footer={<p className="text-center text-sm text-muted"><Link className="text-accent-soft hover:text-ink" to="/login">Back to sign in</Link></p>}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        {error ? <AuthMessage>{error}</AuthMessage> : null}
        {sent ? <AuthMessage tone="success">If an account uses that email, a password reset link is on its way.</AuthMessage> : null}
        {!sent ? <>
          <label className="block space-y-1.5 text-sm text-ink">Email address<input className={field} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <button className={`${primaryButton} w-full`} type="submit" disabled={submitting}>{submitting ? 'Sending link…' : 'Send reset link'}</button>
        </> : null}
      </form>
    </AuthShell>
  )
}
