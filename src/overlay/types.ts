export type OverlayVoiceHudMode = 'compact' | 'standard' | 'minimal' | 'hidden'

export type OverlayShortcutId =
  | 'toggleInteractive'
  | 'toggleHud'
  | 'muteMicrophone'
  | 'toggleDeafen'
  | 'emergencyClose'

export type OverlayShortcutSetting = {
  enabled: boolean
  accelerator: string
}

export type OverlaySettings = {
  enabled: boolean
  interactiveEnabled: boolean
  voiceHudEnabled: boolean
  voiceHudMode: OverlayVoiceHudMode
  reducedMotion: boolean
  streamerMode: boolean
  competitiveIntegrityMode: boolean
  opacity: number
  scale: number
  positionX: number
  positionY: number
  monitorId: string
  shortcuts: Record<OverlayShortcutId, OverlayShortcutSetting>
}

export type OverlaySettingsPatch = Partial<Omit<OverlaySettings, 'shortcuts'>> & {
  shortcuts?: Partial<Record<OverlayShortcutId, Partial<OverlayShortcutSetting>>>
}

export type OverlayVoiceParticipant = {
  id: string
  displayName: string
  avatarUrl?: string
  speaking: boolean
  muted: boolean
  deafened: boolean
}

export type OverlayVoiceSnapshot = {
  status: 'idle' | 'connecting' | 'connected'
  channelName: string
  currentUserId: string
  participants: OverlayVoiceParticipant[]
}

export type OverlayRuntimeSnapshot = {
  settings: OverlaySettings
  voice: OverlayVoiceSnapshot
  interactive: boolean
  visible: boolean
}

export type OverlayShortcutStatus = Record<OverlayShortcutId, {
  enabled: boolean
  accelerator: string
  registered: boolean
}>

export type OverlayDisplay = {
  id: string
  label: string
  primary: boolean
  scaleFactor: number
  width: number
  height: number
}

export type OverlayAction = 'toggle-microphone' | 'toggle-deafen' | 'leave-voice'

export type OverlayRendererBridge = {
  getSnapshot: () => Promise<OverlayRuntimeSnapshot>
  subscribe: (callback: (snapshot: OverlayRuntimeSnapshot) => void) => () => void
  requestAction: (action: OverlayAction) => void
  hide: () => void
  exitInteractive: () => void
}

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  enabled: false,
  interactiveEnabled: true,
  voiceHudEnabled: true,
  voiceHudMode: 'standard',
  reducedMotion: false,
  streamerMode: false,
  competitiveIntegrityMode: true,
  opacity: 0.9,
  scale: 1,
  positionX: 1,
  positionY: 0,
  monitorId: 'primary',
  shortcuts: {
    toggleInteractive: { enabled: true, accelerator: 'Shift+F1' },
    toggleHud: { enabled: true, accelerator: 'Shift+F2' },
    muteMicrophone: { enabled: true, accelerator: 'Shift+F5' },
    toggleDeafen: { enabled: true, accelerator: 'Shift+F6' },
    emergencyClose: { enabled: true, accelerator: 'Shift+Escape' },
  },
}

export const EMPTY_OVERLAY_VOICE_SNAPSHOT: OverlayVoiceSnapshot = {
  status: 'idle',
  channelName: '',
  currentUserId: '',
  participants: [],
}

export function normalizeOverlaySettings(value: unknown): OverlaySettings {
  const stored = value && typeof value === 'object' ? value as Partial<OverlaySettings> : {}
  const storedShortcuts = (stored.shortcuts && typeof stored.shortcuts === 'object' ? stored.shortcuts : {}) as Partial<Record<OverlayShortcutId, Partial<OverlayShortcutSetting>>>
  const shortcutIds: OverlayShortcutId[] = ['toggleInteractive', 'toggleHud', 'muteMicrophone', 'toggleDeafen', 'emergencyClose']
  const shortcuts = Object.fromEntries(shortcutIds.map((id) => {
    const item = storedShortcuts[id]
    const fallback = DEFAULT_OVERLAY_SETTINGS.shortcuts[id]
    return [id, {
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : fallback.enabled,
      accelerator: typeof item?.accelerator === 'string' ? item.accelerator.slice(0, 40) : fallback.accelerator,
    }]
  })) as OverlaySettings['shortcuts']

  const voiceHudMode = stored.voiceHudMode
  return {
    enabled: stored.enabled === true,
    interactiveEnabled: stored.interactiveEnabled !== false,
    voiceHudEnabled: stored.voiceHudEnabled !== false,
    voiceHudMode: voiceHudMode === 'compact' || voiceHudMode === 'minimal' || voiceHudMode === 'hidden' ? voiceHudMode : 'standard',
    reducedMotion: stored.reducedMotion === true,
    streamerMode: stored.streamerMode === true,
    competitiveIntegrityMode: stored.competitiveIntegrityMode !== false,
    opacity: clampNumber(stored.opacity, 0.45, 1, DEFAULT_OVERLAY_SETTINGS.opacity),
    scale: clampNumber(stored.scale, 0.75, 1.35, DEFAULT_OVERLAY_SETTINGS.scale),
    positionX: clampNumber(stored.positionX, 0, 1, DEFAULT_OVERLAY_SETTINGS.positionX),
    positionY: clampNumber(stored.positionY, 0, 1, DEFAULT_OVERLAY_SETTINGS.positionY),
    monitorId: typeof stored.monitorId === 'string' && stored.monitorId.length <= 32 ? stored.monitorId : 'primary',
    shortcuts,
  }
}

declare global {
  interface Window {
    apxOverlay?: OverlayRendererBridge
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
