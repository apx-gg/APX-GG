import { Headphones } from 'lucide-react'

export function VoiceDeafenIcon({ deafened, size = 15 }: { deafened: boolean; size?: number }) {
  return <span className="relative inline-grid place-items-center" aria-hidden="true">
    <Headphones size={size} />
    {deafened ? <span className="absolute -inset-x-0.5 top-1/2 h-px rotate-45 bg-current" /> : null}
  </span>
}
