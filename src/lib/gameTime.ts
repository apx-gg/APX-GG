export function formatLastPlayed(value: string | null): string {
  if (!value) return 'Not recorded'
  const timestamp = new Date(value).getTime()
  const elapsed = Date.now() - timestamp
  if (!Number.isFinite(timestamp) || elapsed < 0) return 'Not recorded'
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 2) return 'Played just now'
  if (minutes < 60) return `Played ${minutes} minutes ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Played ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'Played yesterday'
  return `Played ${days} days ago`
}
