import {useMotion} from '../resourcePolicy.ts'
import { useEffect, useState } from 'react'
import { Waves } from 'lucide-react'
import type { VisiblePresenceStatus } from '../services/presence.ts'

const appearance: Record<VisiblePresenceStatus, { label: string; color: string }> = {
  online: { label: 'Online', color: 'bg-emerald-400' },
  away: { label: 'Away', color: 'bg-amber-300' },
  looking_for_match: { label: 'Looking for match', color: 'bg-accent-soft' },
  in_lobby: { label: 'In lobby', color: 'bg-cyan-300' },
  in_match: { label: 'In match', color: 'bg-rose-400' },
  offline: { label: 'Offline', color: 'bg-zinc-600' },
}

export function PresenceIndicator({
  status,
  compact = false,
  activityLabel,
  animateSurfing = false,
}: {
  status: VisiblePresenceStatus
  compact?: boolean
  activityLabel?: string | null
  animateSurfing?: boolean
}) {
  const style = appearance[status]
  const canShowSurfing = useMotion() && animateSurfing && status === 'online' && activityLabel === 'Surfing APX'
  const [showSurfing, setShowSurfing] = useState(false)

  useEffect(() => {
    setShowSurfing(false)
    if (!canShowSurfing) return
    const timer = window.setInterval(() => setShowSurfing((current) => !current), 2600)
    return () => window.clearInterval(timer)
  }, [canShowSurfing])

  const surfingLabel = <><span className="apx-surfing-mark" aria-hidden="true"><span className="apx-surfing-board" /><Waves size={13} strokeWidth={1.8} /></span>Surfing APX</>
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted transition-colors duration-200" aria-label={`Player status: ${style.label}${activityLabel ? `, ${activityLabel}` : ''}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-200 ${style.color} ${status === 'online' ? 'apx-presence-online' : ''}`} aria-hidden="true" />
      {!compact ? <span key={canShowSurfing && showSurfing ? 'surfing' : 'status'} className={`truncate transition-colors duration-200 ${canShowSurfing ? 'apx-presence-switch' : ''}`}>
        {canShowSurfing ? showSurfing ? surfingLabel : style.label : <>{style.label}{activityLabel ? ` · ${activityLabel}` : ''}</>}
      </span> : null}
      {compact && activityLabel ? <span key={canShowSurfing && showSurfing ? 'surfing' : 'status'} className={`truncate transition-colors duration-200 ${canShowSurfing ? 'apx-presence-switch' : ''}`}>
        {canShowSurfing ? showSurfing ? surfingLabel : style.label : activityLabel}
      </span> : null}
    </span>
  )
}
