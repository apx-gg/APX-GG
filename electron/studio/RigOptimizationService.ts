import { execFile as execFileCallback } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { readRecoverableJson, writeRecoverableJson } from './studioConfigFile.js'
import { OptimizationActionError, OptimizationActionService, type OptimizationActionDefinition, type OptimizationTransaction, type OptimizationTransactionStore } from '../../src/rig/optimizationActions.js'
import type { SystemConfigurationSnapshot, SystemAuditPowerPlan } from '../../src/rig/systemAudit.js'
import { classifyRigStartupEntry, mergeManagedStartupEntries, type RigStartupEntry } from '../../src/rig/startup.js'

const execFile = promisify(execFileCallback)
const guidPattern = /^[{]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[}]?$/i
const historyLimit = 100
const listStartupScript = String.raw`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $p=Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue; $rows=@(); if($p){ foreach($x in $p.PSObject.Properties){ if($x.Name -notmatch '^PS'){ $v=[string]$x.Value; $m=[regex]::Match($v,'^\s*"([^"]+\.exe)"|^\s*([^\s"]+\.exe)'); $exe=if($m.Success){if($m.Groups[1].Success){$m.Groups[1].Value}else{$m.Groups[2].Value}}else{$null}; $publisher=$null; $exists=$null; if($exe){$exists=Test-Path -LiteralPath $exe; if($exists){try{$sig=Get-AuthenticodeSignature -FilePath $exe -ErrorAction Stop; if($sig.SignerCertificate){$publisher=$sig.SignerCertificate.Subject}}catch{}}}; $rows += @{name=[string]$x.Name;command=$v;publisher=$publisher;executableAvailable=$exists} } } }; ConvertTo-Json -InputObject @($rows) -Depth 3 -Compress`
const setStartupScript = String.raw`$ErrorActionPreference='Stop'; $path='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; $name=$env:APX_RIG_STARTUP_NAME; $command=$env:APX_RIG_STARTUP_COMMAND; if([string]::IsNullOrWhiteSpace($name) -or $name.Length -gt 200 -or $name -match '[\x00-\x1f]'){throw 'Invalid startup entry name'}; if($env:APX_RIG_STARTUP_ENABLED -eq 'true'){if($command.Length -gt 4096){throw 'Startup command is too long'}; New-ItemProperty -LiteralPath $path -Name $name -Value $command -PropertyType String -Force | Out-Null} else {Remove-ItemProperty -LiteralPath $path -Name $name -ErrorAction Stop}`
type StartupState = { name: string; enabled: boolean; command: string | null }
type StartupRegistryAdapter = {
  list: () => Promise<Array<{ name: string; command: string; publisher: string | null; executableAvailable: boolean | null }>>
  write: (state: StartupState) => Promise<void>
}
function isStartupState(value: unknown): value is StartupState {
  if (!value || typeof value !== 'object') return false
  const state = value as StartupState
  return typeof state.name === 'string' && state.name.length > 0 && state.name.length <= 200 && typeof state.enabled === 'boolean'
    && (state.command == null || typeof state.command === 'string' && state.command.length <= 4096)
}
function sameStartupState(left: StartupState, right: StartupState) {
  return left.name === right.name && left.enabled === right.enabled && (!left.enabled || left.command === right.command)
}

