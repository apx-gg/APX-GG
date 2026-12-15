import type { RemoteTrackPublication, RemoteVideoTrack } from 'livekit-client'

export type ScreenShareQualityId = 'data-saver' | 'standard' | 'high' | 'gaming'
export type ScreenShareStatus = 'idle' | 'selecting_source' | 'requesting_permission' | 'starting' | 'sharing' | 'reconnecting' | 'stopping' | 'unavailable'

export type ScreenShareQualityPreset = {
  id: ScreenShareQualityId
  label: string
  target: string
  width: number
  height: number
  frameRate: number
  maxBitrate: number
}

export const SCREEN_SHARE_QUALITY_PRESETS: ScreenShareQualityPreset[] = [
  { id: 'data-saver', label: 'Data saver', target: '480p · 15 fps target', width: 854, height: 480, frameRate: 15, maxBitrate: 1_200_000 },
  { id: 'standard', label: 'Standard', target: '720p · 30 fps target', width: 1280, height: 720, frameRate: 30, maxBitrate: 3_500_000 },
  { id: 'high', label: 'High', target: '1080p · 30 fps target', width: 1920, height: 1080, frameRate: 30, maxBitrate: 6_000_000 },
  { id: 'gaming', label: 'Gaming', target: '1080p · 60 fps target', width: 1920, height: 1080, frameRate: 60, maxBitrate: 8_000_000 },
]

export type ScreenCaptureSource = {
  id: string
  kind: 'application' | 'display'
  title: string
  thumbnailDataUrl: string
  appIconDataUrl?: string
  resolution?: string
}

export type ScreenSourcePickerRequest = {
  requestId: string
  purpose: 'studio' | 'studio-layer' | 'share'
  systemAudioAvailable: boolean
  sources: ScreenCaptureSource[]
}

export type RemoteScreenShare = {
  participantId: string
  trackSid: string
  publication: RemoteTrackPublication
  track?: RemoteVideoTrack
}
