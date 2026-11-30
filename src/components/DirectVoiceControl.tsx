import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Mic, MicOff, Phone, PhoneOff, Settings2, X } from 'lucide-react'
import { Room, RoomEvent, Track } from 'livekit-client'
import { supabase } from '../lib/supabase.ts'
import { getInitials } from '../lib/username.ts'
import { useAppState } from '../context/AppState.tsx'
import { playVoiceCallLeaveSound, playVoiceDeafenSound, playVoiceJoinPing, playVoiceLeavePing, playVoiceMuteSound, primeNotificationSound } from '../lib/notificationSound.ts'
import { Avatar } from './Avatar.tsx'
import { VoiceDeafenIcon } from './VoiceDeafenIcon.tsx'
import { focusRing, primaryButton } from '../styles/ui.ts'

type VoiceAccess = { token: string; url: string }
type VoiceStatus = 'idle' | 'connecting' | 'connected'
export type VoiceMember = { id: string; username: string; display_name: string; avatar_url?: string | null }
export type VoiceRosterMember = VoiceMember & { speaking: boolean; microphoneEnabled: boolean; deafened: boolean }
type AudioProcessorSetup = { kind: Track.Kind.Audio; track: MediaStreamTrack; audioContext: AudioContext; element?: HTMLMediaElement; localTrack?: unknown }
type MicrophoneGainProcessor = {
  name: string
  processedTrack?: MediaStreamTrack
  source?: MediaStreamAudioSourceNode
  destination?: MediaStreamAudioDestinationNode
  init: (options: AudioProcessorSetup) => Promise<void>
  restart: (options: AudioProcessorSetup) => Promise<void>
  destroy: () => Promise<void>
}

type LiveMemberState = { speaking: boolean; microphoneEnabled: boolean; deafened: boolean; inVoice: boolean }

