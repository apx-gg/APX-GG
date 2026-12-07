import type { APXGameEvent } from './gameEvents.ts'

export type EditorAssetKind = 'video' | 'audio' | 'image'
export type EditorAssetSource = 'studio-recording' | 'imported-file' | 'local-file'
export type EditorMedia = Blob | string
export type EditorTrackKind = 'video' | 'clip-audio' | 'music' | 'text'
export type EditorAspectRatio = '16:9' | '9:16' | '1:1' | 'custom'
export type EditorFadeCurve = 'linear' | 'fast' | 'slow' | 'smooth'
export type EditorFade = { durationSeconds: number; curve: EditorFadeCurve }
export type EditorFadeEdge = 'fadeIn' | 'fadeOut'
export type StudioAudioStream = { index: number; codec: string; label: string; channels: number | null }

export type EditorAsset = {
  id: string
  source: EditorAssetSource
  offlineLocalMedia?: { id: string; mimeType: string }
  recordingId: string | null
  name: string
  kind: EditorAssetKind
  mimeType: string
  sizeBytes: number
  durationSeconds: number | null
  width: number | null
  height: number | null
  hasAudio?: boolean
  modifiedAt: string
  highlights: number[]
  unavailableHighlights?: number[]
  highlightEdits?: Record<string, { name?: string; before?: number; after?: number }>
  eventMarkers?: APXGameEvent[]
}

export type EditorTextStyle = {
  text: string
  fontFamily: string
  fontSize: number
  color: string
  align: 'left' | 'center' | 'right'
  x: number
  y: number
  opacity: number
}

export type EditorClip = {
  id: string
  audioDetached?: boolean
  linkId?: string
  assetId: string | null
  kind: EditorAssetKind | 'text'
  positionSeconds: number
  sourceStartSeconds: number
  sourceEndSeconds: number | null
  volume: number
  muted: boolean
  fadeIn?: EditorFade
  fadeOut?: EditorFade
  audioFadeInSeconds?: number
  audioFadeOutSeconds?: number
  textFadeInSeconds?: number
  textFadeOutSeconds?: number
  fitMode?: 'contain' | 'cover'
  scalePercent?: number
  offsetXPercent?: number
  offsetYPercent?: number
  rotationDegrees?: number
  opacityPercent?: number
  transitionOut?: { type: 'crossfade' | 'fade-to-black' | 'fade-from-black' | 'dissolve'; durationSeconds: number }
  textStyle?: EditorTextStyle
}

export type EditorTrack = {
  id: string
  kind: EditorTrackKind
  name: string
  visible: boolean
  muted: boolean
  locked: boolean
  clips: EditorClip[]
}

export type EditorProject = {
  schemaVersion: 1
  id: string
  name: string
  createdAt: string
  modifiedAt: string
  assets: EditorAsset[]
  thumbnail?: string
  sequenceMarkers?: { id: string; time: number; name: string; color: string }[]
  tracks: EditorTrack[]
  output: {
    aspectRatio: EditorAspectRatio
    width: number
    height: number
    frameRate: 30 | 60
    quality?: 'compact' | 'balanced' | 'high'
    format?: 'webm' | 'mp4'
    codec?: 'auto' | 'vp9' | 'vp8'
  }
}

export type EditorProjectSummary = Pick<EditorProject, 'id' | 'name' | 'createdAt' | 'modifiedAt' | 'output' | 'thumbnail'> & {
  clipCount: number
  durationSeconds: number
}
