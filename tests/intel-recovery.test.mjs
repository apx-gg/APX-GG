import test from 'node:test'
import assert from 'node:assert/strict'
import {issues,blocked,reusable} from '../src/intel/recovery.ts'
test('Intel troubleshooting never echoes response details',()=>{
 const faults=issues({intel_games:{error:{code:'PGRST205',message:'private'},status:404},staff:{error:{code:'private data'}},intel_sources:{error:null}})
 assert.deepEqual(faults,['intel_games 404 PGRST205','staff 0'])
})
test('Intel dependencies are scoped by destination',()=>{
 for(const tab of ['All Intel','Game News','Patch Notes','Saved']){
  assert.equal(blocked(tab,['intel_profiles 404']),false)
  assert.equal(blocked(tab,['intel_sources 404']),true)
 }
 for(const tab of ['Meta Watch','Competitive','Ask Intel']){
  assert.equal(blocked(tab,['intel_sources 404']),false)
  assert.equal(blocked(tab,['intel_preferences 403']),true)
 }
 assert.equal(blocked('For You',['intel_profiles 404']),true)
 assert.equal(blocked('Settings',['intel_sources 404']),false)
 assert.equal(blocked('Administration',['staff 403']),true)
})
test('Only recent public feed snapshots survive transient failures',()=>{
 for(const code of [401,403,404,429])assert.equal(reusable(code,100,'All Intel'),false)
 assert.equal(reusable(503,299999,'Game News'),true)
 assert.equal(reusable(0,100,'Patch Notes'),true)
 assert.equal(reusable(0,300000,'All Intel'),false)
 assert.equal(reusable(0,1,'Saved'),false)
})
