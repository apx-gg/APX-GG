import type { GameId } from '../types/index.ts'

export const GAMEPLAY_EVENT_TYPES = [
  'kill', 'assist', 'death', 'double_kill', 'triple_kill', 'quad_kill', 'ace',
  'opening_kill', 'opening_death', 'clutch', 'objective_capture', 'defuser_plant',
  'defuser_disable', 'round_start', 'round_end', 'round_victory', 'match_start',
  'match_end', 'match_victory', 'achievement',
] as const

export type GameplayEventType = typeof GAMEPLAY_EVENT_TYPES[number]
export type APXGameEventType = GameplayEventType | 'manual_highlight'
export type GameEventSource = 'manual' | 'game-adapter' | 'test'
export type GameEventVerification = 'user-marked' | 'provider-verified' | 'provider-unverified' | 'simulated'

/** Local-first, normalized event record. It never implies that video exists. */
export type APXGameEvent = {
  id: string
  gameId: GameId
  playerId: string
  matchId: string | null
  recordingSessionId: string | null
  teamSessionId: string | null
  eventType: APXGameEventType
  monotonicTimestampMs: number
  recordingTimestampSeconds: number
  eventSource: GameEventSource
  sourceAdapterId: string | null
  verification: GameEventVerification
  roundNumber: number | null
  mapName: string | null
  metadata: Record<string, string | number | boolean | null>
}

export type GameEventAvailability = 'available' | 'candidate' | 'not-integrated' | 'unavailable'

export type GameEventAdapterDescriptor = {
  id: string
  name: string
  gameIds: GameId[]
  supportedEvents: GameplayEventType[]
  detectionMethod: string
  compatibilityRequirements: string[]
  availability: GameEventAvailability
  availabilityDetails: string
}

export type GameEventAdapter = {
  descriptor: GameEventAdapterDescriptor
  connect: (onEvent: (event: unknown) => void, signal: AbortSignal) => Promise<void>
}

export class GameEventAdapterRegistry {
  private readonly adapters = new Map<string, GameEventAdapter>()

  register(adapter: GameEventAdapter): void {
    const descriptor = adapter?.descriptor
    if (!descriptor || !boundedString(descriptor.id, 128) || this.adapters.has(descriptor.id)) throw new TypeError('Invalid or duplicate game event adapter.')
    this.adapters.set(descriptor.id, adapter)
  }

  getForGame(gameId: GameId): GameEventAdapter[] {
    return [...this.adapters.values()].filter((adapter) => adapter.descriptor.gameIds.includes(gameId))
  }

  async connect(adapterId: string, onEvent: (event: unknown) => void, signal: AbortSignal): Promise<void> {
    const adapter = this.adapters.get(adapterId)
    if (!adapter) throw new Error('This game event adapter is not installed.')
    if (adapter.descriptor.availability !== 'available') throw new Error(adapter.descriptor.availabilityDetails)
    await adapter.connect(onEvent, signal)
  }
}

export type GameEventCaptureMode = 'marker' | 'replay' | 'both'
export type GameEventGamePreferences = {
  enabled: boolean
  eventTypes: GameplayEventType[]
  beforeSeconds: number
  afterSeconds: number
  captureMode: GameEventCaptureMode
  visualNotifications: boolean
  soundNotifications: boolean
  mergeOverlapping: boolean
  maxGeneratedClips: number
  maxGeneratedStorageBytes: number
}
export type GameEventPreferences = Partial<Record<GameId, GameEventGamePreferences>>

export const DEFAULT_GAME_EVENT_PREFERENCES: GameEventGamePreferences = {
  enabled: false,
  eventTypes: [],
  beforeSeconds: 30,
  afterSeconds: 15,
  captureMode: 'marker',
  visualNotifications: true,
  soundNotifications: false,
  mergeOverlapping: true,
  maxGeneratedClips: 40,
  maxGeneratedStorageBytes: 2 * 1024 * 1024 * 1024,
}

