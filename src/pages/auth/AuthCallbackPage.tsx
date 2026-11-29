import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthMessage } from '../../components/auth/AuthMessage.tsx'
import { AuthShell } from '../../components/auth/AuthShell.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { primaryButton } from '../../styles/ui.ts'

function getCallbackFailure(): string | null {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const code = (query.get('error_code') ?? hash.get('error_code') ?? query.get('error') ?? hash.get('error') ?? '').toLowerCase()
  const description = `${query.get('error_description') ?? ''} ${hash.get('error_description') ?? ''}`.toLowerCase()

  if (!code && !description.trim()) return null

  if (
    code === 'otp_expired' ||
    description.includes('expired') ||
    description.includes('already been used') ||
    description.includes('already used')
  ) {
    return 'This email link has expired or has already been used. Request a fresh verification email and open the newest link.'
  }

  if (
    ['invalid_token', 'bad_jwt', 'token_not_found', 'bad_code_verifier', 'invalid_grant'].includes(code) ||
    description.includes('invalid token') ||
    description.includes('invalid code')
  ) {
    return 'This verification link is invalid. Request a new verification email and use its link.'
  }

  return 'APX could not complete email verification from this link. Request a new verification email, or sign in if your email is already verified.'
}

export function AuthCallbackPage() {
  const { user, loading, sessionError } = useAuth()
  const navigate = useNavigate()
  const [callbackFailure] = useState(getCallbackFailure)

  useEffect(() => {
    if (loading) return
    // Supabase has finished processing the callback URL. Remove any remaining
    // authorization code or token fragment from the visible browser address.
    window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [loading])

  useEffect(() => {
    if (!loading && user && !callbackFailure && !sessionError) navigate('/', { replace: true })
  }, [callbackFailure, loading, navigate, sessionError, user])

  const failure = callbackFailure ?? sessionError

  return (
    <AuthShell title="Verifying your email" description="APX.GG is checking your verification link.">
      {loading ? <p role="status" className="text-sm text-muted">Please wait…</p> : user && !failure ? <p role="status" className="text-sm text-muted">Email verified. Opening your dashboard…</p> : (
        <div className="space-y-4">
          <AuthMessage>{failure ?? 'No active session was created from this link. If your email is already verified, sign in. Otherwise, request a new verification email.'}</AuthMessage>
          <Link className={`${primaryButton} w-full`} to="/login">Back to sign in</Link>
          <Link className="block text-center text-sm text-accent-soft hover:text-ink" to="/register">Return to registration</Link>
        </div>
      )}
    </AuthShell>
  )
}
