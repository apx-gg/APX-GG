import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyRigStartupEntry, mergeManagedStartupEntries } from '../src/rig/startup.ts'

test('startup manager allows only recognized optional per-user applications', () => {
  const discord = classifyRigStartupEntry({ name: 'Discord', command: '"C:\\Users\\me\\Discord.exe"', publisher: 'Discord Inc.' })
  assert.equal(discord.category, 'communication')
  assert.equal(discord.canChange, true)
  assert.equal(discord.location, 'Current user Run key')
  assert.equal(discord.executableAvailable, null)
})

test('unknown, security, anti-cheat and driver startup entries are protected', () => {
  for (const name of ['Unknown Helper', 'Windows Defender', 'Riot Vanguard', 'Audio Driver']) {
    const entry = classifyRigStartupEntry({ name, command: `${name}.exe` })
    assert.equal(entry.canChange, false)
    assert.ok(entry.category === 'protected' || entry.category === 'unknown')
  }
})

test('disabled APX-managed entries are listed without replacing active registry entries', () => {
  const active = classifyRigStartupEntry({ name: 'Discord', command: 'discord.exe' })
  const merged = mergeManagedStartupEntries([active], [{ name: 'Discord', command: 'old.exe' }, { name: 'Steam', command: 'steam.exe' }])
  assert.equal(merged.length, 2)
  assert.equal(merged.find(entry => entry.name === 'Discord')?.enabled, true)
  assert.equal(merged.find(entry => entry.name === 'Steam')?.enabled, false)
})
