import { pressure, type BoostReport } from './boostMetrics.ts'
import type { RigGameProfile } from './gameProfiles.ts'
import type { RigProcessInfo } from './processes.ts'
import type { RigResourceSample } from './telemetry.ts'
import type { SystemAuditPowerPlan } from './systemAudit.ts'
import type { RigPerformanceGoal } from '../studio/types.ts'

export type RigGameBoostState = 'idle' | 'game-detected' | 'preparing' | 'awaiting-approval' | 'boost-active' | 'monitoring' | 'degraded' | 'restoring' | 'completed' | 'recovery-required'
export type RigGameSession = { report?: BoostReport; id: string; profileId: string; gameName: string; executables: string[]; pids: number[]; startedAt: number; endedAt: number | null; state: RigGameBoostState; autoApproved: boolean; appliedActions: string[]; restoreStatus: 'not-needed' | 'pending' | 'verified' | 'conflict' }
export type RigGameBoostSnapshot = { engine?:import('./decision.ts').EngineSnapshot; grants?: string[]; state: RigGameBoostState; sessions: RigGameSession[]; detectedAt: number | null; unsupported: string[] }
const activeStates = new Set<RigGameBoostState>(['game-detected', 'preparing', 'awaiting-approval', 'boost-active', 'monitoring', 'degraded', 'restoring'])

/** Selects only a currently available, inactive plan with fresh evidence and a user-selected goal. */
export function selectGameBoostPowerPlan(input: {
  goal: RigPerformanceGoal
  plans: readonly SystemAuditPowerPlan[]
  activePlan: SystemAuditPowerPlan | null
  samples: readonly RigResourceSample[]
  now?: number
}): { plan: SystemAuditPowerPlan; reason: string } | null {
  const current = input.activePlan?.guid.toLowerCase()
  if (!current) return null
  if (!input.plans.some(plan => plan.guid.toLowerCase() === current)) return null
  const available = input.plans.filter(plan => plan.guid.toLowerCase() !== current)
  const trial=available.find(p=>p.trial?.original===current)
  if(trial&&(input.goal==='battery-efficiency'?trial.trial?.source==='battery':
    ['competitive','gaming-recording','content-creation'].includes(input.goal)&&trial.trial?.source==='ac'&&pressure(input.samples,input.now).eligible))
    return {plan:trial,reason:'A verified single-policy Windows trial matches this game and power source.'}
  if (input.goal === 'battery-efficiency') {
    if (/balanced|recommended|power saver/i.test(input.activePlan!.name)) return null
    const plan = available.find(item => /balanced|recommended/i.test(item.name))
    return plan ? { plan, reason: 'The selected battery-efficiency goal favors an available balanced plan.' } : null
  }
  if (!['competitive', 'gaming-recording', 'content-creation'].includes(input.goal)) return null
  const now = input.now ?? Date.now()
  if (/high performance|ultimate performance/i.test(input.activePlan!.name) || !pressure(input.samples, now).eligible) return null
  const plan = available.find(item => /high performance|ultimate performance/i.test(item.name))
  return plan ? { plan, reason: 'At least 20 of 30 fresh CPU samples measured 85% or higher under the selected performance goal.' } : null
}

/** A process is assigned only when one user profile uniquely claims its executable. */
export function matchRunningGameProfiles(profiles: readonly RigGameProfile[], processes: readonly RigProcessInfo[]) {
  const claims = new Map<string, Set<string>>()
  for (const profile of profiles) for (const executable of profile.executableNames) {
    const key = executable.toLowerCase().replace(/\.exe$/i, '')
    const owners = claims.get(key) ?? new Set<string>(); owners.add(profile.id); claims.set(key, owners)
  }
  const matches = new Map<string, Set<number>>()
  const ambiguous = new Set<string>()
  for (const process of processes) {
    const key = process.name.toLowerCase().replace(/\.exe$/i, '')
    const owners = claims.get(key)
    if (!owners?.size) continue
    if (owners.size !== 1) { ambiguous.add(key); continue }
    const profileId = [...owners][0]!
    if(profileId.startsWith('discovered-')){
      const expected=profiles.find(p=>p.id===profileId)?.primaryExecutablePath
      if(!expected||expected.toLowerCase()!==process.executablePath?.replaceAll('/','\\').toLowerCase())continue
    }
    const pids = matches.get(profileId) ?? new Set<number>(); pids.add(process.pid); matches.set(profileId, pids)
  }
  return { matches, ambiguous: [...ambiguous] }
}

