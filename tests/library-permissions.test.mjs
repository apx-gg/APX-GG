import test from 'node:test'
import assert from 'node:assert/strict'
import {LaunchPermissions} from '../electron/LaunchPermissions.ts'
import {LaunchSessions} from '../electron/LaunchSessions.ts'
import {rigObservation} from '../electron/LaunchRig.ts'
import {plain,parseActions} from '../src/library/profiles.ts'
import {deferred,policy,decode} from '../src/library/notifications.ts'
import {request} from '../src/library/launch.ts'

const profile=crypto.randomUUID(),options={...plain,monitor:true}
const yes=async()=> 'remember',no=async()=> 'skip'
function fixture(){
 let value=null,now=100000
 const store={load:()=>value,save:text=>{value=text}}
 const open=(device='local')=>new LaunchPermissions(store,device,()=>now)
 return {store,open,advance:()=>now+=31*86400000}
}
test('Permission · no implicit grants and one-time approvals never persist',async()=>{
 const {open}=fixture(),p=open()
 assert.equal(await p.approve('file','Test',plain,profile,yes),false)
 assert.equal(await p.approve('file','Test',options,profile,no),false)
 assert.equal(await p.approve('file','Test',options,profile,async()=> 'once'),true)
 assert.deepEqual(open().entries(),[])
})
test('Permission · exact named scope survives restart and expires',async()=>{
 const {open,advance}=fixture()
 assert.ok(await open().approve('file','Test',options,profile,yes))
 assert.ok(await open().approve('file','Test',options,profile,no))
 advance()
 assert.equal(await open().approve('file','Test',options,profile,no),false)
})
test('Permission · changed executable, device, profile or notification scope requires approval',async()=>{
 const {open}=fixture()
 await open().approve('file','Test',options,profile,yes)
 for(const [device,file,id,actions] of [['other','file',profile,options],['local','new',profile,options],['local','file',crypto.randomUUID(),options],['local','file',profile,{...options,quiet:'dnd:00:1'}]]){
  assert.equal(await open(device).approve(file,'Test',actions,id,no),false)
 }
})
test('Permission · temporary overrides, Studio and untrusted IPC cannot create stored consent',async()=>{
 const {open}=fixture(),p=open()
 for(const [id,actions] of [[undefined,options],[profile,{...options,capture:'Native session'}],[profile,{...options,capture:'Check Studio'}]]){
  assert.equal(await p.approve('file','Test',actions,id,async eligible=>{assert.equal(eligible,false);return 'remember'}),false)
 }
 assert.throws(()=>request({action:'permissions',enabled:true}))
 assert.throws(()=>request({action:'play',named:profile,options,profile:'abc',installation:'install-12345678-12345678',approved:true}))
 assert.deepEqual(p.entries(),[])
})
test('Permission · inspection copies, individual revocation and emergency disable survive restart',async()=>{
 const {open}=fixture(),p=open()
 await p.approve('a','A',options,profile,yes);await p.approve('b','B',options,profile,yes)
 const entries=p.entries()
 entries[0].label='tampered'
 assert.notEqual(p.entries()[0].label,'tampered')
 p.revoke(entries[0].scope)
 assert.equal(open().entries().length,1)
 p.disable()
 assert.equal(open().disabled,true)
 assert.equal(await open().approve('a','A',options,profile,yes),false)
 p.enable()
 assert.deepEqual(open().entries(),[])
})
test('Permission · revoke during a prompt and corrupt records fail closed',async()=>{
 const {store,open}=fixture(),p=open(),decision=Promise.withResolvers()
 const approval=p.approve('a','A',options,profile,()=>decision.promise)
 p.disable();decision.resolve('remember')
 assert.equal(await approval,false)
 store.save('{"entries":[null],"disabled":false}')
 assert.ok(open().disabled)
})
test('Notifications · allowed categories and higher priority events remain protected',()=>{
 const value=policy({mode:'dnd',mask:1,summary:true})
 assert.deepEqual(decode(value),{mode:'dnd',mask:1,summary:true})
 assert.equal(deferred(value,'message','info'),false)
 assert.ok(deferred(value,'sync','info'))
 for(const category of ['call','recording','replay','safety','speaker'])assert.equal(deferred(value,category,'info'),false)
 for(const priority of ['important','critical'])assert.equal(deferred(value,'team',priority),false)
 assert.equal(deferred('true','performance','info'),false)
 assert.throws(()=>parseActions({...options,quiet:'all'}))
})
test('Notifications · shared counters close on manual edits and never overwrite newer decisions',()=>{
 let current='false',count=2
 const sessions=new LaunchSessions({read:()=>current,set:(_,v)=>current=v,count:()=>count,journal(){}})
 const start=()=>{
  const a={state:'Running',requested:null}
  sessions.update(a)
  sessions.activate(a,{...plain,quiet:'social:00:1'})
  return a
 }
 const a=start();count++
 const b=start();count++
 sessions.manual('quiet');current='manual';count++
 sessions.stop(a);sessions.stop(b)
 assert.equal(a.session.deferred,2);assert.equal(b.session.deferred,1)
 assert.equal(current,'manual')
})
test('Rig · unique profile and verified PID required, transaction recovery stays owned by Rig',()=>{
 const activity={profile:'game',state:'Running',started:10,session:{}}
 const row={profileId:'game',startedAt:11,id:'rig1',state:'monitoring',pids:[42],appliedActions:['tx'],restoreStatus:'pending',report:{objective:{target:144},frames:{guard:{total:2}}}}
 for(const rows of [[{...row,pids:[99]}],[row,row],[{...row,profileId:'other'}],[{...row,startedAt:1}]]){
  assert.equal(rigObservation(activity,rows,42),undefined)
 }
 activity.session.rig=rigObservation(activity,[row],42)
 assert.equal(activity.session.rig.target,144)
 assert.equal(activity.session.rig.guard,2)
 assert.equal(activity.session.rig.transactions,1)
 assert.equal(rigObservation(activity,[{...row,id:'other'}],42),undefined)
 assert.equal(rigObservation(activity,[{...row,endedAt:20,restoreStatus:'conflict'}]).restoration,'conflict')
 assert.deepEqual(row.appliedActions,['tx'])
})
