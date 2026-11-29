export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export const primaryButton = `inline-flex items-center justify-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#7C3AED] disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`

export const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-full border border-line bg-transparent px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-accent-soft/40 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`

export const quietButton = `inline-flex items-center justify-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted transition-colors hover:bg-white/5 hover:text-ink ${focusRing}`

export const card = 'rounded-xl border border-line bg-card'

export const field = `w-full rounded-lg border border-line bg-background px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted focus:border-accent ${focusRing}`
