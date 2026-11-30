import type { ReleaseNotes } from '../data/whatsNew.ts'
import type { DeveloperRelease } from '../services/developer.ts'

export function toReleaseNotes(release: DeveloperRelease): ReleaseNotes {
  const orderedItems = [...release.items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  return {
    id: release.id,
    version: release.version,
    releasedAt: release.released_at ?? release.published_at,
    published: release.status === 'published',
    highlights: orderedItems.filter((item) => item.item_type === 'feature').map((item) => ({
      title: item.title,
      summary: item.summary,
      howToUse: item.how_to_use ?? [],
      details: item.details ?? [],
    })),
    improvements: orderedItems.filter((item) => item.item_type !== 'feature').map((item) => {
      const label = item.item_type === 'bug_fix' ? 'Fixed' : item.item_type === 'known_issue' ? 'Known issue' : ''
      return [label, item.title, item.summary].filter(Boolean).join(': ')
    }),
  }
}
