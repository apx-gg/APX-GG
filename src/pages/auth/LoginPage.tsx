import { useState, type FormEvent } from 'react'
import { Check, Eye, EyeOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { getKeepSignedIn, setKeepSignedIn, supabase } from '../../lib/supabase.ts'
import { field, primaryButton } from '../../styles/ui.ts'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [keepSignedIn, setKeepSignedInChoice] = useState(getKeepSignedIn)
  const [showPassword, setShowPassword] = useState(false)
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
    setKeepSignedIn(keepSignedIn)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setSubmitting(false)
    if (signInError) setError('Email or password was not accepted. Check your details and verify your email address.')
  }

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in with your email address and password."
      animated
      footer={<p className="text-center text-sm text-muted">New to APX? <Link className="text-accent-soft hover:text-ink" to="/register">Create an account</Link></p>}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        {error ? <AuthMessage>{error}</AuthMessage> : null}
        <label className="block space-y-1.5 text-sm text-ink">
          Email address
          <input className={field} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="block space-y-1.5 text-sm text-ink">
          Password
          <span className="relative block">
            <input className={`${field} pr-11`} type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            <button
              type="button"
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span>
        </label>
        <div className="-mt-2 flex items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              className="peer sr-only"
              checked={keepSignedIn}
              onChange={(event) => setKeepSignedInChoice(event.target.checked)}
            />
            <span className="grid size-4 shrink-0 place-items-center rounded border border-line bg-background text-white transition-colors duration-200 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent motion-reduce:transition-none">
              <Check size={11} aria-hidden="true" className={`${keepSignedIn ? 'scale-100 opacity-100' : 'scale-0 opacity-0'} transition-all duration-200 motion-reduce:transition-none`} />
            </span>
            Keep me signed in
          </label>
          <Link className="text-xs text-accent-soft hover:text-ink" to="/reset-password">Forgot password?</Link>
        </div>
        <button className={`${primaryButton} w-full`} type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthShell>
  )
}
