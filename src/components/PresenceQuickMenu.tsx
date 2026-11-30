import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, EyeOff, LoaderCircle } from 'lucide-react'
import { usePresence } from '../context/PresenceContext.tsx'
import type { ManualPresenceStatus } from '../services/presence.ts'
import { focusRing } from '../styles/ui.ts'
import { PresenceIndicator } from './PresenceIndicator.tsx'

const options: { value: ManualPresenceStatus; label: string }[] = [
  { value: 'online', label: 'Online' },
  { value: 'away', label: 'Away' },
]

export function PresenceQuickMenu() {
  const { preference, loading, error, ownStatus, setStatus, setAppearOffline } = usePresence()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  async function update(action: () => Promise<void>) {
    setBusy(true)
    setLocalError(null)
    try {
      await action()
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Presence could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        className={`inline-flex min-h-7 items-center gap-1.5 rounded-md px-1.5 text-left transition-colors hover:bg-white/5 ${focusRing}`}
        aria-label="Change presence status"
        aria-haspopup="true"
        aria-expanded={open}
        disabled={loading || !preference}
        onClick={() => setOpen((value) => !value)}
      >
        {loading ? <LoaderCircle size={12} className="animate-spin text-muted" /> : <PresenceIndicator status={ownStatus} />}
        {preference?.appear_offline ? <EyeOff size={12} className="text-muted" aria-label="Appearing offline to other players" /> : null}
        <ChevronDown size={12} className="text-muted" />
      </button>

      {open ? (
        <div className="apx-popover-enter absolute left-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-card p-1.5 shadow-xl" role="group" aria-label="Presence options">
          <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-medium uppercase tracking-[0.12em] text-muted">Set your status</p>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              disabled={busy}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-ink transition-colors hover:bg-white/5 disabled:opacity-50 ${focusRing}`}
              onClick={() => void update(async () => { await setStatus(option.value); setOpen(false) })}
            >
              <span className="flex items-center gap-2"><PresenceIndicator status={option.value} compact />{option.label}</span>
              {preference?.status === option.value ? <Check size={13} className="text-accent-soft" /> : null}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <button
            type="button"
            disabled={busy}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-ink transition-colors hover:bg-white/5 disabled:opacity-50 ${focusRing}`}
            onClick={() => void update(async () => { await setAppearOffline(!preference?.appear_offline) })}
          >
            <span className="flex items-center gap-2"><EyeOff size={13} className="text-muted" />Appear Offline</span>
            <span className={`h-3.5 w-3.5 rounded border ${preference?.appear_offline ? 'border-accent bg-accent' : 'border-line'}`} aria-hidden="true" />
          </button>
          {busy ? <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] text-muted"><LoaderCircle size={11} className="animate-spin" />Saving…</p> : null}
          {localError || error ? <p role="alert" className="px-2.5 py-1.5 text-[10px] leading-4 text-rose-300">{localError ?? error}</p> : null}
        </div>
      ) : null}
    </div>
  )
}
