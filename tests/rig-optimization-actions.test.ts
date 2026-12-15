import test from 'node:test'
import assert from 'node:assert/strict'
import { OptimizationActionError, OptimizationActionService, type OptimizationActionDefinition, type OptimizationTransaction } from '../src/rig/optimizationActions.ts'

type Context = { value: string; failApply?: boolean; failRollback?: boolean; compatible?: boolean }
function fixture(context: Context = { value: 'balanced' }) {
  const history: OptimizationTransaction[] = []
  const action: OptimizationActionDefinition<Context, string> = {
    id: 'power:existing-plan', title: 'Select an existing power plan', supportedPlatforms: ['win32'], permission: 'current-user',
    risks: ['Power use can change.'], restartRequired: false,
    compatibility: current => ({ supported: current.compatible !== false, reason: 'No compatible power plan was detected.' }),
    readCurrent: async current => current.value,
    apply: async (current, value) => { if (current.failApply) throw new Error('Apply failed'); current.value = value },
    verify: async (current, expected) => current.value === expected,
    rollback: async (current, original) => { if (current.failRollback) throw new Error('Rollback failed'); current.value = original },
  }
  const service = new OptimizationActionService<Context>([action as OptimizationActionDefinition<Context, unknown>], {
    writePending: async transaction => { history.push(structuredClone(transaction)) },
    update: async transaction => { const index = history.findIndex(entry => entry.id === transaction.id); history[index] = structuredClone(transaction) },
  })
  const env = { platform: 'win32', context, canSatisfyPermission: (permission: string) => permission !== 'administrator', now: () => 20,
    createTransactionId: () => 'transaction-1' }
  return { context, service, history, env }
}

test('optimization execution requires an allowlisted action, approval, compatibility and permissions', async () => {
  const { service, env } = fixture()
  await assert.rejects(service.execute('arbitrary:command', 'value', 1, env), OptimizationActionError)
  await assert.rejects(service.execute('power:existing-plan', 'high', null, env), /approval/i)
  await assert.rejects(service.execute('power:existing-plan', 'high', 1, { ...env, platform: 'linux' }), /not supported/i)
  await assert.rejects(service.execute('power:existing-plan', 'high', 1, { ...env, context: { value: 'balanced', compatible: false } }), /compatible/i)
  await assert.rejects(service.execute('power:existing-plan', 'high', 1, { ...env, canSatisfyPermission: () => false }), /permission/i)
  assert.equal(service.list()[0].id, 'power:existing-plan')
})

test('action saves the original before apply and reports only verified success', async () => {
  const { service, env, context, history } = fixture()
  const result = await service.execute('power:existing-plan', 'high', 10, env)
  assert.equal(context.value, 'high')
  assert.equal(history[0].status, 'verified')
  assert.equal(history[0].original, 'balanced')
  assert.equal(result.status, 'verified')
  assert.equal(result.createdAt, 20)
})

test('failed verification triggers rollback and records a verified restoration', async () => {
  const { service, context, history, env } = fixture({ value: 'balanced', failApply: true })
  await assert.rejects(service.execute('power:existing-plan', 'high', 10, env), /original value was restored/i)
  assert.equal(context.value, 'balanced')
  assert.equal(history[0].status, 'rolled-back')
  assert.equal(history[0].error, 'Apply failed')
  assert.equal(history[0].rollbackError, null)
})

test('failed rollback leaves a recovery-required transaction', async () => {
  const { service, context, history, env } = fixture({ value: 'balanced', failApply: true, failRollback: true })
  await assert.rejects(service.execute('power:existing-plan', 'high', 10, env), /Manual recovery is required/i)
  assert.equal(history[0].status, 'recovery-required')
  assert.equal(history[0].rollbackError, 'Rollback failed')
  assert.equal(context.value, 'balanced')
})

test('identical settings are recorded as unchanged without applying', async () => {
  const { service, context, history, env } = fixture()
  const result = await service.execute('power:existing-plan', 'balanced', 10, env)
  assert.equal(result.status, 'unchanged')
  assert.equal(context.value, 'balanced')
  assert.equal(history[0].status, 'unchanged')
})