export function DirectVoiceControl({
  conversationId,
  currentUser,
  members,
  onConnectedChange,
  onRosterChange,
}: {
  conversationId: string
  currentUser: VoiceMember
  members: VoiceMember[]
  onConnectedChange?: (connected: boolean) => void
  onRosterChange?: (members: VoiceRosterMember[]) => void
}) {
  const { notificationSoundEnabled } = useAppState()
  const roomRef = useRef<Room | null>(null)
  const voiceSoundEnabledRef = useRef(notificationSoundEnabled)
  voiceSoundEnabledRef.current = notificationSoundEnabled
  const audioContainer = useRef<HTMLDivElement>(null)
  const gainNodeRef = useRef<GainNode | null>(null)
  const outputVolumeRef = useRef(100)
  const deafenedRef = useRef(false)
  const inputProcessorRef = useRef<MicrophoneGainProcessor | null>(null)
  const membersRef = useRef(members)
  const onRosterChangeRef = useRef(onRosterChange)
  membersRef.current = members
  onRosterChangeRef.current = onRosterChange
  const microphoneWasEnabledRef = useRef(true)
  const soloWarningTimerRef = useRef<number | null>(null)
  const soloEndTimerRef = useRef<number | null>(null)
  const joinedCountRef = useRef(0)
  const leaveInProgressRef = useRef(false)
  const controlAnimationTimerRef = useRef<number | null>(null)
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false)
  const [deafened, setDeafened] = useState(false)
  const [speakingIds, setSpeakingIds] = useState<string[]>([])
  const [voiceMemberStates, setVoiceMemberStates] = useState<Record<string, LiveMemberState>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [soloWarning, setSoloWarning] = useState(false)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [inputDeviceId, setInputDeviceId] = useState('')
  const [outputDeviceId, setOutputDeviceId] = useState('')
  const [inputVolume, setInputVolume] = useState(100)
  const [outputVolume, setOutputVolume] = useState(100)
  const [error, setError] = useState<string | null>(null)
  const [controlAnimation, setControlAnimation] = useState<'mute' | 'deafen' | 'leave' | null>(null)

  function animateControl(action: 'mute' | 'deafen' | 'leave') {
    setControlAnimation(action)
    if (controlAnimationTimerRef.current !== null) window.clearTimeout(controlAnimationTimerRef.current)
    controlAnimationTimerRef.current = window.setTimeout(() => setControlAnimation(null), 380)
  }

  const applyOutputVolume = useCallback((volume: number, mute = deafenedRef.current) => {
    audioContainer.current?.querySelectorAll('audio').forEach((audio) => {
      audio.volume = mute ? 0 : volume / 100
    })
  }, [])

  const updateMemberStates = useCallback((room: Room) => {
    const inVoice = [room.localParticipant, ...room.remoteParticipants.values()]
    const states: Record<string, LiveMemberState> = {}
    for (const participant of inVoice) {
      states[participant.identity] = {
        speaking: participant.isSpeaking,
        microphoneEnabled: participant.isMicrophoneEnabled,
        deafened: participant.attributes.apx_deafened === 'true',
        inVoice: true,
      }
    }
    setVoiceMemberStates(states)
    const roster = membersRef.current.flatMap((member) => {
      const state = states[member.id]
      return state ? [{
        ...member,
        speaking: state.speaking,
        microphoneEnabled: state.microphoneEnabled,
        deafened: state.deafened,
      }] : []
    })
    onRosterChangeRef.current?.(roster)
  }, [])

  const setMicrophoneGain = useCallback(async (room: Room, volume: number) => {
    const publication = room.localParticipant.getTrackPublication(Track.Source.Microphone)
    const track = publication?.track as { setProcessor?: (processor: MicrophoneGainProcessor) => Promise<void> } | undefined
    if (!track?.setProcessor) return
    if (!inputProcessorRef.current) {
      inputProcessorRef.current = {
        name: 'apx-microphone-level',
        async init({ track: sourceTrack, audioContext }) {
          const source = audioContext.createMediaStreamSource(new MediaStream([sourceTrack]))
          const gain = audioContext.createGain()
          const destination = audioContext.createMediaStreamDestination()
          gain.gain.value = volume / 100
          source.connect(gain)
          gain.connect(destination)
          gainNodeRef.current = gain
          inputProcessorRef.current!.processedTrack = destination.stream.getAudioTracks()[0]
          inputProcessorRef.current!.source = source
          inputProcessorRef.current!.destination = destination
        },
        async restart(options) { await this.destroy(); await this.init(options) },
        async destroy() {
          const processor = inputProcessorRef.current
          processor?.source?.disconnect()
          processor?.destination?.disconnect()
          gainNodeRef.current?.disconnect()
          gainNodeRef.current = null
          if (processor) {
            processor.processedTrack?.stop()
            processor.processedTrack = undefined
            delete processor.source
            delete processor.destination
          }
        },
      }
    }
    const processor = inputProcessorRef.current
    if (gainNodeRef.current) gainNodeRef.current.gain.value = volume / 100
    else await track.setProcessor(processor)
  }, [])

  useEffect(() => {
    onConnectedChange?.(status === 'connected')
  }, [onConnectedChange, status])

  useEffect(() => {
    if (!settingsOpen || status !== 'connected') return
    let live = true
    void navigator.mediaDevices.enumerateDevices().then((nextDevices) => {
      if (live) {
        setDevices(nextDevices.filter((device) => device.kind === 'audioinput' || device.kind === 'audiooutput'))
        const room = roomRef.current
        setInputDeviceId(room?.getActiveDevice('audioinput') ?? 'default')
        setOutputDeviceId(room?.getActiveDevice('audiooutput') ?? 'default')
      }
    }).catch(() => {
      if (live) setError('Audio devices could not be listed. Check your browser permissions.')
    })
    return () => { live = false }
  }, [settingsOpen, status])

  useEffect(() => {
    applyOutputVolume(outputVolume)
  }, [applyOutputVolume, outputVolume])

  useEffect(() => () => {
    const room = roomRef.current
    roomRef.current = null
    gainNodeRef.current?.disconnect()
    gainNodeRef.current = null
    if (room) void room.disconnect()
  }, [conversationId])

  async function leaveVoice() {
    if (leaveInProgressRef.current) return
    const room = roomRef.current
    if (!room) return
    leaveInProgressRef.current = true
    animateControl('leave')
    if (voiceSoundEnabledRef.current) playVoiceCallLeaveSound()
    await new Promise((resolve) => window.setTimeout(resolve, 160))
    roomRef.current = null
    gainNodeRef.current?.disconnect()
    gainNodeRef.current = null
    if (room) await room.disconnect()
    inputProcessorRef.current = null
    audioContainer.current?.replaceChildren()
    setStatus('idle')
    setMicrophoneEnabled(false)
    setDeafened(false)
    deafenedRef.current = false
    setSpeakingIds([])
    setVoiceMemberStates({})
    onRosterChangeRef.current?.([])
    leaveInProgressRef.current = false
  }

  async function joinVoice() {
    if (!supabase) {
      setError('APX is not connected to Supabase. Check the app configuration.')
      return
    }

    setError(null)
    primeNotificationSound()
    setStatus('connecting')
    const room = new Room({ adaptiveStream: true, dynacast: true })
    roomRef.current = room

    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio || !audioContainer.current) return
      const audio = track.attach()
      audio.autoplay = true
      audio.volume = deafenedRef.current ? 0 : outputVolumeRef.current / 100
      audioContainer.current.appendChild(audio)
    })
    room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((element) => element.remove()))
    room.on(RoomEvent.ParticipantConnected, () => {
      updateMemberStates(room)
      if (voiceSoundEnabledRef.current) playVoiceJoinPing()
    })
    room.on(RoomEvent.ParticipantDisconnected, () => {
      updateMemberStates(room)
      if (voiceSoundEnabledRef.current) playVoiceLeavePing()
    })
    room.on(RoomEvent.ParticipantAttributesChanged, () => updateMemberStates(room))
    room.on(RoomEvent.TrackMuted, () => updateMemberStates(room))
    room.on(RoomEvent.TrackUnmuted, () => updateMemberStates(room))
    room.on(RoomEvent.ActiveSpeakersChanged, (participants) => {
      const ids = participants.map((participant) => participant.identity)
      setSpeakingIds(ids)
      updateMemberStates(room)
    })
    room.on(RoomEvent.Disconnected, () => {
      if (roomRef.current === room) {
        roomRef.current = null
        setStatus('idle')
        setMicrophoneEnabled(false)
        setDeafened(false)
        deafenedRef.current = false
        setSpeakingIds([])
        setVoiceMemberStates({})
        onRosterChangeRef.current?.([])
        inputProcessorRef.current = null
      }
    })

    try {
      const { data, error: invokeError } = await supabase.functions.invoke<VoiceAccess>('livekit-token', { body: { conversationId } })
      if (roomRef.current !== room) return
      if (invokeError || !data?.token || !data.url) throw new Error('Voice access could not be verified. Confirm the APX voice function is deployed and try again.')

      await room.connect(data.url, data.token)
      await room.localParticipant.setMicrophoneEnabled(true)
      setMicrophoneEnabled(true)
      await setMicrophoneGain(room, inputVolume).catch(() => setError('Voice connected, but microphone level control is unavailable in this browser.'))
      setStatus('connected')
      await room.localParticipant.setAttributes({ apx_deafened: 'false' })
      updateMemberStates(room)
      if (voiceSoundEnabledRef.current) playVoiceJoinPing()
    } catch (cause) {
      if (roomRef.current !== room) {
        await room.disconnect()
        return
      }
      roomRef.current = null
      await room.disconnect()
      setStatus('idle')
      setMicrophoneEnabled(false)
      const denied = cause instanceof DOMException && cause.name === 'NotAllowedError'
      setError(denied
        ? 'Microphone access was blocked. Allow microphone access in your browser settings and try again.'
        : cause instanceof Error && cause.message.startsWith('Voice access could not be verified')
          ? cause.message
          : 'Voice could not connect. Check your microphone permission and network, then try again.')
    }
  }

  async function toggleMicrophone() {
    const room = roomRef.current
    if (!room || status !== 'connected' || deafened) return
    try {
      const nextEnabled = !microphoneEnabled
      await room.localParticipant.setMicrophoneEnabled(nextEnabled)
      setMicrophoneEnabled(nextEnabled)
      animateControl('mute')
      if (voiceSoundEnabledRef.current) playVoiceMuteSound(!nextEnabled)
      updateMemberStates(room)
      setError(null)
    } catch {
      setError('The microphone setting could not be changed.')
    }
  }

  async function toggleDeafen() {
    const room = roomRef.current
    if (!room || status !== 'connected') return
    try {
      const nextDeafened = !deafened
      if (nextDeafened) {
        microphoneWasEnabledRef.current = microphoneEnabled
        await room.localParticipant.setMicrophoneEnabled(false)
        setMicrophoneEnabled(false)
        setDeafened(true)
        deafenedRef.current = true
        applyOutputVolume(outputVolume, true)
        await room.localParticipant.setAttributes({ apx_deafened: 'true' })
      } else {
        setDeafened(false)
        deafenedRef.current = false
        applyOutputVolume(outputVolume, false)
        await room.localParticipant.setAttributes({ apx_deafened: 'false' })
        if (microphoneWasEnabledRef.current) {
          await room.localParticipant.setMicrophoneEnabled(true)
          setMicrophoneEnabled(true)
        }
      }
      updateMemberStates(room)
      animateControl('deafen')
      if (voiceSoundEnabledRef.current) playVoiceDeafenSound(nextDeafened)
      setError(null)
    } catch {
      setError('The voice state could not be changed. Please try again.')
    }
  }

  async function selectDevice(kind: 'audioinput' | 'audiooutput', deviceId: string) {
    const room = roomRef.current
    if (!room || !deviceId) return
    try {
      await room.switchActiveDevice(kind, deviceId)
      if (kind === 'audioinput') setInputDeviceId(deviceId)
      else setOutputDeviceId(deviceId)
      setError(null)
    } catch {
      setError(`The ${kind === 'audioinput' ? 'microphone' : 'speaker'} could not be changed.`)
    }
  }

  function changeInputVolume(value: number) {
    setInputVolume(value)
    if (gainNodeRef.current) gainNodeRef.current.gain.value = value / 100
    const room = roomRef.current
    if (room) void setMicrophoneGain(room, value).catch(() => setError('Microphone input level could not be changed.'))
  }

  function changeOutputVolume(value: number) {
    setOutputVolume(value)
    outputVolumeRef.current = value
    applyOutputVolume(value)
  }

  const joinedVoiceCount = Object.values(voiceMemberStates).filter((member) => member.inVoice).length
  joinedCountRef.current = joinedVoiceCount

  useEffect(() => {
    if (soloWarningTimerRef.current !== null) window.clearTimeout(soloWarningTimerRef.current)
    if (soloEndTimerRef.current !== null) window.clearTimeout(soloEndTimerRef.current)
    soloWarningTimerRef.current = null
    soloEndTimerRef.current = null

    if (status !== 'connected' || joinedVoiceCount !== 1) {
      setSoloWarning(false)
      return
    }

    setSoloWarning(false)
    soloWarningTimerRef.current = window.setTimeout(() => {
      if (joinedCountRef.current !== 1) return
      setSoloWarning(true)
      soloEndTimerRef.current = window.setTimeout(() => {
        const room = roomRef.current
        if (!room || joinedCountRef.current !== 1 || room.remoteParticipants.size > 0) return
        setError('Voice ended because nobody else joined.')
        void leaveVoice()
      }, 2 * 60 * 1000)
    }, 5 * 60 * 1000)

    return () => {
      if (soloWarningTimerRef.current !== null) window.clearTimeout(soloWarningTimerRef.current)
      if (soloEndTimerRef.current !== null) window.clearTimeout(soloEndTimerRef.current)
      soloWarningTimerRef.current = null
      soloEndTimerRef.current = null
    }
  }, [joinedVoiceCount, status])

  return (
    <section aria-label="Voice call controls" className="shrink-0 border-t border-line bg-card/90 p-3">
      {status === 'connected' ? <>
        {soloWarning ? <p role="status" className="mt-2 rounded-md border border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-2 text-[10px] leading-4 text-amber-100">You’re the only person in this call. Voice will end in 2 minutes if no one else joins.</p> : null}
        <div className="mt-2 flex items-center gap-1.5 border-t border-line/70 pt-2">
          <span className={`mr-auto rounded-full ${speakingIds.includes(currentUser.id) ? 'apx-voice-speaking' : ''}`} title={speakingIds.includes(currentUser.id) ? 'You are speaking' : 'Your profile picture'}><Avatar initials={getInitials(currentUser.display_name)} avatarUrl={currentUser.avatar_url} size="sm" /></span>
          <button type="button" disabled={leaveInProgressRef.current} aria-label={microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'} title={microphoneEnabled ? 'Mute' : 'Unmute'} onClick={() => void toggleMicrophone()} className={`apx-voice-control ${!microphoneEnabled ? 'apx-voice-control--active' : ''} ${controlAnimation === 'mute' ? 'apx-voice-control--mute-animate' : ''} ${focusRing}`}>
            {microphoneEnabled ? <Mic size={15} /> : <MicOff size={15} />}
          </button>
          <button type="button" disabled={leaveInProgressRef.current} aria-label={deafened ? 'Undeafen' : 'Deafen'} title={deafened ? 'Undeafen' : 'Deafen'} onClick={() => void toggleDeafen()} className={`apx-voice-control ${deafened ? 'apx-voice-control--deafened' : ''} ${controlAnimation === 'deafen' ? 'apx-voice-control--deafen-animate' : ''} ${focusRing}`}>
            <VoiceDeafenIcon deafened={deafened} />
          </button>
          <button type="button" disabled={leaveInProgressRef.current} aria-label="Voice settings" title="Voice settings" onClick={() => setSettingsOpen(true)} className={`apx-voice-control ${focusRing}`}><Settings2 size={15} /></button>
          <button type="button" disabled={leaveInProgressRef.current} aria-label="Leave voice" title="Leave voice" onClick={() => void leaveVoice()} className={`apx-voice-control apx-voice-control--leave ${controlAnimation === 'leave' ? 'apx-voice-control--leave-animate' : ''} ${focusRing}`}><PhoneOff size={15} /></button>
        </div>
        <p className="mt-1 text-[9px] text-muted">{deafened ? 'Deafened · audio and microphone off' : microphoneEnabled ? 'Connected · microphone on' : 'Connected · microphone muted'}</p>
      </> : <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-muted">Voice call</span>
        <button type="button" disabled={status === 'connecting'} onClick={() => void joinVoice()} className={`${primaryButton} h-8 px-2.5 text-[10px] disabled:opacity-50`}>
          {status === 'connecting' ? <LoaderCircle size={13} className="animate-spin" /> : <Phone size={13} />}
          {status === 'connecting' ? 'Connecting' : 'Join voice'}
        </button>
      </div>}
      {error ? <p role="alert" className="mt-2 rounded-md border border-rose-400/20 bg-rose-400/[0.06] p-2 text-[10px] leading-4 text-rose-200">{error}</p> : null}
      <div ref={audioContainer} className="sr-only" aria-hidden="true" />

      {settingsOpen ? <div className="fixed inset-0 z-[90] grid place-items-center bg-black/65 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="voice-settings-title" className="apx-modal-enter w-full max-w-md rounded-xl border border-line bg-card shadow-2xl">
          <header className="flex items-center justify-between border-b border-line px-4 py-3"><div><h2 id="voice-settings-title" className="text-sm font-semibold text-ink">Voice settings</h2><p className="mt-0.5 text-[10px] text-muted">Choose your call devices and levels.</p></div><button type="button" aria-label="Close voice settings" onClick={() => setSettingsOpen(false)} className={`rounded-md p-1.5 text-muted hover:bg-white/5 hover:text-ink ${focusRing}`}><X size={14} /></button></header>
          <div className="space-y-4 p-4">
            <label className="block space-y-1.5 text-[10px] text-muted">Microphone input
              <select value={inputDeviceId} onChange={(event) => void selectDevice('audioinput', event.target.value)} className="w-full rounded-md border border-line bg-background px-2.5 py-2 text-xs text-ink outline-none focus:border-accent">
                <option value="default">System default</option>
                {devices.filter((device) => device.kind === 'audioinput').map((device, index) => <option key={device.deviceId || index} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
                {!devices.some((device) => device.kind === 'audioinput') ? <option value="">System default</option> : null}
              </select>
            </label>
            <label className="block space-y-1.5 text-[10px] text-muted">Speaker output
              <select value={outputDeviceId} onChange={(event) => void selectDevice('audiooutput', event.target.value)} disabled={!('setSinkId' in HTMLMediaElement.prototype)} className="w-full rounded-md border border-line bg-background px-2.5 py-2 text-xs text-ink outline-none focus:border-accent disabled:opacity-55">
                <option value="default">System default</option>
                {devices.filter((device) => device.kind === 'audiooutput').map((device, index) => <option key={device.deviceId || index} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>)}
                {!devices.some((device) => device.kind === 'audiooutput') ? <option value="">System default</option> : null}
              </select>
              {!('setSinkId' in HTMLMediaElement.prototype) ? <span className="block text-[9px]">This browser uses its system default speaker.</span> : null}
            </label>
            <label className="block space-y-1.5 text-[10px] text-muted">Microphone input level <span className="float-right tabular-nums text-ink">{inputVolume}%</span>
              <input className="block w-full accent-accent" type="range" min="0" max="200" step="1" value={inputVolume} onChange={(event) => changeInputVolume(Number(event.target.value))} />
            </label>
            <label className="block space-y-1.5 text-[10px] text-muted">Speaker output level <span className="float-right tabular-nums text-ink">{outputVolume}%</span>
              <input className="block w-full accent-accent" type="range" min="0" max="100" step="1" value={outputVolume} onChange={(event) => changeOutputVolume(Number(event.target.value))} />
            </label>
            <p className="text-[9px] leading-4 text-muted">Levels apply to this call on this device. Device names come from your browser’s audio permissions.</p>
          </div>
        </section>
      </div> : null}
    </section>
  )
}
