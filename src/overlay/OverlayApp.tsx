import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Bell, CircleAlert, EyeOff, Headphones, Mic, MicOff, PhoneOff, RotateCcw, Sparkles, X } from 'lucide-react'
import type { OverlayPreviewSample, OverlayRuntimeSnapshot, OverlaySettings, OverlayVoiceParticipant } from './types.js'

const previewNotices = {
  replay: { title: 'Replay saved', detail: 'Find it later in Studio.', icon: RotateCcw, severity: 'info' },
  highlight: { title: 'Highlight marked.', detail: '01:25:44 · Find it later in Studio.', icon: Sparkles, severity: 'info' },
  storage: { title: 'Low recording storage', detail: 'Free space or choose another drive.', icon: CircleAlert, severity: 'important' },
  failure: { title: 'Recording failed', detail: 'Open Studio for details.', icon: CircleAlert, severity: 'critical' },
  dnd: { title: 'Direct message', detail: 'Open APX to read it.', icon: Bell, severity: 'info' },
} as const

function LayoutPreview({ sample, settings }: { sample: OverlayPreviewSample; settings: OverlaySettings }) {
  if (sample !== 'speaker' && sample !== 'speakers') {
    const { title, detail, icon: Icon, severity } = previewNotices[sample]
    return <section className={`overlay-card overlay-layout-preview overlay-event--${severity}`} aria-label="Overlay layout preview">
      <header className="overlay-header"><span className="overlay-label">Layout preview</span></header>
      <div className="overlay-preview-notice"><Icon size={16} className={sample === 'highlight' ? 'overlay-highlight-icon' : undefined} aria-hidden="true" />
        <div className="overlay-event-copy"><strong>{title}</strong><span>{detail}</span></div>
      </div>
    </section>
  }
  const names = ['Alex', 'Sam', 'Morgan', 'Jamie', 'Taylor', 'Robin'].slice(0, sample === 'speaker' ? 1 : settings.maxSpeakers)
  const noticesOnly = !settings.voiceHudEnabled || settings.voiceHudMode === 'hidden' || settings.policy.delivery.speaker === 'history'
  return <section className="overlay-card overlay-layout-preview" aria-label="Overlay layout preview">
    <header className="overlay-header"><span className="overlay-label">Layout preview</span></header>
    {noticesOnly ? <div className="overlay-idle">Voice HUD hidden</div>
      : settings.voiceHudMode === 'minimal' ? <div className="overlay-minimal"><span className="overlay-speaking" /><span className="overlay-minimal-count">{names.length} in voice</span></div>
      : <div className="overlay-participants">{names.map((name) => <Participant key={name}
        participant={{ id: name, displayName: name, speaking: true, muted: false, deafened: false }}
        streamerMode={settings.streamerMode} currentUser={false} avatars={settings.avatars} usernames={settings.usernames} />)}</div>}
  </section>
}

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

  if (!snapshot?.visible) return null

  const { settings, voice, interactive, layoutPreview } = snapshot
  const showVoice = settings.voiceHudEnabled && settings.policy.delivery.speaker !== 'history' && mode !== 'hidden'
    && !voice.participants.find((person) => person.id === voice.currentUserId)?.deafened
  const showPeople = !layoutPreview && ((showVoice && voice.status === 'connected' && participants.length > 0) || interactive)
  if (!layoutPreview && !showPeople && !snapshot.events.length) return null

  const title = voice.status === 'connected' ? voice.channelName || 'APX Voice' : voice.status === 'connecting' ? 'Connecting to voice' : 'Voice idle'
  const connected = voice.status === 'connected'

  return <main
    className={`overlay-root ${interactive ? 'overlay-root--interactive' : ''} ${settings.reducedMotion ? 'overlay-root--reduced' : ''}`}
    style={{ '--overlay-opacity': String(settings.opacity) } as CSSProperties}
    aria-label="APX Overlay"
  >
    {layoutPreview && <LayoutPreview sample={layoutPreview} settings={settings} />}
    {showPeople && <section className="overlay-card overlay-voice" aria-label="Voice activity">
      {interactive && <header className="overlay-header overlay-header--drag">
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
      </header>}

      {showVoice && mode === 'minimal' ? <div className="overlay-minimal">
        <span className="overlay-speaking" aria-hidden="true" />
        <span className="overlay-minimal-count">{connected ? `${voice.participants.length} in voice` : 'No active call'}</span>
      </div> : null}

      {showVoice && mode !== 'minimal' ? connected && participants.length ? <div className="overlay-participants" aria-label="Voice participants">
        {participants.slice(0, settings.maxSpeakers).map((participant) => <Participant key={participant.id} participant={participant} streamerMode={settings.streamerMode} currentUser={participant.id === voice.currentUserId} avatars={settings.avatars} usernames={settings.usernames} />)}
        {participants.length > settings.maxSpeakers && <span className="overlay-status">+{participants.length - settings.maxSpeakers} more</span>}
      </div> : <div className="overlay-idle" role="status">{voice.status === 'connecting' ? 'Voice is connecting.' : connected ? 'No one is speaking right now.' : 'Join an APX voice call to see participants here.'}</div> : null}
    </section>}
    {interactive && <section className="overlay-card overlay-studio" aria-label="Studio controls">
      <button type="button" className="overlay-button overlay-highlight-button" disabled={!snapshot.canMarkHighlight}
        onClick={() => bridge?.requestAction('mark-highlight')} aria-describedby={snapshot.canMarkHighlight ? undefined : 'overlay-highlight-hint'}>
        <Sparkles size={15} aria-hidden="true" /> Mark Highlight
      </button>
      {!snapshot.canMarkHighlight && <p id="overlay-highlight-hint">Available during an active full recording.</p>}
    </section>}
    {snapshot.events.map((event) => <section key={`${event.key}:${event.at}`} className={`overlay-card overlay-event overlay-event--${event.severity}`}
      style={{ '--overlay-event-time': `${event.expires - event.at}ms` } as CSSProperties} role={event.severity === 'critical' ? 'alert' : 'status'}>
      {event.category === 'highlight' && event.severity === 'info' && <Sparkles className="overlay-highlight-icon" size={16} aria-hidden="true" />}
      <div className="overlay-event-copy">
        <strong>{event.title}</strong>
        {event.detail && <span>{event.detail}</span>}
      </div>
    </section>)}
  </main>
}

function Participant({ participant, streamerMode, currentUser, avatars, usernames }: { participant: OverlayVoiceParticipant; streamerMode: boolean; currentUser: boolean; avatars: boolean; usernames: boolean }) {
  const name = streamerMode ? currentUser ? 'You' : 'Player' : currentUser ? `${participant.displayName} · You` : participant.displayName
  const initials = streamerMode ? currentUser ? 'Y' : 'AP' : participant.displayName.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'AP'
  return <div className={`overlay-participant ${participant.speaking ? 'overlay-participant--speaking' : ''}`}>
    {avatars && <span className="overlay-avatar" aria-hidden="true">{participant.avatarUrl && !streamerMode ? <img src={participant.avatarUrl} alt="" /> : initials}</span>}
    {usernames && <span className="overlay-participant-name">{name}</span>}
    <span className="overlay-participant-state">
      {participant.speaking ? <span className="overlay-speaking" title="Speaking" aria-label="Speaking" /> : null}
      {participant.muted ? <MicOff size={11} aria-label="Muted" /> : null}
      {participant.deafened ? <Headphones size={11} aria-label="Deafened" /> : null}
    </span>
  </div>
}
