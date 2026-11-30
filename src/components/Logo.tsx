import wordmark from '../assets/apx-wordmark.png'
import { cn } from '../lib/cn.ts'

export function Logo({ className }: { className?: string }) {
  return (
    <img
      src={wordmark}
      alt="APX.GG — Overcome"
      className={cn('block h-auto w-44 select-none', className)}
      draggable={false}
      style={{ mixBlendMode: 'lighten' }}
    />
  )
}
