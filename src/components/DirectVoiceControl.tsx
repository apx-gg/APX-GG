import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, Mic, MicOff, Monitor, MonitorOff, Phone, PhoneOff, Settings2, X } from 'lucide-react'
import type { Room, RemoteTrackPublication, RemoteVideoTrack, Track as TrackType } from 'livekit-client'
let Track:typeof import('livekit-client').Track
import { supabase } from '../lib/supabase.ts'
import { getInitials } from '../lib/username.ts'
import { useAppState } from '../context/AppState.tsx'
import { playVoiceCallLeaveSound, playVoiceDeafenSound, playVoiceJoinPing, playVoiceLeavePing, playVoiceMuteSound, primeNotificationSound } from '../lib/notificationSound.ts'
import { Avatar } from './Avatar.tsx'
import { VoiceDeafenIcon } from './VoiceDeafenIcon.tsx'
import { focusRing, primaryButton } from '../styles/ui.ts'
import { desktopBridge } from '../platform/desktop.ts'
import { ScreenShareDialog } from '../live/components/ScreenShareDialog.tsx'
import { StreamViewer } from '../live/components/StreamViewer.tsx'
import { SCREEN_SHARE_QUALITY_PRESETS, type RemoteScreenShare, type ScreenShareQualityId, type ScreenShareStatus, type ScreenSourcePickerRequest } from '../live/types/screenShare.ts'

type VoiceAccess = { token: string; url: string }
import { publishWorkspaceActivity } from '../layout/workspaceActivity.ts'

type VoiceStatus = 'idle' | 'connecting' | 'connected'
export type VoiceMember = { id: string; username: string; display_name: string; avatar_url?: string | null }
export type VoiceRosterMember = VoiceMember & { speaking: boolean; microphoneEnabled: boolean; deafened: boolean }
type AudioProcessorSetup = { kind: TrackType.Kind.Audio; track: MediaStreamTrack; audioContext: AudioContext; element?: HTMLMediaElement; localTrack?: unknown }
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
type DirectVoiceControlCommonProps = {
  currentUser: VoiceMember
  members: VoiceMember[]
  channelName?: string
  onConnectedChange?: (connected: boolean) => void
  onRosterChange?: (members: VoiceRosterMember[]) => void
}
type DirectVoiceControlProps = DirectVoiceControlCommonProps & (
  | { conversationId: string; communityChannelId?: never }
  | { conversationId?: never; communityChannelId: string }
)

