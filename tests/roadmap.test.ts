import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateRoadmapProgress,
  resolveRoadmapSupportMessage,
  ROADMAP_STATUS,
  ROADMAP_SUPPORT_MESSAGES,
  slugifyRoadmapTitle,
} from '../src/lib/roadmap.ts'

test('development statuses keep their semantic APX colors and readable labels', () => {
  assert.equal(ROADMAP_STATUS.not_started.color, '#EF4444')
  assert.equal(ROADMAP_STATUS.in_progress.color, '#EAB308')
  assert.equal(ROADMAP_STATUS.testing.color, '#3B82F6')
  assert.equal(ROADMAP_STATUS.community_beta.color, '#A855F7')
  assert.equal(ROADMAP_STATUS.released.color, '#22C55E')
  assert.equal(ROADMAP_STATUS.on_hold.color, '#71717A')
  assert.ok(Object.values(ROADMAP_STATUS).every(({ label }) => label.length > 0))
})

test('checklist progress is derived only from released tasks', () => {
  assert.deepEqual(calculateRoadmapProgress([]), { total: 0, completed: 0, percentage: null })
  assert.deepEqual(calculateRoadmapProgress([
    { status: 'released' }, { status: 'testing' }, { status: 'in_progress' },
  ]), { total: 3, completed: 1, percentage: 33 })
  assert.deepEqual(calculateRoadmapProgress([
    { status: 'released' }, { status: 'released' },
  ]), { total: 2, completed: 2, percentage: 100 })
})

test('roadmap slugs normalize accents and punctuation into safe paths', () => {
  assert.equal(slugifyRoadmapTitle('  APX Communities: Find Your People!  '), 'apx-communities-find-your-people')
  assert.equal(slugifyRoadmapTitle('Café & Co-op'), 'cafe-co-op')
  assert.equal(slugifyRoadmapTitle('...'), '')
  assert.ok(slugifyRoadmapTitle('a'.repeat(160)).length <= 120)
})

test('supporting copy is selected once and existing session copy is preserved', () => {
  assert.equal(resolveRoadmapSupportMessage(null, 2), ROADMAP_SUPPORT_MESSAGES[2])
  assert.equal(resolveRoadmapSupportMessage(ROADMAP_SUPPORT_MESSAGES[4]!, 2), ROADMAP_SUPPORT_MESSAGES[4])
  assert.equal(resolveRoadmapSupportMessage('not a roadmap message', 4), ROADMAP_SUPPORT_MESSAGES[4])
})
