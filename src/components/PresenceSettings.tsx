import { useState } from 'react'
import { LoaderCircle, Shield, Signal } from 'lucide-react'
import { usePresence } from '../context/PresenceContext.tsx'
import { card } from '../styles/ui.ts'

export function PresenceSettings() {
  const { preference, loading, error, setAppearOffline } = usePresence()
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  async function update(action: () => Promise<void>) {
    setBusy(true)
    setLocalError(null)
    try {
      await action()
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Presence preference could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${card} p-3 sm:p-4`}>
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent/10 text-accent-soft"><Signal size={17} /></span>
        <div>
          <p className="text-[11px] font-medium tracking-[0.14em] text-accent-soft">APX SOCIAL</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Presence</h2>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-muted">Change your status from the quick control beside your name. You’ll appear Away after 30 minutes without activity.</p>
        </div>
      </div>

      {loading ? <p className="mt-5 flex items-center gap-2 text-sm text-muted"><LoaderCircle size={15} className="animate-spin" /> Loading presence settings…</p> : null}
      {!loading && preference ? (
        <div className="mt-5 max-w-xl">
          <div className="rounded-xl border border-line bg-background/70 p-3.5">
            <div className="flex items-start gap-3">
              <Shield size={16} className="mt-0.5 shrink-0 text-accent-soft" />
              <div className="min-w-0 flex-1">
                <label htmlFor="apx-appear-offline" className="text-sm font-medium text-ink">Appear Offline</label>
                <p className="mt-1 text-xs leading-5 text-muted">Hides your presence and game activity from other players. APX still works normally.</p>
              </div>
              <input
                id="apx-appear-offline"
                type="checkbox"
                checked={preference.appear_offline}
                disabled={busy}
                className="mt-1 h-4 w-4 accent-violet-500"
                onChange={(event) => void update(() => setAppearOffline(event.target.checked))}
              />
            </div>
          </div>
        </div>
      ) : null}

      {error || localError ? <p role="alert" className="mt-4 text-xs leading-5 text-rose-300">{localError ?? error}</p> : null}
      <p className="mt-4 text-xs leading-5 text-muted">Lobby and match statuses are manual. APX does not detect activity inside external games. Web activity is tracked without recording keystrokes; system-wide activity needs the future desktop companion.</p>
    </section>
  )
}