const knownGames = new Set<GameId>([
  'siege', 'valorant', 'cs2', 'apex', 'call_of_duty', 'fortnite', 'roblox', 'overwatch2',
  'rocket_league', 'pubg', 'the_finals', 'fragpunk', 'league_of_legends', 'dota2',
])
const eventTypeSet = new Set<string>(GAMEPLAY_EVENT_TYPES)
const captureModes = new Set<GameEventCaptureMode>(['marker', 'replay', 'both'])
const sources = new Set<GameEventSource>(['manual', 'game-adapter', 'test'])
const verifications = new Set<GameEventVerification>(['user-marked', 'provider-verified', 'provider-unverified', 'simulated'])
const preferenceKeys = new Set([
  'enabled', 'eventTypes', 'beforeSeconds', 'afterSeconds', 'captureMode', 'visualNotifications',
  'soundNotifications', 'mergeOverlapping', 'maxGeneratedClips', 'maxGeneratedStorageBytes',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function boundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function normalizeMetadata(value: unknown) {
  if (!isRecord(value) || Object.keys(value).length > 24) throw new TypeError('Invalid game event metadata.')
  const result: APXGameEvent['metadata'] = {}
  for (const [key, item] of Object.entries(value)) {
    if (!boundedString(key, 64) || !(item === null || typeof item === 'string' && item.length <= 256 || typeof item === 'number' && Number.isFinite(item) || typeof item === 'boolean')) {
      throw new TypeError('Invalid game event metadata.')
    }
    result[key] = item as string | number | boolean | null
  }
  return result
}

/** Validate and copy untrusted adapter data before it can enter the local event pipeline. */
export function normalizeGameEvent(input: unknown): APXGameEvent {
  if (!isRecord(input)) throw new TypeError('Invalid game event.')
  const eventType = input.eventType
  const knownEvent = eventType === 'manual_highlight' || typeof eventType === 'string' && eventTypeSet.has(eventType)
  if (!knownEvent
    || !boundedString(input.id, 128)
    || typeof input.gameId !== 'string' || !knownGames.has(input.gameId as GameId)
    || !boundedString(input.playerId, 128)
    || !(input.matchId === null || boundedString(input.matchId, 128))
    || !(input.recordingSessionId === null || boundedString(input.recordingSessionId, 128))
    || !(input.teamSessionId === null || boundedString(input.teamSessionId, 128))
    || typeof input.monotonicTimestampMs !== 'number' || !Number.isFinite(input.monotonicTimestampMs) || input.monotonicTimestampMs < 0
    || typeof input.recordingTimestampSeconds !== 'number' || !Number.isFinite(input.recordingTimestampSeconds) || input.recordingTimestampSeconds < 0
    || typeof input.eventSource !== 'string' || !sources.has(input.eventSource as GameEventSource)
    || !(input.sourceAdapterId === null || boundedString(input.sourceAdapterId, 128))
    || typeof input.verification !== 'string' || !verifications.has(input.verification as GameEventVerification)
    || !(input.roundNumber === null || typeof input.roundNumber === 'number' && Number.isInteger(input.roundNumber) && input.roundNumber > 0)
    || !(input.mapName === null || boundedString(input.mapName, 128))) {
    throw new TypeError('Invalid game event.')
  }

  return {
    id: input.id,
    gameId: input.gameId as GameId,
    playerId: input.playerId,
    matchId: input.matchId as string | null,
    recordingSessionId: input.recordingSessionId as string | null,
    teamSessionId: input.teamSessionId as string | null,
    eventType: eventType as APXGameEventType,
    monotonicTimestampMs: input.monotonicTimestampMs,
    recordingTimestampSeconds: input.recordingTimestampSeconds,
    eventSource: input.eventSource as GameEventSource,
    sourceAdapterId: input.sourceAdapterId as string | null,
    verification: input.verification as GameEventVerification,
    roundNumber: input.roundNumber as number | null,
    mapName: input.mapName as string | null,
    metadata: normalizeMetadata(input.metadata),
  }
}

export function normalizeGameEventPreferences(input: unknown): GameEventPreferences {
  if (!isRecord(input)) return {}
  const result: GameEventPreferences = {}
  for (const [gameKey, raw] of Object.entries(input)) {
    if (!knownGames.has(gameKey as GameId) || !isRecord(raw) || Object.keys(raw).some((key) => !preferenceKeys.has(key))) continue
    const supportedTypes = new Set(GAME_EVENT_ADAPTERS
      .filter((adapter) => adapter.availability === 'available' && adapter.gameIds.includes(gameKey as GameId))
      .flatMap((adapter) => adapter.supportedEvents))
    const eventTypes = Array.isArray(raw.eventTypes)
      ? [...new Set(raw.eventTypes.filter((value): value is GameplayEventType => typeof value === 'string' && eventTypeSet.has(value) && supportedTypes.has(value as GameplayEventType)))].slice(0, GAMEPLAY_EVENT_TYPES.length)
      : []
    const integer = (value: unknown, fallback: number, min: number, max: number) => Number.isInteger(value) ? Math.max(min, Math.min(max, Number(value))) : fallback
    result[gameKey as GameId] = {
      enabled: raw.enabled === true && eventTypes.length > 0,
      eventTypes,
      beforeSeconds: integer(raw.beforeSeconds, DEFAULT_GAME_EVENT_PREFERENCES.beforeSeconds, 0, 180),
      afterSeconds: integer(raw.afterSeconds, DEFAULT_GAME_EVENT_PREFERENCES.afterSeconds, 0, 180),
      captureMode: typeof raw.captureMode === 'string' && captureModes.has(raw.captureMode as GameEventCaptureMode) ? raw.captureMode as GameEventCaptureMode : 'marker',
      visualNotifications: raw.visualNotifications !== false,
      soundNotifications: raw.soundNotifications === true,
      mergeOverlapping: raw.mergeOverlapping !== false,
      maxGeneratedClips: integer(raw.maxGeneratedClips, 40, 0, 500),
      maxGeneratedStorageBytes: integer(raw.maxGeneratedStorageBytes, 2 * 1024 * 1024 * 1024, 0, 50 * 1024 * 1024 * 1024),
    }
  }
  return result
}

export const GAME_EVENT_ADAPTERS: GameEventAdapterDescriptor[] = [
  {
    id: 'apx-manual', name: 'APX manual markers', gameIds: [...knownGames], supportedEvents: [],
    detectionMethod: 'Player action inside APX Studio', compatibilityRequirements: ['An active APX Studio recording for timestamp markers'],
    availability: 'available', availabilityDetails: 'Manual markers work for any game. No gameplay data is read.',
  },
  {
    id: 'ubisoft-r6', name: 'Rainbow Six Siege', gameIds: ['siege'], supportedEvents: [],
    detectionMethod: 'No verified public real-time player event feed found in the reviewed Ubisoft material', compatibilityRequirements: ['An authorized, documented real-time game event interface'],
    availability: 'unavailable', availabilityDetails: 'Ubisoft material reviewed describes retrospective match statistics, not a public live event stream for player captures.',
  },
  {
    id: 'valve-cs2-gsi', name: 'Counter-Strike 2 Game State Integration', gameIds: ['cs2'], supportedEvents: [],
    detectionMethod: 'Candidate: local Game State Integration; APX does not yet receive or validate its payloads', compatibilityRequirements: ['Opt-in local GSI configuration', 'Validate event fields against current CS2 payloads and competitive rules'],
    availability: 'candidate', availabilityDetails: 'A possible local integration candidate; event types and match coverage are not verified by APX yet.',
  },
  {
    id: 'ea-apex-liveapi', name: 'Apex Legends LiveAPI', gameIds: ['apex'], supportedEvents: [],
    detectionMethod: 'Candidate: official LiveAPI WebSocket/protobuf interface; APX adapter is not implemented', compatibilityRequirements: ['Apex PC LiveAPI documentation and event schema from the installed game', 'User-controlled local WebSocket configuration'],
    availability: 'candidate', availabilityDetails: 'EA documents real-time LiveAPI and event messages; APX has not implemented or validated a feed connection.',
  },
  {
    id: 'riot-valorant', name: 'VALORANT', gameIds: ['valorant'], supportedEvents: [],
    detectionMethod: 'Official APIs reviewed provide match-history/results endpoints, not a live in-match event stream', compatibilityRequirements: ['Riot product registration and player opt-in are required for applicable player data'],
    availability: 'unavailable', availabilityDetails: 'No live player event provider is integrated. Match-history endpoints are not real-time capture triggers.',
  },
  ...(['call_of_duty', 'fortnite', 'overwatch2', 'roblox', 'rocket_league', 'pubg', 'the_finals', 'fragpunk', 'league_of_legends', 'dota2'] as GameId[]).map((gameId) => ({
    id: `unverified-${gameId}`, name: gameId, gameIds: [gameId], supportedEvents: [] as GameplayEventType[],
    detectionMethod: 'No APX-verified documented real-time player event provider', compatibilityRequirements: ['A legitimate documented event interface'],
    availability: 'unavailable' as const, availabilityDetails: 'Automatic events are unavailable for this game in this build.',
  })),
]

export type GameEventIngestResult =
  | { accepted: true; event: APXGameEvent }
  | { accepted: false; reason: 'invalid' | 'duplicate' | 'cooldown' | 'queue-full' }

/** Bounded, deduplicating event queue shared by adapters and local marker integration. */
export class GameEventEngine {
  private queue: APXGameEvent[] = []
  private seen = new Map<string, number>()
  private cooldowns = new Map<string, number>()
  private listeners = new Set<(event: APXGameEvent) => void>()
  private readonly maxQueueSize: number
  private readonly maxRememberedIds: number

  constructor(maxQueueSize = 256, maxRememberedIds = 1024) {
    this.maxQueueSize = maxQueueSize
    this.maxRememberedIds = maxRememberedIds
  }

  ingest(input: unknown, cooldown?: { key: string; durationMs: number }): GameEventIngestResult {
    let event: APXGameEvent
    try { event = normalizeGameEvent(input) } catch { return { accepted: false, reason: 'invalid' } }
    if (this.seen.has(event.id)) return { accepted: false, reason: 'duplicate' }
    if (this.queue.length >= Math.max(1, this.maxQueueSize)) return { accepted: false, reason: 'queue-full' }
    if (cooldown && !this.setCooldown(cooldown.key, event.monotonicTimestampMs, cooldown.durationMs)) return { accepted: false, reason: 'cooldown' }
    this.seen.set(event.id, event.monotonicTimestampMs)
    while (this.seen.size > Math.max(1, this.maxRememberedIds)) this.seen.delete(this.seen.keys().next().value!)
    this.queue.push(event)
    this.queue.sort((left, right) => left.monotonicTimestampMs - right.monotonicTimestampMs || left.id.localeCompare(right.id))
    return { accepted: true, event }
  }

  setCooldown(key: string, timestampMs: number, durationMs: number): boolean {
    if (!boundedString(key, 256) || !Number.isFinite(timestampMs) || !Number.isFinite(durationMs) || timestampMs < 0 || durationMs < 0) return false
    const previous = this.cooldowns.get(key)
    if (previous !== undefined && timestampMs - previous < durationMs) return false
    this.cooldowns.set(key, timestampMs)
    while (this.cooldowns.size > Math.max(1, this.maxRememberedIds)) this.cooldowns.delete(this.cooldowns.keys().next().value!)
    return true
  }

  subscribe(listener: (event: APXGameEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  drain(): APXGameEvent[] {
    const drained = this.queue
    this.queue = []
    for (const event of drained) for (const listener of this.listeners) {
      try { listener(event) } catch { /* One event consumer must not block the others. */ }
    }
    return drained
  }
}

export const gameEventEngine = new GameEventEngine()
export const gameEventAdapterRegistry = new GameEventAdapterRegistry()

export function createManualHighlightEvent(input: {
  gameId: GameId
  playerId: string
  recordingSessionId: string
  recordingTimestampSeconds: number
  monotonicTimestampMs: number
}): APXGameEvent {
  return normalizeGameEvent({
    id: crypto.randomUUID(),
    gameId: input.gameId,
    playerId: input.playerId,
    matchId: null,
    recordingSessionId: input.recordingSessionId,
    teamSessionId: null,
    eventType: 'manual_highlight',
    monotonicTimestampMs: input.monotonicTimestampMs,
    recordingTimestampSeconds: input.recordingTimestampSeconds,
    eventSource: 'manual',
    sourceAdapterId: 'apx-manual',
    verification: 'user-marked',
    roundNumber: null,
    mapName: null,
    metadata: {},
  })
}
