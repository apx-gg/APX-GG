import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('matched CSV comparison calculates paired differences and refuses short captures', async () => {
  const dir = await mkdtemp(path.join(tmpdir(),'boost-csv-'))
  try {
    const a = path.join(dir,'a.csv'), b = path.join(dir,'b.csv')
    const csv = (n,ms) => 'ProcessID,SwapChainAddress,MsBetweenPresents\n' + ('42,A,' + ms + '\n').repeat(n)
    await writeFile(a,csv(1000,20))
    await writeFile(b,csv(2000,10))
    const compare = () => JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','scripts/compare-boost.mjs',a,'42',b,'42'],{stdio:'pipe'}))
    assert.equal(compare().medianPairedDifference.fps,50)
    await writeFile(b,csv(50,10))
    assert.throws(compare,/Insufficient frames/)
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('archived PresentMon control matches independent QPC and both process-tree blocks validate', () => {
  const execute = (...args) => execFileSync(process.execPath,['--experimental-strip-types',...args],{encoding:'utf8',stdio:'pipe'})
  execute('scripts/rig-control-check.mjs')
  const {runs} = JSON.parse(execute('scripts/rig-aggregate.mjs','--control','2','3'))
  assert.equal(runs.length,6)
  assert.ok(runs.every(run=>run.frames===1000 && run.maxMs<350))
  assert.throws(()=>execute('scripts/rig-aggregate.mjs','2','3'),/mismatched or rejected/)
})
