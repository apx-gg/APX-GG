import { PageHeader } from "../components/PageHeader.tsx"
import { card } from "../styles/ui.ts"

export function SectionPlaceholder({ title }: { title: string }) {
  return (
    <div>
      <PageHeader
        eyebrow="APX.GG"
        title={title}
        description="This section is part of the APX.GG foundation and will be built in a future step."
      />
      <div className={`${card} p-5`}>
        <p className="text-sm font-medium text-ink">Coming soon</p>
        <p className="mt-2 text-sm leading-6 text-muted">
          Your dashboard and navigation are ready. Features for this section are not connected yet.
        </p>
      </div>
    </div>
  )
}
