export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export const primaryButton = `inline-flex items-center justify-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${focusRing}`

export const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-full border border-line bg-transparent px-4 py-2 text-sm font-medium text-ink transition-[border-color,background-color,transform] duration-150 hover:border-accent-soft/40 hover:bg-white/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${focusRing}`

export const quietButton = `inline-flex items-center justify-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted transition-[color,background-color,transform] duration-150 hover:bg-white/5 hover:text-ink active:scale-[0.98] ${focusRing}`

export const card = 'rounded-lg border border-line bg-card'
export const glassPanel = 'rounded-lg border border-line bg-card/75'

export const field = `w-full rounded-lg border border-line bg-background px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted focus:border-accent ${focusRing}`