export class RigGameBoostCoordinator {
  private sessions: RigGameSession[] = []
  private detectedAt: number | null = null
  private suppressedUntilExit = new Set<string>()
  private listeners = new Set<(snapshot: RigGameBoostSnapshot) => void>()
  private retained() {
    const history = this.sessions.filter(s => s.state === 'completed' || (s.state === 'recovery-required' && !s.appliedActions.length))
    const drop = new Set(history.slice(0, -30))
    this.sessions = this.sessions.filter(s => !drop.has(s))
    return this.sessions
  }
  snapshot(): RigGameBoostSnapshot {
    const current = this.sessions.filter(session => activeStates.has(session.state))
    const latest = current.at(-1)
    return { state: latest?.state ?? 'idle', sessions: structuredClone(this.retained()), detectedAt: this.detectedAt,
      unsupported: [] }
  }
  subscribe(listener: (snapshot: RigGameBoostSnapshot) => void) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  restorePersisted(value: unknown, now = Date.now()) {
    if (!Array.isArray(value)) return
    this.sessions = value.flatMap((raw): RigGameSession[] => {
      if (!raw || typeof raw !== 'object') return []
      const item = raw as Record<string, unknown>
      if (typeof item.id !== 'string' || typeof item.profileId !== 'string' || typeof item.gameName !== 'string'
        || !Array.isArray(item.executables) || !item.executables.every(value => typeof value === 'string')
        || !Array.isArray(item.pids) || !item.pids.every(value => Number.isSafeInteger(value) && value > 0)
        || typeof item.startedAt !== 'number' || !Number.isFinite(item.startedAt)
        || !Array.isArray(item.appliedActions) || !item.appliedActions.every(value => typeof value === 'string')) return []
      const active = activeStates.has(item.state as RigGameBoostState)
      return [{ id: item.id, profileId: item.profileId, gameName: item.gameName, executables: item.executables as string[], pids: item.pids as number[],
        startedAt: item.startedAt, endedAt: active ? now : typeof item.endedAt === 'number' ? item.endedAt : null,
        state: active ? item.appliedActions.length ? 'recovery-required' : 'completed' : ['completed', 'recovery-required'].includes(String(item.state)) ? item.state as RigGameBoostState : 'completed',
        autoApproved: item.autoApproved === true, appliedActions: item.appliedActions as string[],
        report: active ? {...(item.report as BoostReport),lifecycle:'interrupted'} :
          item.report && typeof item.report === 'object' ? item.report as BoostReport : undefined,
        restoreStatus: item.appliedActions.length ? active ? 'pending' : item.restoreStatus === 'verified' ? 'verified' : 'conflict' : 'not-needed' }]
    })
    this.emit()
  }
  release(id: string, transaction: string) {
    const session = this.sessions.find(s => s.id === id)
    if (!session) return
    session.appliedActions = session.appliedActions.filter(item => item !== transaction)
    session.restoreStatus = 'not-needed'
    session.state = ['boost-active','preparing'].includes(session.state) ? 'monitoring' : 'completed'
  }
  record(id: string, report: BoostReport) {
    const session = this.sessions.find(s => s.id === id)
    if (session) session.report = { ...session.report, ...report }
  }
  exportSessions() { return structuredClone(this.retained()) }
  update(profiles: readonly RigGameProfile[], processes: readonly RigProcessInfo[], now = Date.now()) {
    const { matches, ambiguous } = matchRunningGameProfiles(profiles, processes)
    const changed: RigGameSession[] = []
    const byProfile = new Map(profiles.map(profile => [profile.id, profile]))
    for (const profile of profiles) {
      const pids = [...(matches.get(profile.id) ?? [])].sort((a, b) => a - b)
      let session = this.sessions.find(item => item.profileId === profile.id && activeStates.has(item.state))
      if (pids.length) {
        this.detectedAt = now
        if (!session && this.suppressedUntilExit.has(profile.id)) continue
        if (!session) {
          const state: RigGameBoostState = profile.autoBoostApproved ? 'preparing' : 'game-detected'
          session = { id: `${profile.id}-${now}`, profileId: profile.id, gameName: profile.name, executables: [...profile.executableNames], pids,
            startedAt: now, endedAt: null, state, autoApproved: profile.autoBoostApproved, appliedActions: [], restoreStatus: 'not-needed' }
          if (profile.autoBoostApproved) session.state = 'monitoring'
          this.sessions.push(session); changed.push(session)
        } else if (session.pids.join(',') !== pids.join(',')) { session.pids = pids; changed.push(session) }
      } else if (session) {
        this.suppressedUntilExit.delete(profile.id)
        session.state = session.appliedActions.length ? 'restoring' : 'completed'
        session.restoreStatus = session.appliedActions.length ? 'pending' : 'not-needed'
        if (!session.appliedActions.length) session.endedAt = now
        changed.push(session)
      }
    }
    for (const session of this.sessions) if (activeStates.has(session.state) && !byProfile.has(session.profileId)) {
      session.state = session.appliedActions.length ? 'recovery-required' : 'completed'; session.restoreStatus = session.appliedActions.length ? 'conflict' : 'not-needed'; session.endedAt = now; changed.push(session)
    }
    for (const id of this.suppressedUntilExit) if (!matches.has(id)) this.suppressedUntilExit.delete(id)
    if (changed.length) this.emit()
    return { snapshot: this.snapshot(), changed: structuredClone(changed), ambiguous }
  }
  approve(profileId: string, now = Date.now()) {
    this.suppressedUntilExit.delete(profileId)
    const session = [...this.sessions].reverse().find(item => item.profileId === profileId && (item.state === 'game-detected' || item.state === 'monitoring'))
    if (!session) return null
    session.state = 'preparing'
    session.state = 'monitoring'
    session.startedAt ||= now
    this.emit(); return structuredClone(session)
  }
  attachAction(profileId: string, transactionId: string, pending = false) {
    const session = [...this.sessions].reverse().find(item => item.profileId === profileId && activeStates.has(item.state))
    if (!session || !transactionId || transactionId.length > 150) return null
    if (!session.appliedActions.includes(transactionId)) session.appliedActions.push(transactionId)
    session.state = pending ? 'preparing' : 'boost-active'; session.restoreStatus = 'pending'; this.emit(); return structuredClone(session)
  }
  verified(id: string) {
    const session = this.sessions.find(s => s.id === id && s.state === 'preparing')
    if (session) session.state = 'boost-active'
  }
  finishRestoration(sessionId: string, result: 'verified' | 'conflict', now = Date.now()) {
    const session = this.sessions.find(item => item.id === sessionId && (item.state === 'restoring' || item.state === 'recovery-required'))
    if (!session) return null
    session.restoreStatus = result
    session.state = result === 'verified' ? 'completed' : 'recovery-required'
    session.endedAt = now; this.emit(); return structuredClone(session)
  }
  stop(profileId: string, now = Date.now()) {
    const session = [...this.sessions].reverse().find(item => item.profileId === profileId && activeStates.has(item.state))
    if (!session) return null
    this.suppressedUntilExit.add(profileId)
    session.state = session.appliedActions.length ? 'restoring' : 'completed'
    session.restoreStatus = session.appliedActions.length ? 'pending' : 'not-needed'
    if (!session.appliedActions.length) session.endedAt = now
    this.emit(); return structuredClone(session)
  }
  recoverInterrupted(now = Date.now()) {
    for (const session of this.sessions) if (activeStates.has(session.state)) {
      session.state = session.appliedActions.length ? 'recovery-required' : 'completed'
      session.restoreStatus = session.appliedActions.length ? 'conflict' : 'not-needed'
      session.endedAt = now
    }
    this.emit()
  }
  private emit() { const value = this.snapshot(); for (const listener of this.listeners) listener(value) }
}
