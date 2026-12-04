import { withSupabase } from 'npm:@supabase/server@1.9.2'

const SIGNATURE_TOLERANCE_SECONDS = 300

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let mismatch = 0
  for (let index = 0; index < a.length; index += 1) mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return mismatch === 0
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function verifyStripeSignature(rawBody: string, signatureHeader: string, secret: string) {
  const fields = signatureHeader.split(',').map((part) => part.split('=', 2))
  const timestamp = fields.find(([key]) => key === 't')?.[1]
  const signatures = fields.filter(([key]) => key === 'v1').map(([, value]) => value)
  const timestampSeconds = Number(timestamp)
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS || signatures.length === 0) {
    return false
  }

  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const payload = `${timestamp}.${rawBody}`
  const signed = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)))
  const expected = toHex(signed)
  return signatures.some((signature) => constantTimeEqual(signature, expected))
}

const handler = withSupabase({ auth: 'none' }, async (request, context) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const signingSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if (!signingSecret) return new Response('Webhook is not configured', { status: 503 })

  const signature = request.headers.get('stripe-signature')
  if (!signature) return new Response('Missing Stripe signature', { status: 400 })
  const rawBody = await request.text()
  if (!await verifyStripeSignature(rawBody, signature, signingSecret)) {
    return new Response('Invalid Stripe signature', { status: 400 })
  }

  let event: { type?: string; data?: { object?: Record<string, unknown> } }
  try {
    event = JSON.parse(rawBody)
  } catch {
    return new Response('Invalid event payload', { status: 400 })
  }

  const session = event.data?.object
  if (!session || typeof session.id !== 'string' || typeof session.metadata !== 'object' || session.metadata === null) {
    return Response.json({ received: true })
  }
  const metadata = session.metadata as Record<string, unknown>
  if (metadata.purpose !== 'apx_username_change' || typeof metadata.user_id !== 'string') {
    return Response.json({ received: true })
  }
  const userId = metadata.user_id
  const admin = context.supabaseAdmin

  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const paymentIntent = session.payment_intent
      const paymentIntentId = typeof paymentIntent === 'string'
        ? paymentIntent
        : typeof paymentIntent === 'object' && paymentIntent !== null && typeof (paymentIntent as { id?: unknown }).id === 'string'
          ? (paymentIntent as { id: string }).id
          : null
      const validPaidSession = session.mode === 'payment'
        && session.amount_total === 100
        && session.currency === 'usd'
        && session.client_reference_id === userId
      if (!validPaidSession) return new Response('Checkout payment did not match the username change purchase', { status: 400 })
      if (session.payment_status !== 'paid') return Response.json({ received: true })

      const { data, error } = await admin.from('apx_username_change_payments')
        .update({ payment_status: 'paid', stripe_payment_intent_id: paymentIntentId, paid_at: new Date().toISOString() })
        .eq('stripe_checkout_session_id', session.id)
        .eq('user_id', userId)
        .eq('payment_status', 'pending')
        .select('id')
        .maybeSingle()
      if (error) throw error
      if (!data) {
        const { data: existing, error: lookupError } = await admin.from('apx_username_change_payments')
          .select('id,payment_status,amount_cents,currency')
          .eq('stripe_checkout_session_id', session.id)
          .eq('user_id', userId)
          .maybeSingle()
        if (lookupError || !existing || existing.payment_status !== 'paid' || existing.amount_cents !== 100 || existing.currency !== 'usd') {
          throw lookupError ?? new Error('Paid checkout session is not registered.')
        }
      }
    } else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      const { error } = await admin.from('apx_username_change_payments')
        .update({ payment_status: 'expired' })
        .eq('stripe_checkout_session_id', session.id)
        .eq('user_id', userId)
        .eq('payment_status', 'pending')
      if (error) throw error
    }
    return Response.json({ received: true })
  } catch {
    // A non-2xx response lets Stripe retry the event. Do not log session data.
    return new Response('Could not record username checkout event', { status: 500 })
  }
})

export default {
  fetch(request: Request) {
    return handler(request)
  },
}
