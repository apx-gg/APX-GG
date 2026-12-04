import { withSupabase } from 'npm:@supabase/server@1.9.2'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type CheckoutSession = {
  id: string
  url: string | null
  status: string | null
  expires_at: number
  payment_status: string
  amount_total: number | null
  currency: string | null
  mode: string
  client_reference_id: string | null
  metadata: Record<string, string>
  payment_intent: string | { id: string } | null
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
  })
}

function safeAppUrl(): string | null {
  const raw = Deno.env.get('APX_APP_URL')
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return null
    return parsed.origin
  } catch {
    return null
  }
}

async function stripeRequest<T>(secret: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(init?.headers ?? {}),
    },
  })
  const result = await response.json().catch(() => null) as T | { error?: { message?: string } } | null
  if (!response.ok || !result) throw new Error('Stripe request failed')
  return result as T
}

function paidSessionMatches(session: CheckoutSession, sessionId: string, userId: string) {
  return session.id === sessionId
    && session.mode === 'payment'
    && session.payment_status === 'paid'
    && session.amount_total === 100
    && session.currency === 'usd'
    && session.client_reference_id === userId
    && session.metadata?.purpose === 'apx_username_change'
    && session.metadata?.user_id === userId
}

async function markSessionPaid(supabaseAdmin: SupabaseClient, session: CheckoutSession, userId: string) {
  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? null
  const { data, error } = await supabaseAdmin.from('apx_username_change_payments')
    .update({
      payment_status: 'paid',
      stripe_payment_intent_id: paymentIntentId,
      paid_at: new Date().toISOString(),
    })
    .eq('stripe_checkout_session_id', session.id)
    .eq('user_id', userId)
    .eq('payment_status', 'pending')
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (data) return

  const { data: existing, error: existingError } = await supabaseAdmin.from('apx_username_change_payments')
    .select('id,payment_status,user_id,amount_cents,currency')
    .eq('stripe_checkout_session_id', session.id)
    .eq('user_id', userId)
    .maybeSingle()
  if (existingError || !existing || existing.payment_status !== 'paid'
    || existing.amount_cents !== 100 || existing.currency !== 'usd') {
    throw existingError ?? new Error('The paid checkout session is not registered.')
  }
}

