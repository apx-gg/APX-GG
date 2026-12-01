import { withSupabase } from 'npm:@supabase/server@1.9.2'
import { createAdminClient } from 'npm:@supabase/server@1.9.2/core'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
  })
}

const handler = withSupabase({ auth: 'publishable:*' }, async (request, context) => {
  if (request.method !== 'POST') return jsonResponse({ error: 'Use POST to sign in.' }, 405)

  let body: unknown
  let stage = 'admin-client'
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'The sign-in request was not valid.' }, 400)
  }

  const values = typeof body === 'object' && body !== null
    ? body as { username?: unknown; password?: unknown }
    : {}
  const username = typeof values.username === 'string'
    ? values.username.trim().replace(/^@/, '').toLowerCase()
    : ''
  const password = typeof values.password === 'string' ? values.password : ''
  if (!/^[a-z0-9_]{3,20}$/.test(username) || password.length === 0 || password.length > 1024) {
    return jsonResponse({ error: 'Username or password was not accepted.' }, 401)
  }

  try {
    // The named key keeps this lookup on the replacement backend key rather
    // than relying on the legacy service_role key or exposing account emails.
    const admin = createAdminClient({
      auth: { keyName: 'apxprodbackendsecret26' },
    })
    stage = 'profile-lookup'
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle()

    if (profileError) throw profileError
    if (!profile) return jsonResponse({ error: 'Username or password was not accepted.' }, 401)

    stage = 'auth-user-lookup'
    const { data: userResult, error: userError } = await admin.auth.admin.getUserById(profile.id)
    if (userError) throw userError
    const email = userResult.user.email
    if (!email) return jsonResponse({ error: 'Username or password was not accepted.' }, 401)

    // Password verification remains in Supabase Auth; only this signed-in
    // user's session tokens are returned to the browser.
    stage = 'password-verification'
    const { data: signIn, error: signInError } = await context.supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (signInError || !signIn.session) {
      return jsonResponse({ error: 'Username or password was not accepted.' }, 401)
    }

    return jsonResponse({
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
    })
  } catch (error) {
    // Never return/log account emails, passwords, API keys, or auth tokens.
    // Keep diagnostic logs limited to a fixed stage and error type/code.
    const details = typeof error === 'object' && error !== null
      ? error as { name?: unknown; code?: unknown }
      : {}
    console.error('APX username login failed:', {
      stage,
      errorName: typeof details.name === 'string' ? details.name : 'unknown',
      errorCode: typeof details.code === 'string' ? details.code : 'none',
    })
    return jsonResponse({ error: 'Username sign-in is temporarily unavailable.' }, 503)
  }
})

export default {
  fetch(request: Request) {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    return handler(request)
  },
}
