import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { focusRing } from '../styles/ui.ts'
import { card } from '../styles/ui.ts'

export function ActionCard({
  icon: Icon,
  title,
  description,
  label,
  to,
  onClick,
}: {
  icon: LucideIcon
  title: string
  description: string
  label: string
  to?: string
  onClick?: () => void
}) {
  const actionClass = `mt-4 text-sm font-medium text-accent-soft transition-colors hover:text-ink ${focusRing}`

  return (
    <article className={`${card} flex h-full flex-col p-4`}>
      <span className="grid h-9 w-9 place-items-center rounded-lg bg-background text-accent-soft">
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <h3 className="mt-4 text-sm font-medium text-ink">{title}</h3>
      <p className="mt-1 flex-1 text-sm leading-6 text-muted">{description}</p>
      {to ? (
        <Link to={to} className={actionClass}>
          {label}
        </Link>
      ) : (
        <button type="button" className={`${actionClass} text-left`} onClick={onClick}>
          {label}
        </button>
      )}
    </article>
  )
}