const handler = withSupabase({ auth: 'user' }, async (request, context) => {
  if (request.method !== 'POST') return jsonResponse({ error: 'Use POST to manage username checkout.' }, 405)

  const userId = context.userClaims?.id
  if (typeof userId !== 'string') return jsonResponse({ error: 'Sign in again to continue.' }, 401)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'The username checkout request was not valid.' }, 400)
  }
  const values = typeof body === 'object' && body !== null ? body as { action?: unknown; session_id?: unknown } : {}
  const action = values.action
  if (action !== 'create' && action !== 'confirm') return jsonResponse({ error: 'Choose a valid username checkout action.' }, 400)

  const admin = context.supabaseAdmin
  const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')
  if (!stripeSecret) return jsonResponse({ error: 'Username checkout is not configured on the server yet.' }, 503)

  try {
    if (action === 'confirm') {
      const sessionId = values.session_id
      if (typeof sessionId !== 'string' || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
        return jsonResponse({ error: 'The checkout confirmation was not valid.' }, 400)
      }
      const { data: payment, error: paymentError } = await admin.from('apx_username_change_payments')
        .select('stripe_checkout_session_id,payment_status,used_at')
        .eq('stripe_checkout_session_id', sessionId)
        .eq('user_id', userId)
        .maybeSingle()
      if (paymentError) throw paymentError
      if (!payment) return jsonResponse({ error: 'This checkout does not belong to your account.' }, 404)
      if (payment.payment_status === 'paid') {
        return jsonResponse({ status: payment.used_at ? 'already_used' : 'credit_available' })
      }

      const session = await stripeRequest<CheckoutSession>(stripeSecret, `checkout/sessions/${encodeURIComponent(sessionId)}`)
      if (!paidSessionMatches(session, sessionId, userId)) {
        return jsonResponse({ error: 'Stripe has not confirmed a $1 username change payment.' }, 409)
      }
      await markSessionPaid(admin, session, userId)
      return jsonResponse({ status: 'paid' })
    }

    const { data: statusRows, error: statusError } = await context.supabase.rpc('get_apx_username_change_status')
    if (statusError) throw statusError
    const status = Array.isArray(statusRows) ? statusRows[0] : statusRows
    if (status && typeof status.paid_change_credits === 'number' && status.paid_change_credits > 0) {
      return jsonResponse({ status: 'credit_available' })
    }
    if (status?.free_change_available === true) {
      return jsonResponse({ error: 'Your free username change is available. Save your profile to use it.' }, 409)
    }

    const { data: openPayments, error: openError } = await admin.from('apx_username_change_payments')
      .select('stripe_checkout_session_id,payment_status,used_at')
      .eq('user_id', userId)
      .in('payment_status', ['pending', 'paid'])
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
    if (openError) throw openError
    const existingPayment = openPayments?.[0]
    if (existingPayment?.payment_status === 'paid') return jsonResponse({ status: 'credit_available' })
    if (existingPayment?.payment_status === 'pending') {
      const existingSession = await stripeRequest<CheckoutSession>(stripeSecret,
        `checkout/sessions/${encodeURIComponent(existingPayment.stripe_checkout_session_id)}`)
      const belongsToCaller = existingSession.client_reference_id === userId
        && existingSession.metadata?.purpose === 'apx_username_change'
        && existingSession.metadata?.user_id === userId
        && existingSession.amount_total === 100
        && existingSession.currency === 'usd'
      if (belongsToCaller && existingSession.status === 'open' && existingSession.expires_at * 1000 > Date.now() && existingSession.url) {
        return jsonResponse({ status: 'checkout', url: existingSession.url })
      }
      if (belongsToCaller && paidSessionMatches(existingSession, existingSession.id, userId)) {
        await markSessionPaid(admin, existingSession, userId)
        return jsonResponse({ status: 'credit_available' })
      }
      const { error: expireError } = await admin.from('apx_username_change_payments')
        .update({ payment_status: 'expired' })
        .eq('stripe_checkout_session_id', existingSession.id)
        .eq('user_id', userId)
        .eq('payment_status', 'pending')
      if (expireError) throw expireError
    }

    const appUrl = safeAppUrl()
    if (!appUrl) return jsonResponse({ error: 'Username checkout needs a valid APX_APP_URL server setting.' }, 503)
    const idempotencyPeriod = Math.floor(Date.now() / 60_000)
    const form = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][product_data][name]': 'APX username change',
      'line_items[0][price_data][product_data][description]': 'One additional username change on APX.',
      'line_items[0][price_data][unit_amount]': '100',
      'line_items[0][quantity]': '1',
      'payment_method_types[0]': 'card',
      client_reference_id: userId,
      'metadata[purpose]': 'apx_username_change',
      'metadata[user_id]': userId,
      success_url: `${appUrl}/app/profile?username_checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/app/profile?username_checkout=cancel`,
    })
    const session = await stripeRequest<CheckoutSession>(stripeSecret, 'checkout/sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `apx-username-change-${userId}-${idempotencyPeriod}`,
      },
      body: form,
    })
    if (!session.id || !session.url) throw new Error('Stripe did not return a checkout link.')

    const { error: insertError } = await admin.from('apx_username_change_payments').insert({
      user_id: userId,
      stripe_checkout_session_id: session.id,
      payment_status: 'pending',
      amount_cents: 100,
      currency: 'usd',
    })
    if (insertError) {
      // A duplicate request can race the open-session lookup. Leave the newly
      // created URL undisclosed and ask the client to retry, reusing the
      // idempotent Checkout Session on the next call.
      if (insertError.code === '23505') return jsonResponse({ error: 'Username checkout is already opening. Try again in a moment.' }, 409)
      throw insertError
    }
    return jsonResponse({ status: 'checkout', url: session.url })
  } catch {
    return jsonResponse({ error: 'Username checkout could not be completed. Please try again.' }, 502)
  }
})

export default {
  fetch(request: Request) {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    return handler(request)
  },
}