function validTransaction(value: unknown): value is OptimizationTransaction {
  if (!value || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  const compactJson = (item: unknown) => {
    try { const encoded = JSON.stringify(item); return typeof encoded === 'string' && encoded.length <= 32_768 }
    catch { return false }
  }
  return typeof entry.id === 'string' && typeof entry.actionId === 'string' && typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
    && ['pending', 'verified', 'unchanged', 'rolled-back', 'recovery-required'].includes(String(entry.status))
    && compactJson(entry.original) && compactJson(entry.proposed)
    && (entry.error == null || typeof entry.error === 'string') && (entry.rollbackError == null || typeof entry.rollbackError === 'string')
}

class RigOptimizationHistory implements OptimizationTransactionStore {
  private queue: Promise<unknown> = Promise.resolve()
  private readonly file: string
  constructor(file: string) { this.file = file }

  list(): Promise<OptimizationTransaction[]> {
    return this.serialize(async () => {
      const raw = await readRecoverableJson(this.file)
      const entries = raw && typeof raw === 'object' && 'transactions' in raw && Array.isArray((raw as { transactions: unknown }).transactions)
        ? (raw as { transactions: unknown[] }).transactions.filter(validTransaction) : []
      return entries.slice(-historyLimit).map(entry => structuredClone(entry))
    })
  }

  writePending(transaction: OptimizationTransaction) {
    return this.change(entries => [...entries.filter(item => item.id !== transaction.id), structuredClone(transaction)])
  }

  update(transaction: OptimizationTransaction) {
    return this.change(entries => {
      if (!entries.some(item => item.id === transaction.id)) throw new Error('The pending optimization transaction is missing from local history.')
      return entries.map(item => item.id === transaction.id ? structuredClone(transaction) : item)
    })
  }

  private change(edit: (entries: OptimizationTransaction[]) => OptimizationTransaction[]) {
    return this.serialize(async () => {
      const raw = await readRecoverableJson(this.file)
      const entries = raw && typeof raw === 'object' && 'transactions' in raw && Array.isArray((raw as { transactions: unknown }).transactions)
        ? (raw as { transactions: unknown[] }).transactions.filter(validTransaction) : []
      const next = edit(entries).slice(-historyLimit)
      await writeRecoverableJson(this.file, { schemaVersion: 1, transactions: next })
    })
  }

  private serialize<T>(action: () => Promise<T>): Promise<T> {
    const result = this.queue.then(action)
    this.queue = result.catch(() => undefined)
    return result
  }
}

type ExecutionCheck={allowed:()=>boolean;verifying:()=>void}
type PowerPlanContext = {
  guard?:(from:string,to:string)=>Promise<void>
  trial?:SystemAuditPowerPlan["trial"]
  check?:ExecutionCheck
  platform: string
  scan: () => Promise<SystemConfigurationSnapshot>
  setActive: (guid: string) => Promise<void>
  readStartup?: (name: string) => Promise<StartupState>
  writeStartup?: (state: StartupState) => Promise<void>
  startupName?: string
  expectedStartup?: StartupState
  observedStartup?: StartupState
  applyingStartup?: StartupState
  expectedCurrentGuid?: string
  observedCurrentGuid?: string
  rollbackAllowedGuids?: string[]
}

const powerPlanAction: OptimizationActionDefinition<PowerPlanContext, string> = {
  id: 'windows:power-plan', title: 'Select an existing Windows power plan', supportedPlatforms: ['win32'], permission: 'current-user',
  risks: ['Power use, heat, fan noise, or battery life can change.', 'The selected plan is not guaranteed to improve game performance.'],
  restartRequired: false,
  compatibility: context => ({ supported: context.platform === 'win32', reason: 'Windows power plans are available only in the Windows desktop app.' }),
  readCurrent: async context => {
    const current = (await context.scan()).activePowerPlan
    if (current.status !== 'available' || !current.value || !guidPattern.test(current.value.guid)) throw new Error('The active Windows power plan could not be verified.')
    if (context.expectedCurrentGuid && current.value.guid.toLowerCase() !== context.expectedCurrentGuid.toLowerCase()) {
      throw new Error('Windows power settings changed after this optimization. APX did not overwrite the newer setting.')
    }
    context.observedCurrentGuid = current.value.guid
    context.rollbackAllowedGuids = [current.value.guid]
    return current.value.guid
  },
  apply: async (context, proposed) => {
    if (typeof proposed !== 'string' || !guidPattern.test(proposed)) throw new OptimizationActionError('The requested power plan identifier is invalid.')
    const audit = await context.scan()
    if (!context.observedCurrentGuid || audit.activePowerPlan.status !== 'available'
      || audit.activePowerPlan.value?.guid.toLowerCase() !== context.observedCurrentGuid.toLowerCase()) {
      throw new Error('Windows power settings changed while APX prepared this action. No plan was changed.')
    }
    const available = audit.availablePowerPlans
    if (available.status !== 'available' || !available.value?.some(plan => plan.guid.toLowerCase() === proposed.toLowerCase())) {
      throw new OptimizationActionError('That power plan is no longer present in the Windows audit.')
    }
    if (!context.observedCurrentGuid) throw new Error('The original Windows power plan was not captured.')
    await context.guard?.(context.observedCurrentGuid,proposed)
    if(context.guard&&context.trial){
      const current=(await context.scan()).activePowerPlan
      if(current.status!=='available'||current.value?.guid!==context.observedCurrentGuid)throw Error('External plan change.')
    }
    if(context.check&&!context.check.allowed())throw Error('Adaptive authorization or eligibility changed.')
    context.rollbackAllowedGuids = [...new Set([context.observedCurrentGuid, proposed])]
    await context.setActive(proposed)
    context.check?.verifying()
  },
  verify: async (context, expected) => {
    if (typeof expected !== 'string' || !guidPattern.test(expected)) return false
    if(context.observedCurrentGuid&&expected!==context.observedCurrentGuid)await context.guard?.(context.observedCurrentGuid,expected)
    const current = (await context.scan()).activePowerPlan
    return current.status === 'available' && current.value?.guid.toLowerCase() === expected.toLowerCase()
  },
  rollback: async (context, original) => {
    if (!guidPattern.test(original)) throw new Error('The original power plan identifier is invalid.')
    const beforeRestore = await context.scan()
    const currentGuid = beforeRestore.activePowerPlan.status === 'available' ? beforeRestore.activePowerPlan.value?.guid : null
    if (currentGuid?.toLowerCase() === original.toLowerCase()) return
    if (!currentGuid || !context.rollbackAllowedGuids?.some(guid => guid.toLowerCase() === currentGuid.toLowerCase())) {
      throw new Error('Windows power settings changed during the action. APX left the newer setting unchanged.')
    }
    const available = beforeRestore.availablePowerPlans
    if (available.status !== 'available' || !available.value?.some(plan => plan.guid.toLowerCase() === original.toLowerCase())) throw new Error('The original power plan is no longer available.')
    await context.setActive(original)
  },
}

const startupAction: OptimizationActionDefinition<PowerPlanContext, StartupState> = {
  id: 'windows:user-startup', title: 'Change an approved current-user startup application', supportedPlatforms: ['win32'], permission: 'current-user',
  risks: ['The application will no longer start automatically until restored.', 'Changes apply only to the current user Run registry key.'], restartRequired: false,
  compatibility: context => ({ supported: context.platform === 'win32', reason: 'Startup application changes are supported only in the Windows desktop app.' }),
  readCurrent: async context => {
    if (!context.startupName || !context.readStartup) throw new Error('No validated current-user startup application was selected.')
    const current = await context.readStartup(context.startupName)
    if (context.expectedStartup && !sameStartupState(current, context.expectedStartup)) throw new Error('This startup entry changed outside APX. APX left the newer setting untouched.')
    context.observedStartup = current
    return current
  },
  apply: async (context, proposed) => {
    if (!context.startupName || !context.readStartup || !context.writeStartup || proposed.name !== context.startupName || typeof proposed.enabled !== 'boolean'
      || proposed.command != null && (typeof proposed.command !== 'string' || proposed.command.length > 4096)) throw new OptimizationActionError('Invalid startup application change.')
    if (proposed.enabled && !proposed.command) throw new OptimizationActionError('APX cannot enable this entry because its original command is unavailable.')
    const current = await context.readStartup(context.startupName)
    if (!context.observedStartup || !sameStartupState(current, context.observedStartup)) throw new Error('This startup entry changed while APX prepared the action. No change was made.')
    context.applyingStartup = proposed
    await context.writeStartup(proposed)
  },
  verify: async (context, expected) => {
    if (!context.startupName || !context.readStartup) return false
    const current = await context.readStartup(context.startupName)
    return current.name === expected.name && current.enabled === expected.enabled
      && (!expected.enabled || current.command === expected.command)
  },
  rollback: async (context, original) => {
    if (!context.startupName || !context.readStartup || !context.writeStartup) throw new Error('No startup application was selected for rollback.')
    const current = await context.readStartup(context.startupName)
    if (sameStartupState(current, original)) return
    if (!context.applyingStartup || !sameStartupState(current, context.applyingStartup)) throw new Error('The startup entry changed outside APX during rollback. APX left the external change untouched.')
    await context.writeStartup(original)
  },
}

export class RigOptimizationService {
  guardPlan?:(from:string,to:string,trial?:SystemAuditPowerPlan['trial'])=>Promise<void>
  private queued=0
  get changingPower(){return this.queued>0}
  private powerOperation: Promise<unknown> = Promise.resolve()
  private readonly history: RigOptimizationHistory
  private readonly actions: OptimizationActionService<PowerPlanContext>
  private readonly scan: () => Promise<SystemConfigurationSnapshot>
  private readonly platform: string
  private readonly setActivePlan: (guid: string) => Promise<void>
  private readonly startupAdapter?: StartupRegistryAdapter

  constructor(userDataPath: string, scan: () => Promise<SystemConfigurationSnapshot>, platform: string, setActivePlan?: (guid: string) => Promise<void>, startupAdapter?: StartupRegistryAdapter) {
    this.scan = scan
    this.platform = platform
    this.history = new RigOptimizationHistory(path.join(userDataPath, 'rig-optimization-history.json'))
    this.actions = new OptimizationActionService([
      powerPlanAction as OptimizationActionDefinition<PowerPlanContext, unknown>,
      startupAction as OptimizationActionDefinition<PowerPlanContext, unknown>,
    ], this.history)
    this.setActivePlan = setActivePlan ?? (guid => this.setActive(guid))
    this.startupAdapter = startupAdapter
  }

  listActions() { return this.actions.list() }

  async listStartupEntries(): Promise<RigStartupEntry[]> {
    if (this.platform !== 'win32') return []
    const active = await this.readStartupRegistry()
    const hidden = (await this.listHistory()).flatMap(entry => {
      const proposed = isStartupState(entry.proposed) ? entry.proposed : null
      return entry.actionId === startupAction.id && entry.status === 'verified' && proposed && !proposed.enabled
        ? [{ name: proposed.name, command: proposed.command ?? '' }] : []
    })
    return mergeManagedStartupEntries(active.map(item => classifyRigStartupEntry(item)), hidden)
  }

  async setStartupEnabled(name: string, enabled: boolean, approvedAt: number) {
    if (this.platform !== 'win32' || typeof name !== 'string' || name.length < 1 || name.length > 200 || typeof enabled !== 'boolean') throw new Error('Invalid Windows startup change.')
    const entry = (await this.listStartupEntries()).find(item => item.name === name)
    if (!entry || !entry.canChange || entry.protected) throw new Error('This startup entry is unavailable or protected by APX.')
    if (entry.enabled === enabled) throw new Error('This startup entry already has the requested state.')
    const current = await this.readStartup(name)
    const command = enabled ? entry.command : current.command
    if (enabled && !command) throw new Error('The original startup command is unavailable; APX cannot enable this entry.')
    return this.applyStartupState({ name, enabled, command }, approvedAt, current)
  }

  async restoreStartupChange(transactionId: string, approvedAt: number) {
    if (typeof transactionId !== 'string' || transactionId.length > 150) throw new Error('Invalid optimization transaction.')
    const entry = (await this.listHistory()).find(item => item.id === transactionId && item.actionId === startupAction.id && item.status === 'verified')
    if (!entry || !isStartupState(entry.original) || !isStartupState(entry.proposed)) throw new Error('This startup change has no eligible verified state to restore.')
    const current = await this.readStartup(entry.proposed.name)
    if (!sameStartupState(current, entry.proposed)) throw new Error('The startup entry changed outside APX. APX left the newer setting untouched.')
    return this.applyStartupState(entry.original, approvedAt, entry.proposed)
  }

  private async applyStartupState(proposed: StartupState, approvedAt: number, expectedStartup: StartupState) {
    const context: PowerPlanContext = { platform: this.platform, scan: this.scan, setActive: this.setActivePlan,
      readStartup: name => this.readStartup(name), writeStartup: state => this.writeStartup(state), startupName: proposed.name, expectedStartup }
    return this.actions.execute(startupAction.id, proposed, approvedAt, { platform: this.platform, context,
      canSatisfyPermission: permission => permission === 'current-user' })
  }

  private async readStartupRegistry(): Promise<Array<{ name: string; command: string; publisher: string | null; executableAvailable: boolean | null }>> {
    if (this.startupAdapter) return this.startupAdapter.list()
    const parsed: unknown = JSON.parse(await this.runPowerShell(listStartupScript) || '[]')
    if (!Array.isArray(parsed) || parsed.length > 500) throw new Error('Windows returned an invalid startup application list.')
    const rows: Array<{ name: string; command: string; publisher: string | null; executableAvailable: boolean | null }> = []
    for (const candidate of parsed) {
      if (!candidate || typeof candidate !== 'object') continue
      const item = candidate as Record<string, unknown>
      if (typeof item.name !== 'string' || item.name.length < 1 || item.name.length > 200 || typeof item.command !== 'string' || item.command.length > 4096
        || item.publisher != null && typeof item.publisher !== 'string' || item.executableAvailable != null && typeof item.executableAvailable !== 'boolean') continue
      rows.push({ name: item.name, command: item.command, publisher: item.publisher as string | null, executableAvailable: item.executableAvailable as boolean | null })
    }
    return rows
  }

  private async readStartup(name: string): Promise<StartupState> {
    if (typeof name !== 'string' || name.length < 1 || name.length > 200) throw new Error('Invalid current-user startup entry name.')
    const entry = (await this.readStartupRegistry()).find(item => item.name === name)
    return { name, enabled: Boolean(entry), command: entry?.command ?? null }
  }

  private async writeStartup(state: StartupState) {
    if (!isStartupState(state) || state.enabled && !state.command) throw new Error('Invalid saved startup state.')
    if (this.startupAdapter) return this.startupAdapter.write(structuredClone(state))
    await this.runPowerShell(setStartupScript, { APX_RIG_STARTUP_NAME: state.name,
      APX_RIG_STARTUP_COMMAND: state.command ?? '', APX_RIG_STARTUP_ENABLED: String(state.enabled) })
  }

  private async runPowerShell(script: string, extraEnv: Record<string, string> = {}) {
    const systemRoot = process.env.SystemRoot
    if (this.platform !== 'win32' || !systemRoot) throw new Error('Windows startup management is unavailable on this platform.')
    const executable = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const { stdout } = await execFile(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, timeout: 10_000, maxBuffer: 256 * 1024, env: { ...process.env, ...extraEnv },
    })
    return stdout.trim()
  }

  async listHistory() {
    await this.powerOperation
    await this.recoverInterruptedTransactions()
    return this.history.list()
  }

  /** Reconciles a crash-left pending transaction against the live Windows setting. */
  private async recoverInterruptedTransactions() {
    const pending = (await this.history.list()).filter(entry => entry.status === 'pending')
    for (const entry of pending) {
      const updated = structuredClone(entry)
      if (entry.actionId === startupAction.id && isStartupState(entry.original) && isStartupState(entry.proposed)) {
        try {
          const actual = await this.readStartup(entry.original.name)
          if (sameStartupState(actual, entry.proposed) && !(entry.original.enabled && !entry.proposed.enabled)) {
            updated.status = 'verified'; updated.error = 'Recovered after restart by verifying the current-user startup entry.'
          } else if (sameStartupState(actual, entry.original)) {
            updated.status = 'rolled-back'; updated.error = 'Recovered after restart; the original startup state remains active.'
          } else if (!actual.enabled && entry.original.enabled && !entry.proposed.enabled) {
            updated.status = 'recovery-required'; updated.error = 'The entry is absent after restart, but APX cannot distinguish its removal from an external change. Review manually; APX did not restore it.'
          } else {
            updated.status = 'recovery-required'; updated.error = 'The startup entry changed outside APX. APX left the external change untouched.'
          }
        } catch (error) {
          updated.status = 'recovery-required'; updated.error = error instanceof Error ? error.message.slice(0, 1000) : 'Startup state could not be verified.'
        }
        await this.history.update(updated)
        continue
      }
      if (entry.actionId !== powerPlanAction.id || typeof entry.original !== 'string' || typeof entry.proposed !== 'string'
        || !guidPattern.test(entry.original) || !guidPattern.test(entry.proposed)) {
        updated.status = 'recovery-required'
        updated.error = 'The interrupted action cannot be safely reconciled automatically.'
        await this.history.update(updated)
        continue
      }
      try {
        const active = (await this.scan()).activePowerPlan
        const currentGuid = active.status === 'available' ? active.value?.guid : null
        if (!currentGuid || !guidPattern.test(currentGuid)) {
          updated.status = 'recovery-required'
          updated.error = 'The active Windows power plan is unavailable; APX could not verify the interrupted action.'
        } else if (currentGuid.toLowerCase() === entry.proposed.toLowerCase()) {
          updated.status = 'verified'
          updated.error = 'Recovered after restart by verifying the proposed plan is currently active.'
        } else if (currentGuid.toLowerCase() === entry.original.toLowerCase()) {
          updated.status = 'rolled-back'
          updated.error = 'Recovered after restart; the original plan remains active.'
        } else {
          updated.status = 'recovery-required'
          updated.error = 'Windows now uses a different plan. APX left the external change untouched.'
        }
      } catch (error) {
        updated.status = 'recovery-required'
        updated.error = error instanceof Error ? error.message.slice(0, 1000) : 'The interrupted action could not be verified.'
      }
      await this.history.update(updated)
    }
  }

  async restorePowerPlan(transactionId: string, approvedAt: number) {
    if (typeof transactionId !== 'string' || transactionId.length > 150) throw new Error('Invalid optimization transaction.')
    const transaction = (await this.history.list()).find(item => item.id === transactionId)
    const originalGuid = transaction?.original
    const proposedGuid = transaction?.proposed
    if (!transaction || transaction.actionId !== powerPlanAction.id || transaction.status !== 'verified'
      || typeof originalGuid !== 'string' || typeof proposedGuid !== 'string') {
      throw new Error('This optimization has no eligible verified change to restore.')
    }
    const audit = await this.scan()
    if (audit.activePowerPlan.status === 'available' && audit.activePowerPlan.value?.guid.toLowerCase() === originalGuid.toLowerCase()) {
      const alreadyRestored = (await this.history.list()).find(item => item.actionId === powerPlanAction.id && item.status === 'verified'
        && typeof item.original === 'string' && typeof item.proposed === 'string'
        && item.original.toLowerCase() === proposedGuid.toLowerCase() && item.proposed.toLowerCase() === originalGuid.toLowerCase()
        && item.createdAt >= transaction.createdAt)
      if (alreadyRestored) return alreadyRestored
      throw new Error('Windows power settings changed after this optimization. APX did not overwrite the newer setting.')
    }
    if (audit.activePowerPlan.status !== 'available' || audit.activePowerPlan.value?.guid.toLowerCase() !== proposedGuid.toLowerCase()) {
      throw new Error('Windows power settings changed after this optimization. APX did not overwrite the newer setting.')
    }
    const plans = audit.availablePowerPlans
    const original = plans.status === 'available' ? plans.value?.find(plan => plan.guid.toLowerCase() === originalGuid.toLowerCase()) : null
    if (!original) throw new Error('The original power plan is no longer available.')
    return this.switchPowerPlan(original, approvedAt, proposedGuid)
  }

  async switchPowerPlan(plan: SystemAuditPowerPlan, approvedAt: number, expectedCurrentGuid?: string, transactionId?: string,check?:ExecutionCheck) {
    if (this.platform !== 'win32' || !plan || typeof plan.guid !== 'string' || !guidPattern.test(plan.guid)) throw new Error('Invalid Windows power-plan request.')
    const context: PowerPlanContext = { platform: this.platform, scan: this.scan, setActive: this.setActivePlan,
      readStartup: name => this.readStartup(name), writeStartup: state => this.writeStartup(state), expectedCurrentGuid,check,trial:plan.trial,guard:(from,to)=>this.guardPlan?.(from,to,plan.trial)??Promise.resolve() }
    const operation = this.powerOperation.then(() => this.actions.execute(powerPlanAction.id, plan.guid, approvedAt, {
      createTransactionId: transactionId ? () => transactionId : undefined,
      platform: this.platform, context, canSatisfyPermission: permission => permission === 'current-user',
    }))
    this.queued++
    this.powerOperation = operation.catch(() => undefined).finally(()=>{this.queued--})
    return operation
  }

  private async setActive(guid: string) {
    if (!guidPattern.test(guid)) throw new Error('Invalid Windows power-plan identifier.')
    const systemRoot = process.env.SystemRoot
    if (this.platform !== 'win32' || !systemRoot) throw new Error('Windows power-plan changes are unavailable on this platform.')
    const executable = path.join(systemRoot, 'System32', 'powercfg.exe')
    await execFile(executable, ['/setactive', guid], { windowsHide: true, timeout: 10_000, maxBuffer: 32 * 1024 })
  }
}
