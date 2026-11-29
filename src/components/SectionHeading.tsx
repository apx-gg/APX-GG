import { Link } from 'react-router-dom'

export function SectionHeading({
  title,
  to,
  action,
}: {
  title: string
  to?: string
  action?: string
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-sm font-medium text-ink">{title}</h2>
      {to && action ? (
        <Link to={to} className="text-xs text-accent-soft transition-colors hover:text-ink">
          {action}
        </Link>
      ) : null}
    </div>
  )
}
