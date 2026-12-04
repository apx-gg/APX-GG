# APX Edge Functions

## Stripe username changes

The Profile Studio username-change checkout uses a fixed one-time USD $1.00
Stripe Checkout Session. Its secret-backed handlers are:

- `apx-username-change` — authenticated user checkout creation and server-side
  payment confirmation.
- `apx-username-change-webhook` — Stripe-signed payment completion and expiry
  events.

Before paid username changes can be purchased in production, configure these
Supabase Edge Function secrets:

- `STRIPE_SECRET_KEY` — Stripe secret API key.
- `STRIPE_WEBHOOK_SECRET` — signing secret for the webhook endpoint below.
- `APX_APP_URL` — canonical APX web origin, such as `https://apx.gg`.

Deploy both functions, then configure the Stripe webhook endpoint at
`https://<project-ref>.supabase.co/functions/v1/apx-username-change-webhook`
to send `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`checkout.session.async_payment_failed`, and `checkout.session.expired`. The webhook verifies Stripe's signature against
the unmodified request body and checks the user, purpose, amount, currency, and
payment status before recording a change credit.

The database migration and frontend are ready locally. Until the secrets,
webhook endpoint, and Edge Functions are configured in production, paid
username changes remain unavailable; no payment is collected by this code alone.
