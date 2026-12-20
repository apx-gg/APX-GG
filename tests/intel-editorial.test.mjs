import test from 'node:test'
import assert from 'node:assert/strict'
import {distinct,published,release} from '../src/intel/editorial.ts'
test('editorial identity retains the newest revision and independent same-headline updates',()=>{
 const first={id:'a',title:'Update',revision:1}
 const next={...first,revision:2}
 const other={...first,id:'b'}
 assert.deepEqual(distinct([first,other,next,first]),[next,other])
})
test('dates remain unknown or absolute for unavailable or future publications',()=>{
 assert.equal(published(null),'Date unavailable')
 assert.equal(published('bad'),'Date unavailable')
 assert.equal(published('2026-02-01',0),new Date('2026-02-01').toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}))
})
test('live conclusions require reviewed evidence and cannot override corrections',()=>{
 const a={scope:{status:'confirmed live'}}
 assert.equal(release(a),'Announced')
 assert.equal(release(a,true),'Confirmed live')
 a.scope.correction=true
 assert.equal(release(a,true),'Correction')
 a.scope.reverted=true
 assert.equal(release(a,true),'Reverted')
})
