import test from 'node:test'
import assert from 'node:assert/strict'
import {additions,classify,permitted,titleId,needsReview} from '../src/library/discovery.ts'
import {DEFAULT_RIG_GAME_DISCOVERY as defaults} from '../src/rig/gameDiscoverySettings.ts'
import {matchRunningGameProfiles} from '../src/rig/gameBoost.ts'
import {detectRunningRigGames,validateRigGameProfilesPatch} from '../src/rig/gameProfiles.ts'
import type {InstalledRigGame} from '../src/rig/installedGames.ts'

function aim(root='C:\\Games\\Aim Lab'):InstalledRigGame{
 return {id:'steam-714010',installationId:'one',name:'Aimlabs',installPath:root,installVerified:true,confidence:'verified',source:'launcher-manifest',launcher:'steam',launchers:[{launcher:'steam',id:'714010'}],requiresConfirmation:true,
 executableCandidates:[{name:'AimLab_tb',path:root+'\\AimLab_tb.exe',certainty:'user-review'}]}
}
test('automatic discovery makes one review-free profile without grants',()=>{
 const a=aim(),profiles=validateRigGameProfilesPatch(additions([a,a],[],{}))
 assert.equal(profiles.length,1)
 assert.equal(needsReview(a,profiles),false)
 assert.equal(needsReview(aim("D:/Elsewhere"),profiles),true)
 assert.equal(profiles[0].libraryGameId,titleId(a))
 assert.equal(profiles[0].autoBoostApproved,false)
 assert.equal(profiles[0].allowPlan,false)
 assert.deepEqual(additions([a],profiles,{}),profiles)
})
test('external activity must match the discovered installation path',()=>{
 const profiles=validateRigGameProfilesPatch(additions([aim()],[],{}))
 for(const path of [null,'D:/Other/AimLab_tb.exe',profiles[0].primaryExecutablePath]){
  const process={pid:42,name:'AimLab_tb',executablePath:path} as import('../src/rig/processes.ts').RigProcessInfo
  const expected=path===profiles[0].primaryExecutablePath
  assert.equal(matchRunningGameProfiles(profiles,[process]).matches.size,Number(expected))
  assert.equal(detectRunningRigGames(profiles,[process])[0].running,expected)
 }
})
test('safe relocation preserves title identity but changes launch scope',()=>{
 const [p]=validateRigGameProfilesPatch(additions([aim()],[],{}))
 const g=aim('D:\\Games\\Aim Lab')
 const missing={[p.id]:false}
 const [next]=additions([g],[p],missing)
 assert.notEqual(next.id,p.id)
 assert.equal(next.libraryGameId,p.libraryGameId)
 assert.equal(next.primaryExecutablePath,g.executableCandidates[0].path)
 for(const old of [{...p,autoBoostApproved:true},{...p,name:'Personal title'},{...p,id:'manual-test'}]){
  assert.deepEqual(additions([g],[old],{[old.id]:false}),[old])
 }
 assert.deepEqual(additions([g],[p],{}),[p])
})
test('missing files, ambiguous executables and helpers never auto-register',()=>{
 const g=aim()
 for(const bad of [{...g,installVerified:false},{...g,executableCandidates:[]},{...g,executableCandidates:g.executableCandidates.concat(g.executableCandidates)},{...g,executableCandidates:[{...g.executableCandidates[0],name:'UnityCrashHandler64'}]},aim('C:\\Games\\..\\Windows')]){
  assert.equal(classify(bad),'review')
  assert.deepEqual(additions([bad],[],{}),[])
 }
})
test('known title without a safe launch path is listed without a grant',()=>{
 const g={...aim(),id:'steam-730',name:'Counter-Strike 2',launchers:[{launcher:'steam',id:'730'}],executableCandidates:[]}
 assert.equal(classify(g),'listing')
 assert.equal(titleId(g),'cs2')
 assert.deepEqual(additions([g],[],{}),[])
})
test('provider, path and ignored identities control discovery',()=>{
 const g=aim()
 assert.equal(permitted(g,defaults),true)
 for(const patch of [{enabledLaunchers:[]},{excludedDirectories:['c:\\GAMES\\']},{ignoredGameIds:['one']},{ignoredGameIds:['steam-714010']},{ignoredGameIds:['AimLab_tb.exe']}]){
  assert.equal(permitted(g,{...defaults,...patch}),false)
 }
 assert.equal(permitted(g,{...defaults,excludedDirectories:['C:\\Game']}),true)
})
