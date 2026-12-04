import type { ReactNode } from 'react'
import { Logo } from '../Logo.tsx'

export function AuthShell({
  eyebrow = 'BUILT BY GAMERS. FOR GAMERS.',
  title,
  description,
  children,
  footer,
  animated = false,
}: {
  eyebrow?: string
  title: string
  description: string
  children: ReactNode
  footer?: ReactNode
  animated?: boolean
}) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-y-auto bg-background px-4 py-8">
      {animated ? <div aria-hidden="true" className="apx-signup-ambient pointer-events-none absolute inset-0 overflow-hidden" style={{ backgroundImage: 'radial-gradient(ellipse at 75% 15%,rgba(193,18,47,.18),transparent 55%)' }}><span className="apx-signup-orb apx-signup-orb-one" style={{ background: 'radial-gradient(circle,rgba(193,18,47,.23) 0%,rgba(193,18,47,.08) 34%,transparent 70%)' }} /><span className="apx-signup-orb apx-signup-orb-two" style={{ background: 'radial-gradient(circle,rgba(255,255,255,.09),transparent 70%)' }} /></div> : null}
      <div className="relative z-10 w-full max-w-xl">
        <div className={`mb-6 flex justify-center ${animated ? 'apx-signup-welcome-enter' : ''}`}>
          <Logo className="w-40 max-w-full" />
        </div>
        <section className={`rounded-2xl border border-white/10 bg-[#171719]/95 p-5 shadow-2xl backdrop-blur-xl sm:p-8 ${animated ? 'apx-signup-welcome-enter' : ''}`}>
          <p className="text-xs font-semibold tracking-[0.2em] text-accent-soft">{eyebrow}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h1>
          {description ? <p className="mt-2 text-sm leading-6 text-muted">{description}</p> : null}
          <div className="mt-6">{children}</div>
          {footer ? <div className="mt-5 border-t border-line pt-4">{footer}</div> : null}
        </section>
      </div>
    </main>
  )
}
