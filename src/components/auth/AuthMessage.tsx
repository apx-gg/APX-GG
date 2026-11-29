import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export function AuthMessage({
  children,
  tone = 'error',
}: {
  children: ReactNode
  tone?: 'error' | 'success' | 'info'
}) {
  const toneClass = {
    error: 'border-rose-400/25 bg-rose-400/[0.07] text-rose-200',
    success: 'border-emerald-400/25 bg-emerald-400/[0.07] text-emerald-200',
    info: 'border-accent/25 bg-accent-muted text-accent-soft',
  }[tone]

  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-3 py-2.5 text-sm leading-5', toneClass)}>
      {children}
    </p>
  )
}
