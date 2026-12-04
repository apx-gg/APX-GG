import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { EyeOff, Headphones, Mic, MicOff, PhoneOff, X } from 'lucide-react'
import type { OverlayRuntimeSnapshot, OverlayVoiceParticipant } from './types.js'

export function OverlayApp() {
  const bridge = window.apxOverlay
  const [snapshot, setSnapshot] = useState<OverlayRuntimeSnapshot | null>(null)

  useEffect(() => {
    if (!bridge) return
    let live = true
    const unsubscribe = bridge.subscribe((next) => { if (live) setSnapshot(next) })
    void bridge.getSnapshot().then((initial) => { if (live) setSnapshot(initial) }).catch(() => undefined)
    return () => { live = false; unsubscribe() }
  }, [bridge])

  useEffect(() => {
    if (!snapshot?.interactive || !bridge) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bridge.exitInteractive()
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [bridge, snapshot?.interactive])

  const mode = snapshot?.settings.voiceHudMode
  const participants = useMemo(() => mode === 'compact'
    ? (snapshot?.voice.participants ?? []).filter((participant) => participant.speaking)
    : snapshot?.voice.participants ?? [], [mode, snapshot?.voice.participants])

  if (!snapshot?.settings.enabled || !snapshot.visible) return null

  const { settings, voice, interactive } = snapshot
  const showVoice = settings.voiceHudEnabled && mode !== 'hidden'
  if (!showVoice && !interactive) return null

  const title = voice.status === 'connected' ? voice.channelName || 'APX Voice' : voice.status === 'connecting' ? 'Connecting to voice' : 'Voice idle'
  const connected = voice.status === 'connected'

  return <main
    className={`overlay-root ${interactive ? 'overlay-root--interactive' : ''} ${settings.reducedMotion ? 'overlay-root--reduced' : ''}`}
    style={{ '--overlay-opacity': String(settings.opacity) } as CSSProperties}
    aria-label="APX Overlay"
  >
    <section className="overlay-card" aria-label="APX voice HUD">
      <header className={`overlay-header ${interactive ? 'overlay-header--drag' : ''}`}>
        <span aria-hidden="true" className={`overlay-mark ${connected ? 'overlay-mark--connected' : ''}`} />
        <span className="overlay-label">{settings.streamerMode ? 'APX VOICE' : title}</span>
        <span className="overlay-status">{connected ? `${voice.participants.length} here` : voice.status === 'connecting' ? 'Connecting' : 'Idle'}</span>
        {interactive ? <div className="overlay-controls">
          {connected ? <>
            <button type="button" className={`overlay-button ${voice.participants.find((person) => person.id === voice.currentUserId)?.muted ? 'overlay-button--active' : ''}`} aria-label="Toggle microphone mute" title="Toggle microphone mute" onClick={() => bridge?.requestAction('toggle-microphone')}>
              {voice.participants.find((person) => person.id === voice.currentUserId)?.muted ? <MicOff size={13} /> : <Mic size={13} />}
            </button>
            <button type="button" className={`overlay-button ${voice.participants.find((person) => person.id === voice.currentUserId)?.deafened ? 'overlay-button--active' : ''}`} aria-label="Toggle deafen" title="Toggle deafen" onClick={() => bridge?.requestAction('toggle-deafen')}><Headphones size={13} /></button>
            <button type="button" className="overlay-button overlay-button--danger" aria-label="Disconnect from voice" title="Disconnect from voice" onClick={() => bridge?.requestAction('leave-voice')}><PhoneOff size={13} /></button>
          </> : null}
          <button type="button" className="overlay-button" aria-label="Return to passive HUD" title="Return to passive HUD" onClick={() => bridge?.exitInteractive()}><X size={13} /></button>
          <button type="button" className="overlay-button" aria-label="Hide overlay" title="Hide overlay" onClick={() => bridge?.hide()}><EyeOff size={13} /></button>
        </div> : null}
      </header>

      {showVoice && mode === 'minimal' ? <div className="overlay-minimal">
        <span className="overlay-speaking" aria-hidden="true" />
        <span className="overlay-minimal-count">{connected ? `${voice.participants.length} in voice` : 'No active call'}</span>
      </div> : null}

      {showVoice && mode !== 'minimal' ? connected && participants.length ? <div className="overlay-participants" aria-label="Voice participants">
        {participants.map((participant) => <Participant key={participant.id} participant={participant} streamerMode={settings.streamerMode} currentUser={participant.id === voice.currentUserId} />)}
      </div> : <div className="overlay-idle" role="status">{voice.status === 'connecting' ? 'Voice is connecting.' : connected ? 'No one is speaking right now.' : 'Join an APX voice call to see participants here.'}</div> : null}
    </section>
  </main>
}

function Participant({ participant, streamerMode, currentUser }: { participant: OverlayVoiceParticipant; streamerMode: boolean; currentUser: boolean }) {
  const name = streamerMode ? currentUser ? 'You' : 'Player' : currentUser ? `${participant.displayName} · You` : participant.displayName
  const initials = streamerMode ? currentUser ? 'Y' : 'AP' : participant.displayName.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'AP'
  return <div className={`overlay-participant ${participant.speaking ? 'overlay-participant--speaking' : ''}`}>
    <span className="overlay-avatar" aria-hidden="true">{participant.avatarUrl && !streamerMode ? <img src={participant.avatarUrl} alt="" /> : initials}</span>
    <span className="overlay-participant-name">{name}</span>
    <span className="overlay-participant-state">
      {participant.speaking ? <span className="overlay-speaking" title="Speaking" aria-label="Speaking" /> : null}
      {participant.muted ? <MicOff size={11} aria-label="Muted" /> : null}
      {participant.deafened ? <Headphones size={11} aria-label="Deafened" /> : null}
    </span>
  </div>
}
