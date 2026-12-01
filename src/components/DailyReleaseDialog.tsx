import { ArrowRight, Clock3, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useEffect } from 'react'
import { firstLoginAnnouncement, latestPublishedRelease, formatReleaseDate, type ReleaseNotes } from '../data/whatsNew.ts'
import { loadPublicReleases } from '../services/developer.ts'
import { toReleaseNotes } from '../lib/releases.ts'
import { Modal } from './Modal.tsx'
import { primaryButton } from '../styles/ui.ts'

function localDayKey(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function DailyReleaseDialog({ userId }: { userId: string }) {
  const [release, setRelease] = useState<ReleaseNotes | null>(latestPublishedRelease)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let current = true
    void loadPublicReleases().then((releases) => {
      if (current && releases.length) setRelease(toReleaseNotes(releases[0]))
    }).catch(() => {
      // Preserve the bundled announcement if the developer migration is not applied.
    }).finally(() => { if (current) setReady(true) })
    return () => { current = false }
  }, [])

  if (!ready || !release) return null
  const launchKey = `apx-launch-announcement:${userId}:${firstLoginAnnouncement.id}`
  let launchAlreadySeen = false
  try { launchAlreadySeen = window.localStorage.getItem(launchKey) === 'seen' }
  catch { /* Show the announcement if browser storage is disabled. */ }
  const activeRelease = launchAlreadySeen ? release : firstLoginAnnouncement
  const seenKey = `apx-whats-new-seen:${userId}:${activeRelease.id}:${localDayKey()}`
  let alreadySeen = false
  try { alreadySeen = window.localStorage.getItem(seenKey) === 'seen' }
  catch { /* Keep the announcement visible if browser storage is disabled. */ }
  if (alreadySeen || dismissedKey === seenKey) return null
  const highlight = activeRelease.highlights[0]
  if (!highlight) return null

  function dismiss() {
    try {
      window.localStorage.setItem(seenKey, 'seen')
      if (activeRelease.id === firstLoginAnnouncement.id) window.localStorage.setItem(launchKey, 'seen')
    } catch {
      // Dismiss for this page session if local storage is disabled.
    }
    setDismissedKey(seenKey)
  }

  return <Modal title="What’s new at APX" onClose={dismiss} panelClassName="apx-release-dialog-enter">
    <div className="space-y-4">
      <section className="release-hero relative overflow-hidden rounded-lg border border-accent/25 bg-surface p-5">
        <div className="relative z-10">
          <p className="inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.16em] text-accent-soft"><Sparkles size={13} /> APX UPDATE</p>
          <h2 className="mt-3 text-xl font-semibold leading-tight text-ink">{highlight.title}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">{highlight.summary}</p>
          <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
            <span>{activeRelease.version}</span>
            {activeRelease.releasedAt ? <span className="inline-flex items-center gap-1"><Clock3 size={11} />{formatReleaseDate(activeRelease.releasedAt)}</span> : null}
          </div>
        </div>
        <div className="release-hero-mark" aria-hidden="true">APX</div>
      </section>
      <footer className="flex flex-wrap justify-end gap-2">
        {activeRelease.id === firstLoginAnnouncement.id
          ? <a className={primaryButton} href="https://apx-gg.vercel.app/download" target="_blank" rel="noopener noreferrer" onClick={dismiss}>Visit APX download hub <ArrowRight size={14} /></a>
          : null}
        <button type="button" className={primaryButton} onClick={dismiss}>Continue</button>
      </footer>
    </div>
  </Modal>
}
