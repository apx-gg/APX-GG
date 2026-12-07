export type OverlayCategory = 'speaker' | 'message' | 'friend' | 'community' | 'team' | 'call' |
  'recording' | 'highlight' | 'replay' | 'export' | 'sync' | 'performance' | 'safety'
export type OverlaySeverity = 'info' | 'important' | 'critical'
export type OverlayDelivery = 'overlay' | 'desktop' | 'history'
export const overlayCategories: OverlayCategory[] = [
  'speaker', 'message', 'friend', 'community', 'team', 'call', 'recording', 'highlight',
  'replay', 'export', 'sync', 'performance', 'safety',
]

export type OverlayPolicy = {
  dnd: 'off' | 'on' | 'gaming'
  until: number | null
  whileRecording: boolean
  delivery: Partial<Record<OverlayCategory, OverlayDelivery>>
  gamingExceptions?: string[]
}

export const recognizedGames: Record<string, string> = {
  'cs2.exe': 'Counter-Strike 2', 'valorant-win64-shipping.exe': 'VALORANT', 'rainbowsix.exe': 'Rainbow Six Siege',
  'rainbowsix_dx11.exe': 'Rainbow Six Siege', 'r5apex.exe': 'Apex Legends', 'cod.exe': 'Call of Duty',
  'fortniteclient-win64-shipping.exe': 'Fortnite', 'overwatch.exe': 'Overwatch 2', 'rocketleague.exe': 'Rocket League',
}

export function socialOverlayCategory(kind: string): OverlayCategory | undefined {
  if (kind === 'message') return 'message'
  if (kind.startsWith('friend_')) return 'friend'
  if (kind.startsWith('community')) return 'community'
  if (kind.startsWith('team_')) return 'team'
}

export const defaultOverlayPolicy: OverlayPolicy = { dnd: 'off', until: null, whileRecording: false, delivery: {} }

export function interruptionSuppressed(policy: OverlayPolicy, category: OverlayCategory, options: {
  now: number; recording?: boolean; gaming?: boolean; severity?: OverlaySeverity
}) {
  if (options.severity === 'critical') return false
  if (policy.delivery[category] === 'history') return true
  if (category === 'speaker') return false
  const social = ['message', 'friend', 'community', 'team', 'call'].includes(category)
  const manual = policy.dnd === 'on' && (policy.until === null || options.now < policy.until)
  return Boolean(manual || (social && (policy.whileRecording && options.recording || policy.dnd === 'gaming' && options.gaming)))
}

export type OverlayEvent = {
  key: string
  category: Exclude<OverlayCategory, 'speaker'>
  severity: OverlaySeverity
  title: string
  detail?: string
  duration?: number
}
export type QueuedOverlayEvent = OverlayEvent & { at: number; expires: number }
const priority: Record<OverlaySeverity, number> = { critical: 2, important: 1, info: 0 }
export const highlightConfirmationKey = 'studio-highlight'

export class OverlayEventQueue {
  private events: QueuedOverlayEvent[] = []
  private entries: QueuedOverlayEvent[] = []

  add(event: OverlayEvent, now: number, duration: number, eligible: boolean) {
    const previous = this.entries.find((entry) => entry.key === event.key)
    const confirmedHighlight = event.key === highlightConfirmationKey
    if (!confirmedHighlight && previous && now - previous.at < (event.severity === 'info' ? 750 : 15_000)) return false
    const entry = { ...event, at: now, expires: now + (event.duration ?? duration) }
    this.entries = [entry, ...this.entries].slice(0, 100)
    if (eligible) {
      const active = this.active(now, false)
      this.events = [...(confirmedHighlight ? active.filter(({ key }) => key !== event.key) : active), entry]
        .sort((a, b) => priority[b.severity] - priority[a.severity] ||
          Number(b.key === highlightConfirmationKey) - Number(a.key === highlightConfirmationKey) || a.at - b.at).slice(0, 8)
    }
    return true
  }

  active(now: number, limited = true) {
    this.events = this.events.filter((entry) => entry.expires > now)
    if (!limited) return [...this.events]
    const visible = this.events[0]?.severity === 'critical' ? this.events.filter((entry) => entry.severity === 'critical') : this.events
    return visible.slice(0, 2)
  }

  nextExpiry(now: number) {
    return Math.min(...this.active(now, false).map((entry) => entry.expires))
  }

  history() { return [...this.entries] }

  retainVisible(shouldShow: (event: QueuedOverlayEvent) => boolean) {
    this.events = this.events.filter(shouldShow)
  }

  restore(history: QueuedOverlayEvent[]) {
    this.entries = [...this.entries, ...history.slice(0, 100)].slice(0, 100)
  }
}

export function shortcutKey(accelerator: string, mac: boolean) {
  return accelerator.toLowerCase().split('+').map((part) => {
    const key = part.trim()
    if (key === 'commandorcontrol' || key === 'cmdorctrl') return mac ? 'command' : 'control'
    if (key === 'ctrl') return 'control'
    if (key === 'cmd') return 'command'
    if (key === 'option') return 'alt'
    return key
  }).sort().join('+')
}

export type OverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export const overlayCorners: OverlayCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

export function overlayPlacement(area: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number }, positionX: number, positionY: number) {
  const width = Math.min(area.width, size.width)
  const height = Math.min(area.height, size.height)
  return { x: area.x + Math.round((area.width - width) * positionX),
    y: area.y + Math.round((area.height - height) * positionY), width, height }
}

export function mediaTimestamp(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')
}

export class OverlaySpeakers {
  private speakers = new Map<string, { active: boolean; visible: boolean; at: number }>()

  update(present: readonly string[], speaking: readonly string[], now: number) {
    const members = new Set(present)
    const active = new Set(speaking)
    for (const id of this.speakers.keys()) if (!members.has(id)) this.speakers.delete(id)
    for (const id of present) {
      const previous = this.speakers.get(id)
      const isActive = active.has(id)
      if (previous?.active === isActive || !previous && !isActive) continue
      this.speakers.set(id, { active: isActive, visible: previous?.visible ?? false, at: now + (isActive ? 100 : 500) })
    }
    this.visible(now)
  }

  visible(now: number) {
    for (const [id, entry] of this.speakers) {
      if (entry.at > now) continue
      if (entry.active) entry.visible = true
      else this.speakers.delete(id)
    }
    return [...this.speakers].filter(([, entry]) => entry.visible).map(([id]) => id)
  }

  nextChange(now: number) {
    return Math.min(...[...this.speakers.values()].filter((entry) => entry.at > now && entry.active !== entry.visible).map((entry) => entry.at))
  }
}