export function DirectVoiceControl({ conversationId, communityChannelId, currentUser, members, channelName, onConnectedChange, onRosterChange, screenShareAllowed = true }: DirectVoiceControlProps & { screenShareAllowed?: boolean }) {
  const { notificationSoundEnabled } = useAppState()
  const joinVersion=useRef(0)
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
  const sourcePickerRef = useRef<ScreenSourcePickerRequest | null>(null)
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
  const [screenShareStatus, setScreenShareStatus] = useState<ScreenShareStatus>('idle')
  const [screenShareDialogOpen, setScreenShareDialogOpen] = useState(false)
  const [screenShareQuality, setScreenShareQuality] = useState<ScreenShareQualityId>('standard')
  const [screenShareLabel, setScreenShareLabel] = useState('your screen')
  const activityActions = useRef({ leaveVoice, stopScreenShare })
  useEffect(() => { activityActions.current = { leaveVoice, stopScreenShare } })
  const activityKey = communityChannelId ? `community:${communityChannelId}` : `conversation:${conversationId}`
  useEffect(() => {
    if (status !== 'connected') return
    publishWorkspaceActivity(activityKey, { label: 'Voice connected', stop: () => void activityActions.current.leaveVoice() })
    return () => publishWorkspaceActivity(activityKey, null)
  }, [activityKey, status])
  useEffect(() => {
    if (screenShareStatus !== 'sharing' && screenShareStatus !== 'reconnecting') return
    const shareKey = `${activityKey}:share`
    publishWorkspaceActivity(shareKey, { label: 'Sharing screen', stop: () => void activityActions.current.stopScreenShare() })
    return () => publishWorkspaceActivity(shareKey, null)
  }, [activityKey, screenShareStatus])
  const [sourcePickerRequest, setSourcePickerRequest] = useState<ScreenSourcePickerRequest | null>(null)
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null)
  const [remoteScreenShares, setRemoteScreenShares] = useState<RemoteScreenShare[]>([])
  const [watchingScreenShareSid, setWatchingScreenShareSid] = useState<string | null>(null)
  const watchingScreenShareSidRef = useRef<string | null>(null)
  const remoteScreenSharesRef = useRef(remoteScreenShares)

  useEffect(() => {
    remoteScreenSharesRef.current = remoteScreenShares
    watchingScreenShareSidRef.current = watchingScreenShareSid
  }, [remoteScreenShares, watchingScreenShareSid])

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

  useEffect(() => desktopBridge.capture.onSourcePickerRequest((request) => {
    if (request.purpose !== 'share') return
    sourcePickerRef.current = request
    setSourcePickerRequest(request)
    setSelectedSourceId(null)
    setScreenShareStatus('selecting_source')
  }), [])

  useEffect(() => () => {
    joinVersion.current++
    const room = roomRef.current
    roomRef.current = null
    gainNodeRef.current?.disconnect()
    gainNodeRef.current = null
    const pendingSourcePicker = sourcePickerRef.current
    sourcePickerRef.current = null
    if (pendingSourcePicker) void desktopBridge.capture.resolveSourcePicker(pendingSourcePicker.requestId, null).catch(() => undefined)
    if (room) void room.disconnect()
  }, [communityChannelId, conversationId])

  async function leaveVoice() {
    if (leaveInProgressRef.current) return
    const room = roomRef.current
    if (!room) return
    leaveInProgressRef.current = true
    animateControl('leave')
    if (voiceSoundEnabledRef.current) playVoiceCallLeaveSound()
    await new Promise((resolve) => window.setTimeout(resolve, 160))
    const pendingSourcePicker = sourcePickerRef.current
    if (pendingSourcePicker) {
      sourcePickerRef.current = null
      setSourcePickerRequest(null)
      await desktopBridge.capture.resolveSourcePicker(pendingSourcePicker.requestId, null).catch(() => undefined)
    }
    if (room.localParticipant.isScreenShareEnabled) {
      setScreenShareStatus('stopping')
      await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined)
    }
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
    setRemoteScreenShares([])
    setWatchingScreenShareSid(null)
    setScreenShareStatus('idle')
    setScreenShareDialogOpen(false)
    onRosterChangeRef.current?.([])
    leaveInProgressRef.current = false
  }

  function openScreenShareDialog() {
    if (!screenShareAllowed) return
    if (status !== 'connected' || leaveInProgressRef.current) return
    if (roomRef.current?.localParticipant.isScreenShareEnabled) {
      setScreenShareStatus('sharing')
      return
    }
    if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
      setScreenShareStatus('unavailable')
      setError('Screen sharing is not supported in this browser. Try APX Desktop or a current desktop browser.')
      return
    }
    setSettingsOpen(false)
    setError(null)
    setScreenShareStatus('idle')
    setScreenShareDialogOpen(true)
  }

  function startScreenShare() {
    const room = roomRef.current
    if (!room || status !== 'connected' || screenShareStatus === 'starting' || screenShareStatus === 'requesting_permission' || screenShareStatus === 'selecting_source') return
    if (room.localParticipant.isScreenShareEnabled) {
      setScreenShareStatus('sharing')
      setScreenShareDialogOpen(false)
      return
    }
    const preset = SCREEN_SHARE_QUALITY_PRESETS.find((item) => item.id === screenShareQuality) ?? SCREEN_SHARE_QUALITY_PRESETS[1]
    setScreenShareStatus('requesting_permission')
    setError(null)

    // Call the SDK immediately from this click so browser user activation is
    // still present when getDisplayMedia opens its own permission picker.
    void room.localParticipant.setScreenShareEnabled(true, {
      audio: false,
      video: true,
      resolution: { width: preset.width, height: preset.height, frameRate: preset.frameRate },
      systemAudio: 'exclude',
      selfBrowserSurface: 'exclude',
      contentHint: screenShareQuality === 'gaming' ? 'motion' : 'detail',
    }, {
      source: Track.Source.ScreenShare,
      screenShareEncoding: { maxBitrate: preset.maxBitrate, maxFramerate: preset.frameRate },
      simulcast: false,
      degradationPreference: screenShareQuality === 'gaming' ? 'maintain-framerate' : 'maintain-resolution',
    }).then((publication) => {
      if (roomRef.current !== room) {
        if (room.localParticipant.isScreenShareEnabled) void room.localParticipant.setScreenShareEnabled(false).catch(() => undefined)
        return
      }
      if (!publication || publication.source !== Track.Source.ScreenShare || !room.localParticipant.isScreenShareEnabled) {
        throw new Error('APX did not confirm a published screen track. The voice call remains active.')
      }
      setScreenShareStatus('sharing')
      setScreenShareDialogOpen(false)
      setSourcePickerRequest(null)
      sourcePickerRef.current = null
    }).catch((cause: unknown) => {
      if (roomRef.current !== room) return
      const name = cause && typeof cause === 'object' && 'name' in cause ? String(cause.name) : ''
      const cancelled = name === 'NotAllowedError' || name === 'AbortError'
      setScreenShareStatus('idle')
      setScreenShareDialogOpen(false)
      const request = sourcePickerRef.current
      sourcePickerRef.current = null
      setSourcePickerRequest(null)
      if (request) void desktopBridge.capture.resolveSourcePicker(request.requestId, null).catch(() => undefined)
      setError(cancelled
        ? 'Screen sharing was cancelled or permission was denied. Choose a source and allow screen capture to try again.'
        : 'APX could not publish the screen. Your voice call is still connected; try again or choose a lower quality target.')
    })
  }

  async function confirmDesktopSource() {
    const request = sourcePickerRef.current
    if (!request || !selectedSourceId) return
    const selected = request.sources.find((source) => source.id === selectedSourceId)
    if (!selected) return
    setScreenShareLabel(selected.title)
    setScreenShareStatus('starting')
    setSelectedSourceId(null)
    try {
      await desktopBridge.capture.resolveSourcePicker(request.requestId, selected.id)
      sourcePickerRef.current = null
      setSourcePickerRequest(null)
    } catch {
      await desktopBridge.capture.resolveSourcePicker(request.requestId, null).catch(() => undefined)
      sourcePickerRef.current = null
      setSourcePickerRequest(null)
      setScreenShareStatus('idle')
      setScreenShareDialogOpen(false)
      setError('APX could not authorize the selected screen source. Your voice call is still connected.')
    }
  }

  async function cancelScreenShareDialog() {
    const request = sourcePickerRef.current
    if (request) {
      sourcePickerRef.current = null
      setSourcePickerRequest(null)
      setSelectedSourceId(null)
      setScreenShareStatus('requesting_permission')
      await desktopBridge.capture.resolveSourcePicker(request.requestId, null).catch(() => undefined)
    }
    // Browser/OS pickers cannot be cancelled from page script; their own Cancel
    // action rejects getDisplayMedia and the failure handler closes this dialog.
    if (screenShareStatus === 'requesting_permission' || screenShareStatus === 'starting') return
    setScreenShareDialogOpen(false)
  }

  async function stopScreenShare() {
    const room = roomRef.current
    if (!room || !room.localParticipant.isScreenShareEnabled) return
    setScreenShareStatus('stopping')
    try {
      await room.localParticipant.setScreenShareEnabled(false)
      setScreenShareStatus('idle')
      setScreenShareLabel('your screen')
      setError(null)
    } catch {
      setScreenShareStatus(room.localParticipant.isScreenShareEnabled ? 'sharing' : 'idle')
      setError('Screen sharing could not be stopped. Leave the voice call to end its media tracks safely.')
    }
  }

  function toggleWatchingStream(share: RemoteScreenShare) {
    if (watchingScreenShareSidRef.current === share.trackSid) {
      share.publication.setSubscribed(false)
      setWatchingScreenShareSid(null)
      return
    }
    const previous = remoteScreenSharesRef.current.find((item) => item.trackSid === watchingScreenShareSidRef.current)
    previous?.publication.setSubscribed(false)
    setWatchingScreenShareSid(share.trackSid)
    share.publication.setSubscribed(true)
  }

  async function joinVoice() {
    if (!supabase) {
      setError('APX is not connected to Supabase. Check the app configuration.')
      return
    }

    setError(null)
    primeNotificationSound()
    setStatus('connecting')
    const version=++joinVersion.current
    const sdk=await import('livekit-client').catch(()=>null)
    if(version!==joinVersion.current||roomRef.current)return
    if(!sdk){setError('Voice library unavailable. Please retry.');setStatus('idle');return}
    Track=sdk.Track
    const {RoomEvent}=sdk
    const room = new sdk.Room({ adaptiveStream: true, dynacast: true })
    roomRef.current = room

    const addRemotePublication = (publication: RemoteTrackPublication, participantId: string) => {
      if (publication.source === Track.Source.Microphone) {
        publication.setSubscribed(true)
      } else if (publication.source === Track.Source.ScreenShare) {
        setRemoteScreenShares((current) => current.some((share) => share.trackSid === publication.trackSid)
          ? current
          : [...current, { participantId, trackSid: publication.trackSid, publication }])
      }
    }

    room.on(RoomEvent.TrackPublished, (publication, participant) => addRemotePublication(publication, participant.identity))
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (track.kind === Track.Kind.Audio && audioContainer.current) {
        const audio = track.attach()
        audio.autoplay = true
        audio.volume = deafenedRef.current ? 0 : outputVolumeRef.current / 100
        audioContainer.current.appendChild(audio)
      }
      if (publication.source === Track.Source.ScreenShare && track.kind === Track.Kind.Video) {
        setRemoteScreenShares((current) => current.map((share) => share.trackSid === publication.trackSid
          ? { ...share, participantId: participant.identity, track: track as RemoteVideoTrack }
          : share))
      }
    })
    room.on(RoomEvent.TrackUnsubscribed, (track, publication) => {
      if (track.kind === Track.Kind.Audio) track.detach().forEach((element) => element.remove())
      else track.detach()
      if (publication.source === Track.Source.ScreenShare) {
        setRemoteScreenShares((current) => current.map((share) => share.trackSid === publication.trackSid ? { ...share, track: undefined } : share))
      }
    })
    room.on(RoomEvent.TrackUnpublished, (publication) => {
      if (publication.source !== Track.Source.ScreenShare) return
      setRemoteScreenShares((current) => current.filter((share) => share.trackSid !== publication.trackSid))
      setWatchingScreenShareSid((current) => current === publication.trackSid ? null : current)
    })
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      if (publication.source === Track.Source.ScreenShare && roomRef.current === room) {
        setScreenShareStatus('sharing')
        setScreenShareDialogOpen(false)
      }
    })
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === Track.Source.ScreenShare && roomRef.current === room) {
        setScreenShareStatus('idle')
        setScreenShareLabel('your screen')
      }
    })
    room.on(RoomEvent.Reconnecting, () => {
      if (roomRef.current === room && room.localParticipant.isScreenShareEnabled) setScreenShareStatus('reconnecting')
    })
    room.on(RoomEvent.Reconnected, () => {
      if (roomRef.current !== room) return
      const publication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)
      if (publication?.track && room.localParticipant.isScreenShareEnabled) setScreenShareStatus('sharing')
      else setScreenShareStatus('idle')
    })
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      for (const publication of participant.trackPublications.values()) addRemotePublication(publication, participant.identity)
      updateMemberStates(room)
      if (voiceSoundEnabledRef.current) playVoiceJoinPing()
    })
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      const watchedSids = new Set(remoteScreenSharesRef.current.filter((share) => share.participantId === participant.identity).map((share) => share.trackSid))
      if (watchingScreenShareSidRef.current && watchedSids.has(watchingScreenShareSidRef.current)) setWatchingScreenShareSid(null)
      setRemoteScreenShares((current) => current.filter((share) => share.participantId !== participant.identity))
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
        setRemoteScreenShares([])
        setWatchingScreenShareSid(null)
        setScreenShareStatus('idle')
        setScreenShareDialogOpen(false)
        onRosterChangeRef.current?.([])
        inputProcessorRef.current = null
      }
    })

    try {
      const accessTarget = communityChannelId ? { communityChannelId } : { conversationId }
      const { data, error: invokeError } = await supabase.functions.invoke<VoiceAccess>('livekit-token', { body: accessTarget })
      if (roomRef.current !== room) return
      if (invokeError || !data?.token || !data.url) throw new Error('Voice access could not be verified. Confirm the APX voice function is deployed and try again.')

      await room.connect(data.url, data.token, { autoSubscribe: false })
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) addRemotePublication(publication, participant.identity)
      }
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
  const watchedScreenShare = remoteScreenShares.find((share) => share.trackSid === watchingScreenShareSid)
  joinedCountRef.current = joinedVoiceCount

  useEffect(() => desktopBridge.overlay.onAction((action) => {
    if (status !== 'connected') return
    if (action === 'toggle-microphone') void toggleMicrophone()
    else if (action === 'toggle-deafen') void toggleDeafen()
    else if (action === 'leave-voice') void leaveVoice()
  }), [status, microphoneEnabled, deafened])

  useEffect(() => {
    desktopBridge.overlay.publishVoiceSnapshot({
      sourceId: conversationId ?? communityChannelId,
      status,
      channelName: channelName ?? '',
      currentUserId: currentUser.id,
      participants: members.flatMap((member) => {
        const state = voiceMemberStates[member.id]
        if (!state?.inVoice) return []
        return [{
          id: member.id,
          displayName: member.display_name,
          avatarUrl: member.avatar_url ?? undefined,
          speaking: state.speaking,
          muted: !state.microphoneEnabled,
          deafened: state.deafened,
        }]
      }),
    })
  }, [channelName, communityChannelId, conversationId, currentUser.id, members, status, voiceMemberStates])
  useEffect(() => () => {
    desktopBridge.overlay.publishVoiceSnapshot({ sourceId: conversationId ?? communityChannelId, status: 'idle', channelName: '',
      currentUserId: '', participants: [] })
  }, [communityChannelId, conversationId])

  useEffect(() => {
    if (soloWarningTimerRef.current !== null) window.clearTimeout(soloWarningTimerRef.current)
    if (soloEndTimerRef.current !== null) window.clearTimeout(soloEndTimerRef.current)
    soloWarningTimerRef.current = null
    soloEndTimerRef.current = null

    if (communityChannelId || status !== 'connected' || joinedVoiceCount !== 1) {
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
  }, [communityChannelId, joinedVoiceCount, status])

  return (
    <section aria-label="Voice call controls" className="shrink-0 border-t border-line bg-card/90 p-3">
      {status === 'connected' ? <>
        {soloWarning ? <p role="status" className="mt-2 rounded-md border border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-2 text-[10px] leading-4 text-amber-100">You’re the only person in this call. Voice will end in 2 minutes if no one else joins.</p> : null}
        {screenShareStatus === 'sharing' ? <p role="status" className="mt-2 flex items-center gap-1.5 rounded-md border border-accent/25 bg-accent/[0.06] px-2.5 py-2 text-[10px] leading-4 text-ink"><span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent"/>Sharing {screenShareLabel} with this call · video only</p> : null}
        {screenShareStatus === 'reconnecting' ? <p role="status" className="mt-2 flex items-center gap-1.5 rounded-md border border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-2 text-[10px] leading-4 text-amber-100"><span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-300"/>Screen sharing is reconnecting. Voice remains in the same call.</p> : null}
        {remoteScreenShares.length ? <div className="mt-2 space-y-2 border-t border-line/70 pt-2">
          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-muted">Live screens · {remoteScreenShares.length}</p>
          {watchedScreenShare?.track ? <StreamViewer track={watchedScreenShare.track} label={members.find((member) => member.id === watchedScreenShare.participantId)?.display_name ?? 'APX player'} onStopWatching={() => toggleWatchingStream(watchedScreenShare)} /> : null}
          {watchedScreenShare && !watchedScreenShare.track ? <p role="status" className="rounded-md border border-line bg-background px-2.5 py-2 text-[10px] text-muted">Connecting to the selected screen…</p> : null}
          <div className="space-y-1">{remoteScreenShares.map((share) => {
            const displayName = members.find((member) => member.id === share.participantId)?.display_name ?? 'APX player'
            const isWatching = watchingScreenShareSid === share.trackSid
            return <div key={share.trackSid} className="flex items-center gap-2 rounded-md border border-line bg-background px-2 py-1.5">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"/><span className="min-w-0 flex-1 truncate text-[10px] text-ink">{displayName} is sharing</span>
              <button type="button" onClick={() => toggleWatchingStream(share)} className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[9px] ${isWatching ? 'text-accent-soft' : 'text-muted hover:text-ink'} ${focusRing}`}><Eye size={11}/>{isWatching ? 'Watching' : 'Watch'}</button>
            </div>
          })}</div>
        </div> : null}
        <div className="mt-2 flex items-center gap-1.5 border-t border-line/70 pt-2">
          <span className={`mr-auto rounded-full ${speakingIds.includes(currentUser.id) ? 'apx-voice-speaking' : ''}`} title={speakingIds.includes(currentUser.id) ? 'You are speaking' : 'Your profile picture'}><Avatar initials={getInitials(currentUser.display_name)} avatarUrl={currentUser.avatar_url} size="sm" /></span>
          {screenShareAllowed ? <button type="button" disabled={leaveInProgressRef.current || ['requesting_permission', 'selecting_source', 'starting', 'stopping'].includes(screenShareStatus)} aria-label={screenShareStatus === 'sharing' || screenShareStatus === 'reconnecting' ? 'Stop screen sharing' : 'Share screen'} title={screenShareStatus === 'sharing' || screenShareStatus === 'reconnecting' ? 'Stop sharing screen' : 'Share screen'} onClick={() => screenShareStatus === 'sharing' || screenShareStatus === 'reconnecting' ? void stopScreenShare() : openScreenShareDialog()} className={`apx-voice-control ${screenShareStatus === 'sharing' || screenShareStatus === 'reconnecting' ? 'apx-voice-control--active' : ''} ${focusRing}`}>
            {screenShareStatus === 'sharing' || screenShareStatus === 'reconnecting' || screenShareStatus === 'stopping' ? <MonitorOff size={15}/> : <Monitor size={15}/>}
          </button> : null}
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
      </> : <div className="flex items-center justify-end gap-2">
        <button type="button" disabled={status === 'connecting'} onClick={() => void joinVoice()} className={`${primaryButton} h-8 px-2.5 text-[10px] disabled:opacity-50`}>
          {status === 'connecting' ? <X size={13} aria-hidden="true" className="apx-voice-connecting-x" /> : <Phone size={13} />}
          {status === 'connecting' ? 'Connecting' : 'Join voice'}
        </button>
      </div>}
      {error ? <p role="alert" className="mt-2 rounded-md border border-rose-400/20 bg-rose-400/[0.06] p-2 text-[10px] leading-4 text-rose-200">{error}</p> : null}
      <div ref={audioContainer} className="sr-only" aria-hidden="true" />

      {screenShareDialogOpen ? <ScreenShareDialog
        open
        desktop={desktopBridge.isAvailable}
        status={screenShareStatus}
        quality={screenShareQuality}
        audienceName={channelName?.trim() || 'this voice call'}
        audienceCount={(roomRef.current?.remoteParticipants.size ?? 0) + 1}
        sourceRequest={sourcePickerRequest}
        selectedSourceId={selectedSourceId}
        onQualityChange={setScreenShareQuality}
        onSelectSource={setSelectedSourceId}
        onConfirmSource={() => void confirmDesktopSource()}
        onStart={startScreenShare}
        onCancel={() => void cancelScreenShareDialog()}
      /> : null}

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
