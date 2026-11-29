import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { supabase } from '../../lib/supabase.ts'
import { field, primaryButton } from '../../styles/ui.ts'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setSubmitting(false)
    if (signInError) setError('Email or password was not accepted. Check your details and verify your email address.')
  }

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in with the email address and password linked to your APX account."
      footer={<p className="text-center text-sm text-muted">New to APX.GG? <Link className="text-accent-soft hover:text-ink" to="/register">Create an account</Link></p>}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        {error ? <AuthMessage>{error}</AuthMessage> : null}
        <label className="block space-y-1.5 text-sm text-ink">
          Email address
          <input className={field} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="block space-y-1.5 text-sm text-ink">
          Password
          <input className={field} type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <div className="-mt-2 text-right"><Link className="text-xs text-accent-soft hover:text-ink" to="/reset-password">Forgot password?</Link></div>
        <button className={`${primaryButton} w-full`} type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthShell>
  )
}
