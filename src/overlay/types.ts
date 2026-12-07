import { defaultOverlayPolicy, overlayCategories, overlayCorners, recognizedGames, type OverlayCorner, type OverlayPolicy, type QueuedOverlayEvent } from './events.ts'

export type OverlayVoiceHudMode = 'compact' | 'standard' | 'minimal' | 'hidden'

export type OverlayShortcutId =
  | 'toggleInteractive'
  | 'toggleHud'
  | 'muteMicrophone'
  | 'toggleDeafen'
  | 'emergencyClose'
  | 'markHighlight'
  | 'toggleRecording'
  | 'saveReplay'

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
  notificationCorner: OverlayCorner | null
  warningCorner: OverlayCorner | null
  maxSpeakers: number
  avatars: boolean
  usernames: boolean
  durationMs: number
  highlightSound: boolean
  includeVoiceInRecordings: boolean
  policy: OverlayPolicy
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
  sourceId?: string
  status: 'idle' | 'connecting' | 'connected'
  channelName: string
  currentUserId: string
  participants: OverlayVoiceParticipant[]
}

export type OverlayRuntimeSnapshot = {
  settings: OverlaySettings
  voice: OverlayVoiceSnapshot
  interactive: boolean
  canMarkHighlight: boolean
  layoutPreview: OverlayPreviewSample | null
  visible: boolean
  events: QueuedOverlayEvent[]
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

export type OverlayAction = 'toggle-microphone' | 'toggle-deafen' | 'leave-voice' | 'mark-highlight' | 'save-replay'

export type OverlayRendererBridge = {
  getSnapshot: () => Promise<OverlayRuntimeSnapshot>
  subscribe: (callback: (snapshot: OverlayRuntimeSnapshot) => void) => () => void
  requestAction: (action: OverlayAction) => void
  hide: () => void
  exitInteractive: () => void
}

export type OverlayLayoutDraft = Pick<OverlaySettings, 'opacity' | 'scale' | 'positionX' | 'positionY'>
export const overlayPreviewSamples = ['speaker', 'speakers', 'replay', 'highlight', 'storage', 'failure', 'dnd'] as const
export type OverlayPreviewSample = typeof overlayPreviewSamples[number]

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  enabled: false,
  interactiveEnabled: true,
  voiceHudEnabled: true,
  voiceHudMode: 'compact',
  reducedMotion: false,
  streamerMode: false,
  competitiveIntegrityMode: true,
  opacity: 0.9,
  scale: 1,
  positionX: 1,
  positionY: 0,
  monitorId: 'primary',
  notificationCorner: null,
  warningCorner: null,
  maxSpeakers: 4,
  avatars: true,
  usernames: true,
  durationMs: 3000,
  highlightSound: false,
  includeVoiceInRecordings: false,
  policy: defaultOverlayPolicy,
  shortcuts: {
    toggleInteractive: { enabled: true, accelerator: 'Shift+F1' },
    toggleHud: { enabled: true, accelerator: 'Shift+F2' },
    muteMicrophone: { enabled: true, accelerator: 'Shift+F5' },
    toggleDeafen: { enabled: true, accelerator: 'Shift+F6' },
    emergencyClose: { enabled: true, accelerator: 'Shift+Escape' },
    markHighlight: { enabled: true, accelerator: 'CommandOrControl+Shift+F9' },
    toggleRecording: { enabled: false, accelerator: 'CommandOrControl+Shift+F8' },
    saveReplay: { enabled: true, accelerator: 'CommandOrControl+Shift+F10' },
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
  const shortcutIds = Object.keys(DEFAULT_OVERLAY_SETTINGS.shortcuts) as OverlayShortcutId[]
  const shortcuts = Object.fromEntries(shortcutIds.map((id) => {
    const item = storedShortcuts[id]
    const fallback = DEFAULT_OVERLAY_SETTINGS.shortcuts[id]
    return [id, {
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : fallback.enabled,
      accelerator: typeof item?.accelerator === 'string' ? item.accelerator.slice(0, 40) : fallback.accelerator,
    }]
  })) as OverlaySettings['shortcuts']

  const voiceHudMode = stored.voiceHudMode
  const policy = stored.policy
  return {
    enabled: stored.enabled === true,
    interactiveEnabled: stored.interactiveEnabled !== false,
    voiceHudEnabled: stored.voiceHudEnabled !== false,
    voiceHudMode: voiceHudMode === undefined || voiceHudMode === 'compact' ? 'compact'
      : voiceHudMode === 'minimal' || voiceHudMode === 'hidden' ? voiceHudMode : 'standard',
    reducedMotion: stored.reducedMotion === true,
    streamerMode: stored.streamerMode === true,
    competitiveIntegrityMode: stored.competitiveIntegrityMode !== false,
    opacity: clampNumber(stored.opacity, 0.45, 1, DEFAULT_OVERLAY_SETTINGS.opacity),
    scale: clampNumber(stored.scale, 0.75, 1.35, DEFAULT_OVERLAY_SETTINGS.scale),
    positionX: clampNumber(stored.positionX, 0, 1, DEFAULT_OVERLAY_SETTINGS.positionX),
    positionY: clampNumber(stored.positionY, 0, 1, DEFAULT_OVERLAY_SETTINGS.positionY),
    monitorId: typeof stored.monitorId === 'string' && stored.monitorId.length <= 32 ? stored.monitorId : 'primary',
    notificationCorner: stored.notificationCorner && overlayCorners.includes(stored.notificationCorner) ? stored.notificationCorner : null,
    warningCorner: stored.warningCorner && overlayCorners.includes(stored.warningCorner) ? stored.warningCorner : null,
    maxSpeakers: Math.round(clampNumber(stored.maxSpeakers, 1, 6, 4)),
    avatars: stored.avatars !== false,
    usernames: stored.usernames !== false,
    durationMs: clampNumber(stored.durationMs, 2000, 4000, 3000),
    highlightSound: stored.highlightSound === true,
    includeVoiceInRecordings: stored.includeVoiceInRecordings === true,
    policy: {
      dnd: policy?.dnd === 'on' || policy?.dnd === 'gaming' ? policy.dnd : 'off',
      until: typeof policy?.until === 'number' && Number.isFinite(policy.until) ? policy.until : null,
      whileRecording: policy?.whileRecording === true,
      ...(Array.isArray(policy?.gamingExceptions) ? { gamingExceptions: [...new Set(policy.gamingExceptions.filter((game) => Object.values(recognizedGames).includes(game)))] } : {}),
      delivery: Object.fromEntries(overlayCategories.flatMap((category) => {
        const delivery = policy?.delivery?.[category]
        return delivery === 'desktop' || delivery === 'history' || delivery === 'overlay' ? [[category, delivery]] : []
      })),
    },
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
