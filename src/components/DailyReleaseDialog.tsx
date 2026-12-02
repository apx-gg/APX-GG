import { ArrowRight, Clock3, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { firstLoginAnnouncement, formatReleaseDate } from '../data/whatsNew.ts'
import { Modal } from './Modal.tsx'
import { primaryButton } from '../styles/ui.ts'
import { supabase } from '../lib/supabase.ts'

export function DailyReleaseDialog({ userId }: { userId: string }) {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [tourGateResolved, setTourGateResolved] = useState(!supabase)
  const [tourRequired, setTourRequired] = useState(false)
  const launchKey = `apx-launch-announcement:${userId}:${firstLoginAnnouncement.id}`

  useEffect(() => {
    if (!supabase) return
    let active = true

    const updateTourGate = (status: string | null | undefined) => {
      if (!active) return
      setTourRequired(status === 'tour_in_progress')
      setTourGateResolved(true)
    }

    void supabase.from('apx_onboarding_state').select('status').eq('user_id', userId).maybeSingle().then(({ data, error }) => {
      if (!error) updateTourGate(data?.status)
    })

    const channel = supabase
      .channel(`release-after-tour:${userId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'apx_onboarding_state', filter: `user_id=eq.${userId}` }, (payload) => {
        updateTourGate((payload.new as { status?: string }).status)
      })
      .subscribe()

    const onTourCompleted = () => updateTourGate('tour_complete')
    window.addEventListener('apx-tour-completed', onTourCompleted)

    return () => {
      active = false
      window.removeEventListener('apx-tour-completed', onTourCompleted)
      void supabase?.removeChannel(channel)
    }
  }, [userId])

  let alreadySeen = false
  try { alreadySeen = window.localStorage.getItem(launchKey) === 'seen' }
  catch { /* Keep the launch announcement available if browser storage is disabled. */ }
  if (!tourGateResolved || tourRequired || alreadySeen || dismissedKey === launchKey) return null
  const highlight = firstLoginAnnouncement.highlights[0]
  if (!highlight) return null

  function dismiss() {
    try {
      window.localStorage.setItem(launchKey, 'seen')
    } catch {
      // Dismiss for this page session if local storage is disabled.
    }
    setDismissedKey(launchKey)
  }

  return <Modal title="What’s new at APX" onClose={dismiss} panelClassName="apx-release-dialog-enter">
    <div className="space-y-4">
      <section className="release-hero relative overflow-hidden rounded-lg border border-accent/25 bg-surface p-5">
        <div className="relative z-10">
          <p className="inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-accent-soft"><Sparkles size={13} /> APX UPDATE</p>
          <h2 className="mt-3 text-xl font-semibold leading-tight text-ink">{highlight.title}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">{highlight.summary}</p>
          <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
            <span>{firstLoginAnnouncement.version}</span>
            {firstLoginAnnouncement.releasedAt ? <span className="inline-flex items-center gap-1"><Clock3 size={11} />{formatReleaseDate(firstLoginAnnouncement.releasedAt)}</span> : null}
          </div>
        </div>
        <div className="release-hero-mark" aria-hidden="true">APX</div>
      </section>
      <footer className="flex flex-wrap justify-end gap-2">
        <a className={primaryButton} href="https://apx-gg.vercel.app/download" target="_blank" rel="noopener noreferrer" onClick={dismiss}>Visit APX download hub <ArrowRight size={14} /></a>
        <button type="button" className={primaryButton} onClick={dismiss}>Continue</button>
      </footer>
    </div>
  </Modal>
}
