import { useEffect, useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { checkUsernameAvailability } from '../../services/auth.ts'
import { field, primaryButton } from '../../styles/ui.ts'
import { normalizeUsername, validateUsername } from '../../lib/username.ts'
import { supabase } from '../../lib/supabase.ts'

type Availability = 'idle' | 'checking' | 'available' | 'taken' | 'error'

export function RegisterPage() {
  const navigate = useNavigate()
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showPasswordConfirmation, setShowPasswordConfirmation] = useState(false)
  const [availability, setAvailability] = useState<Availability>('idle')
  const [error, setError] = useState<string | null>(null)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const normalizedUsername = normalizeUsername(username)
  const usernameError = username ? validateUsername(username) : null

  useEffect(() => {
    if (!username || usernameError) {
      setAvailability('idle')
      return
    }

    let active = true
    setAvailability('checking')
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(normalizedUsername).then((result) => {
        if (active) setAvailability(result.status)
      })
    }, 350)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [normalizedUsername, username, usernameError])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmittedEmail(null)

    if (!supabase) {
      setError('Supabase is not configured. Check the local environment settings.')
      return
    }
    if (!displayName.trim() || displayName.trim().length > 50) {
      setError('Display name must be between 1 and 50 characters.')
      return
    }
    if (usernameError) {
      setError(usernameError)
      return
    }
    if (password.length < 8 || !/[a-z]/i.test(password) || !/[0-9]/.test(password)) {
      setError('Password must be at least 8 characters and include a letter and a number.')
      return
    }
    if (password !== passwordConfirmation) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    const check = await checkUsernameAvailability(normalizedUsername)
    if (check.status === 'error') {
      setError('Username availability could not be checked. Confirm the profiles migration is installed and try again.')
      setSubmitting(false)
      return
    }
    if (check.status === 'taken') {
      setAvailability('taken')
      setError('That APX username is already in use. Choose another one.')
      setSubmitting(false)
      return
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          display_name: displayName.trim(),
          username: normalizedUsername,
        },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    })
    setSubmitting(false)

    if (signUpError) {
      const duplicateUsername = /username|duplicate|unique/i.test(signUpError.message)
      setError(
        duplicateUsername
          ? 'That APX username was just claimed. Choose another one.'
          : 'We could not create your account. Check your details and try again.',
      )
      return
    }

    if (data.session) {
      navigate('/', { replace: true })
    } else {
      setSubmittedEmail(email.trim())
    }
  }

  return (
    <AuthShell
      title="Create your APX account"
      description=""
      footer={
        <p className="text-center text-sm text-muted">
          Already have an account? <Link className="text-accent-soft hover:text-ink" to="/login">Sign in</Link>
        </p>
      }
    >
      {submittedEmail ? (
        <div className="space-y-4">
          <AuthMessage tone="success">Check {submittedEmail} for a verification link to finish creating your account.</AuthMessage>
          <p className="text-sm leading-6 text-muted">After verifying, you’ll return to APX.GG and can sign in with your email and password.</p>
          <Link className={`${primaryButton} w-full`} to="/login">Go to sign in</Link>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {error ? <AuthMessage>{error}</AuthMessage> : null}
          <label className="block space-y-1.5 text-sm text-ink">
            Display name
            <input className={field} autoComplete="name" maxLength={50} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label className="block space-y-1.5 text-sm text-ink">
            APX username
            <input className={field} autoComplete="username" minLength={3} maxLength={20} required value={username} onChange={(event) => setUsername(event.target.value)} aria-describedby="username-help" />
          </label>
          <p id="username-help" className="-mt-3 text-xs leading-5 text-muted">3–20 characters · letters, numbers, underscores · case-insensitive</p>
          {username ? (
            <p aria-live="polite" className={`-mt-3 text-xs ${usernameError || availability === 'taken' || availability === 'error' ? 'text-rose-300' : 'text-accent-soft'}`}>
              {usernameError ?? (availability === 'checking' ? 'Checking availability…' : availability === 'available' ? `@${normalizedUsername} is available` : availability === 'taken' ? `@${normalizedUsername} is already taken` : availability === 'error' ? 'Availability check unavailable. The profiles migration may not be installed.' : '')}
            </p>
          ) : null}
          <label className="block space-y-1.5 text-sm text-ink">
            Email address
            <input className={field} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="block space-y-1.5 text-sm text-ink">
            Password
            <span className="relative block">
              <input className={`${field} pr-11`} type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
              <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
          </label>
          <p className="-mt-3 text-xs leading-5 text-muted">At least 8 characters, with at least one letter and one number.</p>
          <label className="block space-y-1.5 text-sm text-ink">
            Confirm password
            <span className="relative block">
              <input className={`${field} pr-11`} type={showPasswordConfirmation ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} />
              <button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-accent" onClick={() => setShowPasswordConfirmation((visible) => !visible)} aria-label={showPasswordConfirmation ? 'Hide password' : 'Show password'} aria-pressed={showPasswordConfirmation}>
                {showPasswordConfirmation ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
          </label>
          <button className={`${primaryButton} w-full`} type="submit" disabled={submitting || availability === 'checking' || availability === 'taken' || availability === 'error'}>
            {submitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
