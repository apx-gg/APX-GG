import test from 'node:test'
import assert from 'node:assert/strict'
import {plain,saveProfile,removeProfile,resolve,sequence,keys,readBook} from '../src/library/profiles.ts'
import {request} from '../src/library/launch.ts'
import {LaunchSessions} from '../electron/LaunchSessions.ts'
import {LaunchCapture} from '../electron/LaunchCapture.ts'

const base={defaults:{...plain,quiet:true},items:[],preferred:''}
const item={id:'',name:'Solo',base:'Custom',changes:{monitor:true}}
const plan={...plain,mode:'Gaming Priority',quiet:true,monitor:true}
test('Profiles · inheritance, temporary override, preview, duplicate, rename, remove and reset preference',()=>{
 const b=saveProfile(base,item),p=b.items[0]
 assert.equal(resolve(b,p).quiet,true)
 assert.equal(resolve(b,p,{quiet:false}).quiet,false)
 assert.equal(sequence(resolve(b,p)).length,2)
 assert.deepEqual(resolve(b,{...item,changes:{},base:'Play Only'}),plain)
 const copy=saveProfile(b,{...p,name:'Other'},true)
 assert.notEqual(copy.preferred,p.id)
 const renamed=saveProfile(copy,{...p,name:'Renamed'})
 assert.equal(renamed.items.length,2)
 assert.equal(removeProfile(renamed,p.id).preferred,'')
 assert.throws(()=>saveProfile(base,p))
})
test('Profiles · local account and canonical title separation',()=>{
 const map=new Map([[keys('a','cs2').game,JSON.stringify(saveProfile(base,item))]])
 const store={getItem:k=>map.get(k)}
 assert.equal(readBook(store,'a','cs2').items.length,1)
 assert.equal(readBook(store,'b','cs2').items.length,0)
 assert.equal(readBook(store,'a','other').items.length,0)
})
test('Profiles · strict IPC rejects arbitrary capture, optimization and permission payloads',()=>{
 const cmd={action:'play',profile:'abc',installation:'install-12345678-01234567'}
 for(const extra of [{file:'game'},{grant:true},{capture:'path'},{mode:'overclock'},{transaction:'external'},{monitor:1},{quiet:'true'}])
  assert.throws(()=>request({...cmd,options:{...plan,...extra}}))
 assert.deepEqual(request({...cmd,options:plan}).options,plan)
})
function setup(extra={}){
 const current={monitor:'false',quiet:'false',mode:'Unchanged'},log=[]
 const service=new LaunchSessions({read:k=>current[k],set:(k,v)=>{current[k]=v;log.push(k)},journal:()=>log.push('persist'),...extra})
 function launch(options=plan){
  const a={state:'Validating'}
  service.update(a)
  a.session.stage='Awaiting confirmation'
  service.authorize(a,options)
  for(const state of ['Launch requested','Awaiting game','Running']){a.state=state;service.update(a)}
  return a
 }
 return {service,current,launch,log}
}
test('Sessions · external or already running is observe only and repeated events do not reapply',()=>{
 const {service,log,launch}=setup()
 for(const state of ['Running','Already running'])service.update({state})
 assert.deepEqual(log,[])
 const a=launch()
 assert.equal(log[0],'persist')
 const before=log.length
 service.update(a)
 assert.equal(log.length,before)
})
test('Sessions · shared ownership, conflict, manual change and cleanup',()=>{
 const {service,current,launch}=setup()
 const a=launch(),b=launch(),c=launch({...plan,mode:'Balanced'})
 assert.equal(c.session.stage,'Degraded session')
 service.manual('quiet')
 assert.equal(current.quiet,'false')
 assert.equal(a.session.changes.find(x=>x.key==='quiet').outcome,'manual override')
 for(const row of [a,b,c]){
  assert.equal(current.monitor,'true')
  row.state='Exited';service.update(row)
  assert.equal(row.session.stage,'Completed')
 }
 assert.deepEqual(current,{monitor:'false',quiet:'false',mode:'Unchanged'})
})
test('Sessions · journal failure prevents effects, optional failures allow gameplay',()=>{
 const {launch,log}=setup({journal(){throw Error()}})
 const a=launch()
 assert.deepEqual(log,[])
 assert.equal(a.session.stage,'Degraded session')
 assert.equal(a.state,'Running')
})
test('Sessions · failed release requires verification and can retry',()=>{
 let value='false',fail=true
 const {service,launch}=setup({read:()=>value,set:(_,v)=>{if(v==='true'||!fail)value=v}})
 const a=launch({...plain,monitor:true})
 a.state='Exited';service.update(a)
 assert.equal(a.session.stage,'Recovery required')
 fail=false;service.stop(a)
 assert.equal(a.session.stage,'Completed')
 assert.equal(value,'false')
})
test('Studio · owned replay and recording finalize once, manual replacement untouched',async()=>{
 const a={state:'Running',session:{issues:[]}},media=new LaunchCapture()
 let current='owned',stops=0
 const end=Promise.withResolvers()
 const task=media.begin(a,true,async r=>{
  r.reserve(current,true);r.started()
  return {id:'owned',completed:end.promise,stop:async()=>{if(current==='owned')stops++}}
 },()=>true,()=>{},()=>{})
 await Promise.resolve()
 assert.equal(a.session.capture.replay,true)
 assert.equal(a.session.capture.status,'Recording')
 media.finish(a);media.finish(a)
 assert.equal(stops,1)
 assert.equal(a.session.capture.status,'Finalizing')
 current='manual';end.resolve({interrupted:false});await task
 media.finish(a)
 assert.equal(stops,1)
 assert.equal(a.session.capture.status,'Finalized')
})
test('Studio · exit during approval cancels start and unowned capture cannot be stopped',async()=>{
 const a={state:'Running',session:{issues:[]}},media=new LaunchCapture()
 const answer=Promise.withResolvers()
 let starts=0
 const task=media.begin(a,true,async r=>{
  await answer.promise;r.reserve('late',false);starts++
 },()=>true,()=>{},()=>{})
 media.finish(a);answer.resolve();await task
 assert.equal(starts,0)
 assert.equal(a.session.capture.status,'Unavailable')
})
test('Studio · failed storage or initialization leaves game running and does not claim ownership',async()=>{
 const a={state:'Running',session:{issues:[]}}
 await new LaunchCapture().begin(a,true,async()=>{throw Error('storage')},()=>true,()=>{},()=>{})
 assert.equal(a.session.stage,'Degraded session')
 assert.equal(a.session.capture.id,undefined)
 assert.equal(a.state,'Running')
})
test('Studio · never stop a replacement capture or use a restored ID as authority',async()=>{
 const a={state:'Running',session:{issues:[]}},media=new LaunchCapture()
 const end=Promise.withResolvers()
 let stops=0
 const task=media.begin(a,true,async r=>{
  r.reserve('approved',false)
  return {id:'manual',completed:end.promise,stop:async()=>{stops++}}
 },()=>true,()=>{},()=>{})
 await task
 media.finish(a)
 assert.equal(stops,0)
 assert.equal(a.session.stage,'Recovery required')
})
test('Studio · reject starts with unavailable journal before invoking the worker',async()=>{
 const a={state:'Running',session:{issues:[]}}
 let launched=false
 await new LaunchCapture().begin(a,true,async r=>{
  r.reserve('prepared',false)
  launched=true
 },()=>true,()=>{throw Error('disk full')},()=>{})
 assert.equal(launched,false)
 assert.equal(a.state,'Running')
})
test('Studio · preserve finalizing state during repeated restoration, quit waits on completion',async()=>{
 const a={state:'Running',session:{issues:[]}},media=new LaunchCapture()
 const end=Promise.withResolvers()
 const task=media.begin(a,true,async r=>{
  r.reserve('owned',false)
  return {id:'owned',completed:end.promise,stop:async()=>end.promise}
 },()=>true,()=>{},()=>{})
 await Promise.resolve()
 media.finish(a);a.state='Exited';media.finish(a)
 let drained=false
 const quit=media.drain().then(()=>drained=true)
 await Promise.resolve()
 assert.equal(drained,false)
 assert.equal(a.session.stage,'Finalizing')
 end.resolve({interrupted:false});await Promise.all([task,quit])
 assert.equal(a.session.stage,'Completed')
 assert.equal(drained,true)
})
