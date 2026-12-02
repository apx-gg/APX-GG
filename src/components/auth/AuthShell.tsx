import type { ReactNode } from 'react'
import { Logo } from '../Logo.tsx'

export function AuthShell({
  eyebrow = 'BUILT BY GAMERS. FOR GAMERS.',
  title,
  description,
  children,
  footer,
}: {
  eyebrow?: string
  title: string
  description: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center overflow-y-auto bg-background px-4 py-8">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex justify-center">
          <Logo className="w-40 max-w-full" />
        </div>
        <section className="rounded-2xl border border-white/10 bg-[#171719]/95 p-5 shadow-2xl backdrop-blur-xl sm:p-8">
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
