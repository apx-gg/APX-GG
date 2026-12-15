export type OptimizationPermission = 'none' | 'current-user' | 'administrator'
export type OptimizationActionStatus = 'pending' | 'verified' | 'unchanged' | 'rolled-back' | 'recovery-required'

export type OptimizationActionDefinition<Context, Value> = {
  id: string
  title: string
  supportedPlatforms: readonly string[]
  compatibility: (context: Context) => { supported: boolean; reason: string | null }
  permission: OptimizationPermission
  readCurrent: (context: Context) => Promise<Value>
  apply: (context: Context, proposed: Value) => Promise<void>
  verify: (context: Context, expected: Value) => Promise<boolean>
  rollback: (context: Context, original: Value) => Promise<void>
  risks: readonly string[]
  restartRequired: boolean
}

export type OptimizationTransaction<Value = unknown> = {
  id: string
  actionId: string
  createdAt: number
  status: OptimizationActionStatus
  original: Value
  proposed: Value
  error: string | null
  rollbackError: string | null
}

export type OptimizationTransactionStore = {
  writePending: (transaction: OptimizationTransaction) => Promise<void>
  update: (transaction: OptimizationTransaction) => Promise<void>
}

export type OptimizationExecutionEnvironment<Context> = {
  platform: string
  context: Context
  canSatisfyPermission: (permission: OptimizationPermission) => boolean
  now?: () => number
  createTransactionId?: () => string
}

export class OptimizationActionError extends Error {
  readonly transaction: OptimizationTransaction | null
  constructor(message: string, transaction: OptimizationTransaction | null = null) {
    super(message)
    this.name = 'OptimizationActionError'
    this.transaction = transaction
  }
}

/** Fixed in-process allowlist. Renderers select an ID; they never provide commands or callbacks. */
export class OptimizationActionService<Context> {
  private readonly actions = new Map<string, OptimizationActionDefinition<Context, unknown>>()
  private readonly store: OptimizationTransactionStore

  constructor(definitions: readonly OptimizationActionDefinition<Context, unknown>[], store: OptimizationTransactionStore) {
    this.store = store
    for (const definition of definitions) {
      if (!/^[a-z0-9][a-z0-9:._-]{1,100}$/i.test(definition.id) || this.actions.has(definition.id)) throw new TypeError('Optimization action IDs must be unique and valid.')
      if (!definition.supportedPlatforms.length || definition.risks.length === 0) throw new TypeError(`Optimization action ${definition.id} is missing platform or risk information.`)
      this.actions.set(definition.id, definition)
    }
  }

  list() {
    return [...this.actions.values()].map(({ id, title, supportedPlatforms, permission, risks, restartRequired }) =>
      ({ id, title, supportedPlatforms: [...supportedPlatforms], permission, risks: [...risks], restartRequired }))
  }

  async execute(actionId: string, proposed: unknown, approvedAt: number | null, environment: OptimizationExecutionEnvironment<Context>): Promise<OptimizationTransaction> {
    const action = this.actions.get(actionId)
    if (!action) throw new OptimizationActionError('This optimization is not in APX’s supported action allowlist.')
    if (approvedAt == null || !Number.isFinite(approvedAt) || approvedAt <= 0) throw new OptimizationActionError('Explicit user approval is required before applying this optimization.')
    if (!action.supportedPlatforms.includes(environment.platform)) throw new OptimizationActionError('This optimization is not supported on the current platform.')
    const compatibility = action.compatibility(environment.context)
    if (!compatibility.supported) throw new OptimizationActionError(compatibility.reason ?? 'This optimization is not compatible with the current system.')
    if (!environment.canSatisfyPermission(action.permission)) throw new OptimizationActionError(`Required permission is unavailable: ${action.permission}.`)

    const original = await action.readCurrent(environment.context)
    const transaction: OptimizationTransaction = {
      id: environment.createTransactionId?.() ?? `${action.id}:${(environment.now ?? Date.now)()}`,
      actionId: action.id, createdAt: (environment.now ?? Date.now)(), status: 'pending', original,
      proposed, error: null, rollbackError: null,
    }
    await this.store.writePending(transaction)
    if (JSON.stringify(original) === JSON.stringify(proposed)) {
      transaction.status = 'unchanged'
      await this.store.update(transaction)
      return transaction
    }

    try {
      await action.apply(environment.context, proposed)
      if (!await action.verify(environment.context, proposed)) throw new Error('The resulting configuration did not match the approved value.')
      transaction.status = 'verified'
      await this.store.update(transaction)
      return transaction
    } catch (cause) {
      transaction.error = cause instanceof Error ? cause.message : 'The optimization failed.'
      try {
        await action.rollback(environment.context, original)
        if (!await action.verify(environment.context, original)) throw new Error('The original configuration could not be verified after rollback.')
        transaction.status = 'rolled-back'
      } catch (rollbackCause) {
        transaction.rollbackError = rollbackCause instanceof Error ? rollbackCause.message : 'Rollback could not be completed.'
        transaction.status = 'recovery-required'
      }
      await this.store.update(transaction).catch(() => undefined)
      throw new OptimizationActionError(transaction.status === 'rolled-back'
        ? `Optimization failed and the original value was restored: ${transaction.error}`
        : `Optimization and rollback both failed. Manual recovery is required: ${transaction.rollbackError}`, transaction)
    }
  }
}
