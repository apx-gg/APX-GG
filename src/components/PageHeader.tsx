export function PageHeader({
  title,
}: {
  eyebrow?: string
  title: string
  description: string
}) {
  return (
    <header className="mb-5">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
    </header>
  )
}
