export type RigProcessCategory = 'game' | 'apx' | 'recording' | 'communication' | 'browser' | 'operating-system' | 'security' | 'user' | 'unknown'
export type RigProcessInfo = {
  pid: number
  name: string
  startedAt: string | null
  executablePath: string | null
  parentPid: number | null
  foreground: boolean | null
  cpuPercent: number | null
  workingSetBytes: number | null
  privateBytes: number | null
  category: RigProcessCategory
  inaccessible: boolean
}

export type RawRigProcess = { pid: number; name: string; startedAt: string | null; executablePath: string | null; cpuSeconds: number | null; workingSetBytes: number | null; privateBytes: number | null }
const groups: Record<Exclude<RigProcessCategory, 'game' | 'user' | 'unknown'>, Set<string>> = {
  apx: new Set(['apx', 'electron']),
  recording: new Set(['obs64', 'obs32', 'streamlabs obs', 'xsplit.core']),
  communication: new Set(['discord', 'teams', 'slack', 'skype', 'zoom']),
  browser: new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera']),
  'operating-system': new Set(['system', 'registry', 'smss', 'csrss', 'wininit', 'services', 'lsass', 'svchost', 'winlogon', 'dwm']),
  security: new Set(['msmpeng', 'securityhealthservice', 'nissrv']),
}
const knownGames = new Set(['rainbowsix', 'rainbowsix_vulkan', 'cs2', 'r5apex', 'cod', 'cod22-cod', 'fortniteclient-win64-shipping',
  'overwatch', 'rocketleague', 'tslgame', 'discovery', 'dota2', 'fragpunk'])

export function classifyRigProcess(name: string, executablePath?: string | null): RigProcessCategory {
  const normalized = name.toLowerCase().replace(/\.exe$/i, '')
  if (knownGames.has(normalized)) return 'game'
  for (const [category, names] of Object.entries(groups) as [keyof typeof groups, Set<string>][]) if (names.has(normalized)) return category
  const appPath = executablePath?.replaceAll('/', '\\').toLowerCase()
  if (appPath && !appPath.startsWith('c:\\windows\\') && (appPath.includes('\\program files\\') || appPath.includes('\\appdata\\local\\') || appPath.includes('\\appdata\\roaming\\'))) return 'user'
  return 'unknown'
}

export function parseProcessSnapshot(jsonLine: string, previous: Map<string, { cpuSeconds: number; sampledAt: number }>, sampledAt: number, logicalCores: number | null): { processes: RigProcessInfo[]; next: Map<string, { cpuSeconds: number; sampledAt: number }> } {
  let parsed: unknown
  try { parsed = JSON.parse(jsonLine) } catch { return { processes: [], next: previous } }
  const entries = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : []
  const next = new Map<string, { cpuSeconds: number; sampledAt: number }>()
  const processes = entries.flatMap((entry): RigProcessInfo[] => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    if (!Number.isSafeInteger(item.pid) || Number(item.pid) <= 0 || typeof item.name !== 'string' || !item.name.trim()) return []
    const start = typeof item.startedAt === 'string' ? item.startedAt : null
    const key = `${item.pid}:${start ?? 'unknown'}`
    const cpuSeconds = typeof item.cpuSeconds === 'number' && Number.isFinite(item.cpuSeconds) && item.cpuSeconds >= 0 ? item.cpuSeconds : null
    const before = previous.get(key)
    const elapsed = before ? (sampledAt - before.sampledAt) / 1000 : 0
    const cpuPercent = before && cpuSeconds != null && cpuSeconds >= before.cpuSeconds && elapsed > 0 && logicalCores && logicalCores > 0
      ? Math.min(100, Math.max(0, (cpuSeconds - before.cpuSeconds) / elapsed / logicalCores * 100)) : null
    if (cpuSeconds != null) next.set(key, { cpuSeconds, sampledAt })
    const nonnegative = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
    const executablePath = typeof item.executablePath === 'string' && item.executablePath.trim() ? item.executablePath.trim() : null
    return [{ pid: Number(item.pid), name: item.name.trim(), startedAt: start, executablePath,
      parentPid: nonnegative(item.parentPid), foreground: typeof item.foreground === 'boolean' ? item.foreground : null,
      cpuPercent, workingSetBytes: nonnegative(item.workingSetBytes), privateBytes: nonnegative(item.privateBytes),
      category: classifyRigProcess(item.name, executablePath), inaccessible: item.inaccessible === true || !executablePath }]
  })
  return { processes, next }
}
