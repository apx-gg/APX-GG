import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyRigProcess, parseProcessSnapshot } from '../src/rig/processes.ts'

test('process categories are conservative and recognize known APX, browser, communication, recording, OS and security processes', () => {
  assert.equal(classifyRigProcess('APX.exe'), 'apx')
  assert.equal(classifyRigProcess('chrome'), 'browser')
  assert.equal(classifyRigProcess('Discord'), 'communication')
  assert.equal(classifyRigProcess('obs64'), 'recording')
  assert.equal(classifyRigProcess('lsass'), 'operating-system')
  assert.equal(classifyRigProcess('MsMpEng.exe'), 'security')
  assert.equal(classifyRigProcess('unknown-tool'), 'unknown')
})

test('process CPU uses cumulative CPU-time deltas and PID plus start time prevents reuse', () => {
  const first = parseProcessSnapshot(JSON.stringify([{ pid: 10, name: 'game', startedAt: 'a', cpuSeconds: 2, workingSetBytes: 1024 }]), new Map(), 1000, 4)
  assert.equal(first.processes[0].cpuPercent, null)
  const next = parseProcessSnapshot(JSON.stringify([{ pid: 10, name: 'game', startedAt: 'a', cpuSeconds: 3, workingSetBytes: 2048 }]), first.next, 2000, 4)
  assert.equal(next.processes[0].cpuPercent, 25)
  const reused = parseProcessSnapshot(JSON.stringify([{ pid: 10, name: 'game', startedAt: 'b', cpuSeconds: 90 }]), next.next, 3000, 4)
  assert.equal(reused.processes[0].cpuPercent, null)
})

test('terminated processes disappear and invalid/inaccessible metrics remain unavailable', () => {
  const previous = new Map([['1:a', { cpuSeconds: 1, sampledAt: 1 }]])
  const ended = parseProcessSnapshot('[]', previous, 1000, 8)
  assert.equal(ended.processes.length, 0)
  const inaccessible = parseProcessSnapshot(JSON.stringify([{ pid: 2, name: 'locked', startedAt: null, cpuSeconds: null, privateBytes: null, inaccessible: true }]), new Map(), 1000, null)
  assert.equal(inaccessible.processes[0].cpuPercent, null)
  assert.equal(inaccessible.processes[0].privateBytes, null)
  assert.equal(inaccessible.processes[0].inaccessible, true)
  assert.equal(parseProcessSnapshot('bad json', new Map(), 1000, 8).processes.length, 0)
})
