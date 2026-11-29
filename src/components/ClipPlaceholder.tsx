import { Play } from 'lucide-react'

export function ClipPlaceholder({ label, game }: { label: string; game: string }) {
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-background px-4 text-center">
      <span className="grid h-8 w-8 place-items-center rounded-full border border-line text-muted">
        <Play size={14} />
      </span>
      <p className="text-[11px] tracking-wide text-muted">{game}</p>
      <p className="text-sm text-ink">{label}</p>
      <p className="text-[11px] text-muted">Clip preview placeholder</p>
    </div>
  )
}
