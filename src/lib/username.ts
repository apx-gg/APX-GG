export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase()
}

export function validateUsername(username: string): string | null {
  const normalized = normalizeUsername(username)

  if (normalized.length < 3 || normalized.length > 20) {
    return 'Use 3–20 characters.'
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return 'Use letters, numbers, and underscores only.'
  }
  return null
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'AP'
}
