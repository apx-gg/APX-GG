import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../Logo.tsx'
import { card } from '../../styles/ui.ts'

export function AuthShell({
  eyebrow = 'BUILT BY PLAYERS. FOR PLAYERS.',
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
      <div className="w-full max-w-[440px]">
        <Link to="/login" aria-label="APX.GG sign in" className="mb-6 flex justify-center">
          <Logo className="w-40 max-w-full" />
        </Link>
        <section className={`${card} p-5 shadow-2xl sm:p-7`}>
          <p className="text-[10px] font-medium tracking-[0.17em] text-accent-soft">{eyebrow}</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
          <div className="mt-6">{children}</div>
          {footer ? <div className="mt-5 border-t border-line pt-4">{footer}</div> : null}
        </section>
        <p className="mt-5 text-center text-[11px] tracking-wide text-muted">STOP GUESSING. START IMPROVING.</p>
      </div>
    </main>
  )
}
