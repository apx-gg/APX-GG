import { ArrowRight, Lightbulb, Sparkles, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { firstLoginAnnouncement } from '../data/whatsNew.ts'
import { Modal } from './Modal.tsx'
import { primaryButton, secondaryButton } from '../styles/ui.ts'
import { supabase } from '../lib/supabase.ts'

const stepIcons = [Lightbulb, Users, Sparkles]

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
  catch { /* Keep the Roadmap introduction available if browser storage is disabled. */ }
  if (!tourGateResolved || tourRequired || alreadySeen || dismissedKey === launchKey) return null

  function dismiss() {
    try { window.localStorage.setItem(launchKey, 'seen') }
    catch { /* Dismiss for this page session if local storage is disabled. */ }
    setDismissedKey(launchKey)
  }

  return <Modal title="What’s new at APX" onClose={dismiss} panelClassName="apx-roadmap-intro-modal">
    <div className="space-y-5">
      <section className="apx-roadmap-intro-card release-hero relative overflow-hidden rounded-xl border border-accent/25 bg-surface p-5 sm:p-6">
        <div className="apx-roadmap-intro-glow" aria-hidden="true" />
        <div className="relative z-10">
          <p className="apx-roadmap-intro-eyebrow inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-accent-soft"><Sparkles size={13} />{firstLoginAnnouncement.eyebrow}</p>
          <h2 className="apx-roadmap-intro-title mt-3 text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-[1.75rem]">{firstLoginAnnouncement.title}</h2>
          <p className="apx-roadmap-intro-summary mt-2 max-w-lg text-sm leading-6 text-muted">{firstLoginAnnouncement.summary}</p>
          <ol aria-label="How players shape APX" className="apx-roadmap-intro-steps mt-6 grid gap-2 sm:grid-cols-3">
            {firstLoginAnnouncement.steps.map((step, index) => {
              const Icon = stepIcons[index] ?? Sparkles
              return <li key={step.title} className="apx-roadmap-intro-step relative min-w-0 rounded-lg border border-white/[0.07] bg-black/25 p-3">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-accent/20 bg-accent/10 text-accent-soft"><Icon size={15} /></span>
                <span className="mt-3 block text-xs font-semibold text-ink">{step.title}</span>
                <span className="mt-1 block text-[11px] leading-5 text-muted">{step.detail}</span>
              </li>
            })}
          </ol>
        </div>
        <div className="release-hero-mark" aria-hidden="true">APX</div>
      </section>
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondaryButton} onClick={dismiss}>Continue</button>
        <Link className={primaryButton} to={firstLoginAnnouncement.actionHref} onClick={dismiss}>{firstLoginAnnouncement.actionLabel}<ArrowRight size={14} /></Link>
      </footer>
    </div>
  </Modal>
}
