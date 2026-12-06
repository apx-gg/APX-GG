import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_GAME_EVENT_PREFERENCES,
  GAME_EVENT_ADAPTERS,
  GameEventEngine,
  normalizeGameEvent,
  normalizeGameEventPreferences,
} from '../src/studio/gameEvents.ts'

function event(id: string, time: number) {
  return {
    id,
    gameId: 'siege',
    playerId: 'local-player',
    matchId: null,
    recordingSessionId: 'recording-1',
    teamSessionId: null,
    eventType: 'manual_highlight',
    monotonicTimestampMs: time,
    recordingTimestampSeconds: time / 1000,
    eventSource: 'manual',
    sourceAdapterId: 'apx-manual',
    verification: 'user-marked',
    roundNumber: null,
    mapName: null,
    metadata: {},
  }
}

test('normalizes local manual marker fields without inferring a match or team', () => {
  const value = normalizeGameEvent(event('marker-1', 2000))
  assert.equal(value.eventType, 'manual_highlight')
  assert.equal(value.matchId, null)
  assert.equal(value.teamSessionId, null)
  assert.equal(value.recordingTimestampSeconds, 2)
  assert.equal(value.verification, 'user-marked')
})

test('rejects unknown, malformed, and non-finite event data', () => {
  assert.throws(() => normalizeGameEvent({ ...event('bad', 0), eventType: 'ace-we-guess' }))
  assert.throws(() => normalizeGameEvent({ ...event('bad', 0), monotonicTimestampMs: Number.NaN }))
  assert.throws(() => normalizeGameEvent({ ...event('bad', 0), metadata: { payload: 'x'.repeat(300) } }))
})

test('deduplicates events and drains them in monotonic timestamp order', () => {
  const engine = new GameEventEngine()
  assert.equal(engine.ingest(event('later', 4000)).accepted, true)
  assert.equal(engine.ingest(event('earlier', 2000)).accepted, true)
  assert.deepEqual(engine.drain().map((value) => value.id), ['earlier', 'later'])
  assert.deepEqual(engine.ingest(event('later', 4000)), { accepted: false, reason: 'duplicate' })
})

test('bounds the event queue and applies configured cooldowns', () => {
  const engine = new GameEventEngine(1, 2)
  assert.equal(engine.ingest(event('first', 1000), { key: 'siege:kill', durationMs: 500 }).accepted, true)
  assert.deepEqual(engine.ingest(event('second', 1200)), { accepted: false, reason: 'queue-full' })
  engine.drain()
  assert.deepEqual(engine.ingest(event('third', 1300), { key: 'siege:kill', durationMs: 500 }), { accepted: false, reason: 'cooldown' })
  assert.equal(engine.ingest(event('fourth', 1600), { key: 'siege:kill', durationMs: 500 }).accepted, true)
})

test('automatic event preferences default off and reject unsupported event names', () => {
  assert.equal(DEFAULT_GAME_EVENT_PREFERENCES.enabled, false)
  const [siege] = GAME_EVENT_ADAPTERS.filter((adapter) => adapter.gameIds.includes('siege') && adapter.id !== 'apx-manual')
  assert.equal(siege?.availability, 'unavailable')
  assert.deepEqual(siege?.supportedEvents, [])
  const normalized = normalizeGameEventPreferences({ siege: { enabled: true, eventTypes: ['kill', 'not-a-real-event'], beforeSeconds: 999 } })
  assert.equal(normalized.siege?.enabled, false)
  assert.deepEqual(normalized.siege?.eventTypes, [])
  assert.equal(normalized.siege?.beforeSeconds, 180)
  assert.equal(normalizeGameEventPreferences({ siege: { enabled: true, eventTypes: [] } }).siege?.enabled, false)
})
