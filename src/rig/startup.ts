export type RigStartupEntry = {
  name: string
  command: string
  publisher: string | null
  location: 'Current user Run key'
  enabled: boolean
  category: 'communication' | 'game-launcher' | 'user-application' | 'protected' | 'unknown'
  protected: boolean
  executableAvailable: boolean | null
  canChange: boolean
}

const protectedPattern = /defender|security|antivirus|anti.?cheat|easy.?anti.?cheat|battleye|vanguard|driver|accessibility|nvidia|amd|intel|realtek|windows|system/i
const knownOptional: Array<[RegExp, RigStartupEntry['category']]> = [
  [/discord|teams|slack|zoom|webex/i, 'communication'],
  [/steam|epic.?games|riot.?client|battle\.net|ubisoft|ea.?app|gog.?galaxy/i, 'game-launcher'],
  [/spotify|obs|streamlabs|medal|outplayed/i, 'user-application'],
]

export function classifyRigStartupEntry(input: { name: string; command: string; publisher?: string | null; executableAvailable?: boolean | null }): RigStartupEntry {
  const name = input.name.trim().slice(0, 200)
  const command = input.command.slice(0, 4096)
  const identity = `${name} ${input.publisher ?? ''} ${command}`
  const protectedEntry = protectedPattern.test(identity)
  const optional = knownOptional.find(([pattern]) => pattern.test(name) || pattern.test(input.publisher ?? ''))
  const category = protectedEntry ? 'protected' : optional?.[1] ?? 'unknown'
  return { name, command, publisher: input.publisher?.slice(0, 200) ?? null, location: 'Current user Run key', enabled: true,
    category, protected: protectedEntry, executableAvailable: input.executableAvailable ?? null, canChange: !protectedEntry && optional != null }
}

export function mergeManagedStartupEntries(active: readonly RigStartupEntry[], disabled: readonly { name: string; command: string }[]): RigStartupEntry[] {
  const byName = new Map(active.map(entry => [entry.name.toLowerCase(), entry]))
  for (const entry of disabled) {
    const key = entry.name.toLowerCase()
    if (!byName.has(key)) byName.set(key, { ...classifyRigStartupEntry(entry), enabled: false, canChange: true })
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}
