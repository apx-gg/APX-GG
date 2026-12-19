import {devicePermissions,manage} from './LaunchPermissionDialog.ts'
import {GameLaunch} from './GameLaunch.ts'
import {gamePath,validateGame,invokeGame,same,LaunchError,steamClient} from './gameAdapters.ts'
import {writeFileSync,renameSync} from 'node:fs'
import {directSteamPlay} from '../src/library/launch.ts'
import {sequence} from '../src/library/profiles.ts'
import {profiles as resourceModes} from '../src/rig/resources.ts'
import {readRigArtwork} from './studio/RigArtwork.ts'
import {RigDrivers} from './studio/RigDrivers.ts'
import {eligibleMemory} from '../src/rig/drivers.ts'
import {RigReceipts,type ReceiptCommand} from './studio/RigReceipts.js'
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, screen, shell } from 'electron'
import { UpdateService } from './UpdateService.js'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { access, lstat, realpath, mkdtemp, readFile, rmdir, statfs, unlink, writeFile } from 'node:fs/promises'
import { OverlayManager } from './OverlayManager.js'
import { ScreenCaptureManager } from './capture/ScreenCaptureManager.js'
import { StudioManager } from './studio/StudioManager.js'
import { StudioNativeRecording } from './studio/StudioNativeRecording.js'
import { RigProcessMonitor } from './studio/RigProcessMonitor.js'
import { RigGameDiscovery } from './studio/RigGameDiscovery.js'
import { RigLab,labContext } from './studio/RigLab.js'
import { RigGameBoostService } from './studio/RigGameBoostService.js'
import { RigOptimizationService } from './studio/RigOptimizationService.js'
import {RigAdaptiveService} from './studio/RigAdaptiveService.ts'
import { runRigStorageBenchmark, type RigStorageBenchmarkResult } from './studio/RigStorageBenchmark.js'
import { findLegacyVideoSource, isRegisteredStudioMedia, pendingStudioExportMedia, registerStudioLocalMedia, rememberLegacyVideoSource, verifiedOfflineSource } from './studio/StudioLocalMedia.js'
import { createStudioExportFile, planStudioExport } from './studio/StudioExportFile.js'
import { chooseOfflineEncoder, editedOfflineArguments, finalizeLegacyMp4, inspectOfflineAudio, inspectOfflineSource, offlineArguments, offlineToolPaths, probeEditedAcceleration, renderOffline, verifyOfflineMp4 } from './studio/StudioOfflineRender.js'
import { offlineFrameCount, type OfflineExportPlan } from '../src/studio/offlineExportPlan.ts'
import { registerAppProtocol } from './protocol.js'
import { configurePermissions, isTrustedAppUrl } from './permissions.js'
import { installExternalLinkHandling } from './external-links.js'
import { createSplashHtml } from './splash.js'
import { overlayPreviewSamples, type OverlayAction, type OverlayLayoutDraft, type OverlayPreviewSample, type OverlaySettingsPatch } from '../src/overlay/types.js'
import { highlightConfirmationKey, mediaTimestamp, type OverlayEvent } from '../src/overlay/events.js'
import { inspectStudioAudioStreams, readStudioWaveform } from './studio/StudioWaveform.js'
import { studioBackgroundPolicy } from '../src/studio/recordingProfile.js'

import {powerMonitor} from 'electron'
import {freemem,totalmem} from 'node:os'
import {join as resourcePath} from 'node:path'
import {Coordinator,modules,preferences,type Module,type Locks} from '../src/rig/resources.ts'
import {readRecoverableJson as readResources,writeRecoverableJson as writeResources} from './studio/studioConfigFile.ts'
if(!app.requestSingleInstanceLock())process.exit(0)
import {readFileSync as readResourceStartup} from 'node:fs'
const preferencePath=resourcePath(app.getPath('userData'),'resource-preferences.json')
try{
 if(!preferences(JSON.parse(readResourceStartup(preferencePath,'utf8'))).acceleration)app.disableHardwareAcceleration()
}catch{/* First launch or unreadable file. Use the default. */}
const here = __dirname
const developmentUrl = process.env.APX_ELECTRON_DEV_SERVER_URL

registerAppProtocol(developmentUrl)

let mainWindow: BrowserWindow | null = null
app.on('second-instance',()=>{
 if(mainWindow&&!mainWindow.isDestroyed()){
  if(mainWindow.isMinimized())mainWindow.restore()
  mainWindow.showInactive()
  mainWindow.focus()
 }
})
let splashWindow: BrowserWindow | null = null
const overlayManager = new OverlayManager(here, developmentUrl)
const screenCaptureManager = new ScreenCaptureManager(() => mainWindow, (url) => isTrustedAppUrl(url, developmentUrl))
const studioManager = new StudioManager(() => mainWindow)
const studioNativeRecording = new StudioNativeRecording()
const rigProcessMonitor = new RigProcessMonitor()
import {additions,permitted,excluded,classify as classifyDiscovery} from '../src/library/discovery.ts'
const rigGameDiscovery = new RigGameDiscovery()
const launchLog=path.join(app.getPath('userData'),'library-activity-v1.json')
function journal(history:import('../src/library/launch.ts').Activity[]){
 const tmp=launchLog+'.'+crypto.randomUUID()
 const data=JSON.stringify(history)
 if(Buffer.byteLength(data)>500000)throw Error('Activity log full')
 writeFileSync(tmp,data,{mode:0o600,flag:'wx',flush:true})
 renameSync(tmp,launchLog)
}
async function steamHandler(){
 try{return (await app.getApplicationInfoForProtocol('steam://')).path}
 catch{throw new LaunchError('Steam handler missing. Install or repair Steam.')}
}
let launchPermissions:ReturnType<typeof devicePermissions>
import {GamingHistory} from './GamingHistory.ts'
const gamingHistory=new GamingHistory(path.join(app.getPath('userData'),'gaming-history-v1.json'),id=>{
 if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed())mainWindow.webContents.send('library:history-changed',id)
})
const launchService=new GameLaunch({
 rig:():import('../src/rig/gameBoost.ts').RigGameSession[]=>rigGameBoost.snapshot().sessions,
 disabled:()=>!launchPermissions||launchPermissions.disabled,
 revision:()=>launchPermissions?.revision,
 manage:async stop=>{if(mainWindow)await manage(mainWindow,launchPermissions,stop)},
 approve:async(p,plan,options,named)=>{
  const win=mainWindow
  if(!win?.isFocused())return false
  return launchPermissions.approve([p,plan],p.name+' · '+p.primaryExecutablePath,options,named,async eligible=>{
   const result=await dialog.showMessageBox(win,{message:'Allow these actions after game detection?',
    detail:[p.primaryExecutablePath,...sequence(options),'Active until exit or observation loss. Recording requires separate approval.'].join('\n'),
    buttons:['Play without automation','Allow once'],defaultId:0,cancelId:0,
    ...eligible&&{checkboxLabel:'Remember this exact scope for 30 days on this Windows device',checkboxChecked:false}})
   return result.response!==1?'skip':result.checkboxChecked?'remember':'once'
  })
 },
 monitor:rigProcessMonitor,now:Date.now,
 visible:()=>!!mainWindow?.isFocused()&&!mainWindow.isMinimized(),
 validate:p=>validateGame(p,async()=>{
  const settings=await studioManager.deviceSettings()
  if(!settings.rigGameDiscovery.enabledLaunchers.includes('steam'))throw new LaunchError('Enable Steam discovery in My Rig before launching.')
  return (await rigGameDiscovery.quickScan(process.platform,process.env,['steam'])).games
 },steamHandler),
 openSteam:async()=>{
  const win=mainWindow
  if(!win?.isFocused())return
  const answer=await dialog.showMessageBox(win,{message:'Open the Steam client without launching a game?',buttons:['Cancel','Open Steam'],defaultId:0,cancelId:0})
  if(answer.response!==1)return
  const file=await steamHandler()
  await steamClient(file)
  if(!win.isDestroyed()&&win.isFocused())await invokeGame({file,hash:'',uri:null})
 },
 controls:{
  capture:async(request,record)=>{
   const win=mainWindow
   const [state,settings]=await Promise.all([studioNativeRecording.snapshot(false),studioManager.deviceSettings()])
   const directory=settings.recordingsDirectory
   const replay=settings.capturePreference==='both'
   const blocked=()=>!request.valid()||!win||win.isDestroyed()||studioNativeRecording.calibrating||
    !!compatibility||overlayManager.isRecording||recovery||tuning.pending||rigLab.busy||rigStorageBenchmark
   if(!win||blocked()||state.phase!=='idle'||!state.available||!state.sourceId||!directory||
      settings.recordingBackend!=='native'||(!replay&&settings.capturePreference!=='full-session'))throw Error('Studio unavailable')
   const disk=await statfs(directory)
   if(disk.bavail*disk.bsize<128*1024**2||blocked())throw Error('Studio storage unavailable')
   if(!record)return null
   const answer=await dialog.showMessageBox(win,{
    type:'question',message:'Record this selected Studio source now?',
    detail:[state.sourceLabel,state.sourceId,'Audio: '+settings.nativeAudio,'Destination: '+directory,
     replay?'Full recording with replay':'Full recording only',
     'This source may include other apps. Capture stops on game exit, observation loss or manual stop.'].join('\n'),
    buttons:['Skip recording','Record once'],defaultId:0,cancelId:0
   })
   if(answer.response!==1||blocked()||JSON.stringify(await studioManager.deviceSettings())!==JSON.stringify(settings))throw Error('Capture cancelled or settings changed')
   return studioNativeRecording.startForLaunch(win,{
    audio:settings.nativeAudio,inputDevice:settings.nativeInputDevice,outputDevice:settings.nativeOutputDevice,
    directory,remux:settings.nativeRemux,useConfiguredFolder:true,replaySeconds:replay?settings.replayDurationSeconds:undefined
   },{...request,valid:()=>!blocked(),reserve:(id,buffer)=>{
    if(blocked())throw Error('Session changed')
    request.reserve(id,buffer)
   }},state.sourceId)
  },
  journal,
  count:()=>overlayManager.deferredCount,
  read:key=>key==='mode'?resources.sessionMode??'Unchanged':String(key==='monitor'?studioManager.monitoring('Launch session'):overlayManager.sessionQuiet),
  set:(key,value)=>{
   if(key==='monitor')studioManager.monitor('Launch session',value==='true')
   if(key==='quiet')overlayManager.sessionQuiet=value
   if(key==='mode'){
    const mode=resourceModes.find(x=>x===value)
    if(mode==='Battery Saver'&&!powerMonitor.isOnBatteryPower())throw Error('Battery required')
    resources.sessionMode=mode
    const result=evaluateResources(true)
    if(mode&&result.policy.profile!==mode)throw Error('Mode unavailable')
   }
  }
 },
 confirmSession:async(p,action,options)=>{
  const win=mainWindow
  if(!win?.isFocused())return false
  const release=action==='release'
  const result=await dialog.showMessageBox(win,{buttons:['Cancel',release?'Restore':'Allow once'],defaultId:0,cancelId:0,
   message:release?'Release session overrides and finalize its owned recording?':'Allow actions for this running game until exit or observation loss?',
   detail:[p.primaryExecutablePath,...options?sequence(options):[]].join('\n')})
  return result.response===1
 },
 confirm:async(p,plan,options)=>{
  const win=mainWindow
  if(!win||!win.isFocused())return false
  if(directSteamPlay(p,options,plan.uri))return true
  if(!plan.uri){
   const pick=await dialog.showOpenDialog(win,{title:'Confirm standalone game file · select the registered executable again',defaultPath:path.dirname(plan.file),properties:['openFile'],filters:[{name:'Game executable',extensions:['exe']}]})
   if(pick.canceled)return false
   if(!same(pick.filePaths[0]??'',plan.file))throw new LaunchError('Selected file differs from registration. Update the profile in My Rig.')
  }
  if(win.isDestroyed())return false
  const result=await dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Play'],defaultId:0,cancelId:0,
   message:plan.uri?'Request game startup through Steam?':'Start this trusted standalone executable?',
   detail:'Requested actions after process confirmation: '+(sequence(options).join(', ')||'No automation')+'\nProtected workloads: '+(protectedWorkloads().join(', ')||'none reported')+'\n'+(plan.uri?plan.uri+'\n'+p.primaryExecutablePath+'\nSteam controls updates, sign-in and ownership.':plan.file+'\nSHA-256 '+plan.hash+'\nOnly confirm a standalone game you trust. No arguments will be supplied.')})
  return result.response===1
 },
 invoke:invokeGame,
 publish:history=>{
  try{gamingHistory.observe(history,launchService.registered())}catch{console.warn('Session history unavailable')}
  if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isDestroyed())mainWindow.webContents.send('library:activity',history)
  try{journal(history)}catch{console.warn('Library activity could not be saved.')}
 }
})
overlayManager.onPolicyChange=()=>launchService.manual('quiet')
const rigOptimizationService = new RigOptimizationService(app.getPath('userData'), () => studioManager.scanSystemConfiguration(), process.platform)
import {RigCenter} from './studio/RigCenter.ts'
import {RigTuning} from './studio/RigTuning.ts'
const tuning=new RigTuning(app.getPath('userData'))
import {RigStability} from './studio/RigStability.ts'
import {fingerprint as tuningFingerprint} from './studio/RigTuning.ts'
import {compatible as tuningCompatible} from '../src/rig/tuning.ts'
import {duration as stabilityDuration,mib} from '../src/rig/stability.ts'
import {createHash} from 'node:crypto'
import {planPolicies} from './studio/RigPolicy.ts'
const rigReceipts=new RigReceipts(app.getPath('userData'))
function centerBlocked():boolean{
 return !!(tuning.pending||rigOptimizationService.changingPower||rigLab.busy||rigGameBoost.busy||rigStorageBenchmark||protectedWorkloads().length||overlayManager.foregroundGame||
   rigGameBoost.snapshot().sessions.some(s=>!s.endedAt))
}
const center:RigCenter=new RigCenter(app.getPath('userData'),{
 audit:()=>studioManager.scanSystemConfiguration(),profiles:()=>studioManager.getRigGameProfiles(),
 processes:()=>{const s=rigProcessMonitor.snapshot();return s.available&&!s.stale?s.processes:[]},
 blocked:()=>stability.busy||centerBlocked(),receipts:entries=>rigReceipts.center(entries),
 approve:async(detail,timed)=>{
  if(!mainWindow||mainWindow.isDestroyed())return false
  const result=await dialog.showMessageBox(mainWindow,{type:'warning',message:'Optimization Center',detail,
    buttons:['Cancel',timed?'Keep':'Approve'],defaultId:0,cancelId:0,signal:timed?AbortSignal.timeout(13000):undefined})
  return result.response===1
 }
})
rigOptimizationService.guardPlan=async(from,to,t)=>{
 await center.guard(from,to,t)
 if(t&&protectedWorkloads().length)throw Error('Protected workloads active.')
}
const adaptive:RigAdaptiveService=new RigAdaptiveService({
  workloads:protectedWorkloads,occupied:()=>stability.busy||tuning.pending||rigLab.busy||center.busy,
  pending:async()=> (await rigOptimizationService.listHistory()).some(t=>t.status==='pending'||t.status==='recovery-required'),
  context:(p,pid)=>currentContext(studioManager,p,0,0,pid),
  runs:()=>rigLab.evidenceRuns().filter(r=>r.at>drivers.cutoff),memory:driverMemory
})
const rigGameBoost = new RigGameBoostService(app.getPath('userData'), rigProcessMonitor, {
  engine:adaptive,
  receipts:sessions=>{rigReceipts.sessions(sessions);launchService.rigChanged(sessions)},
  workloads:protectedWorkloads,
  notifyGuard:body=>{if(Notification.isSupported())new Notification({title:'APX Frame Guard',body,silent:true}).show()},
  labBusy: ():boolean => stability.busy||tuning.pending||rigLab.busy||center.busy,
  sample: active => {activeGameplay=active;if(active)rigStorageBenchmark?.abort();return studioManager.sampleBoost(active)},
  history: () => rigOptimizationService.listHistory(),
  apply:(proposal,id,allowed,verifying)=>rigOptimizationService.switchPowerPlan(proposal.plan,Date.now(),proposal.original,id,{allowed,verifying}),
  restorePowerPlan: (transactionId, approvedAt) => rigOptimizationService.restorePowerPlan(transactionId, approvedAt),
})
async function currentContext(...args:Parameters<typeof labContext>){
  const context=await labContext(...args)
  const trials=await center.certify(context.plans,context.config.source,context.config.original)
  if(trials.length)context.config.processorTrials=trials
  context.config.workloads=protectedWorkloads()
  if(drivers.cutoff)context.config.driverEpoch=drivers.cutoff
  return context
}
const rigLab = new RigLab(app.getPath('userData'),studioManager,rigGameBoost,rigOptimizationService,currentContext)
rigLab.receipts=runs=>rigReceipts.benchmarks(runs)
function protectedWorkloads() {
  const active: import('../src/updates/types.js').UpdateWorkload[] = []
  if (studioNativeRecording.isFinalizing) active.push('Recording finalization')
  else if (studioNativeRecording.activeCapture || overlayManager.isRecording) active.push('Studio recording')
  if (studioNativeRecording.activeReplay) active.push('Replay capture')
  if (studioExport || startingExport || offlineController) active.push('Studio export')
  if (overlayManager.isVoiceActive) active.push('Voice call')
  return active
}
let compatibility=''
let editorVisible=false
let activeGameplay=false
const resources=new Coordinator()
const resourceFile=preferencePath
let route:Module='Core'
let recovery=true
let observing=false
let rigView=false
let previousPolicy=''
let ticker:ReturnType<typeof setInterval>|undefined
let writing=false
function evaluateResources(force=false){
 const win=mainWindow&&!mainWindow.isDestroyed()?mainWindow:null
 const game=!!overlayManager.foregroundGame||activeGameplay
 const locks:Locks={Authentication:['session management'],Notifications:['essential delivery']}
 if(recovery||tuning.pending||tuning.unavailable)locks.Recovery=[recovery?'startup or shutdown reconciliation':'hardware tuning review']
 if(overlayManager.isVoiceActive)locks.Voice=['call, audio and any shared screen']
 if(studioNativeRecording.activeReplay)locks.Replay=['rolling capture']
 const media=protectedWorkloads().filter(v=>v!=='Voice call'&&v!=='Replay capture')
 if(media.length||compatibility)locks.Studio=[...media,...(compatibility?[compatibility]:[])]
 if(rigLab.busy||rigGameBoost.busy||rigOptimizationService.changingPower||center.busy)locks.Optimization=['transaction and restoration']
 if(stability.busy)locks.Telemetry=['Stability Lab safety monitoring']
 else if(game||rigLab.busy)locks.Telemetry=['gameplay and Lab monitoring']
 const s=studioManager.latestResource()
 const fresh=s&&Date.now()-s.at<=5000?s:undefined
 const report=resources.evaluate({locks,game,observing:observing||rigView,discovering:rigGameDiscovery.scanning,route:route==='Studio'&&editorVisible?'Editor':route,visible:!!win?.isVisible(),focused:!!win?.isFocused(),
  minimized:!!win?.isMinimized(),battery:powerMonitor.isOnBatteryPower(),cpu:fresh?.cpuPercent,gpu:fresh?.gpuPercent,
  ram:100*(1-freemem()/totalmem())},Date.now(),force)
 const key=JSON.stringify(report.policy)
 if(win&&!win.webContents.isDestroyed()&&key!==previousPolicy){
  previousPolicy=key;win.webContents.send('resource:policy',report.policy)
 }
 return report
}
studioManager.policy=()=>evaluateResources()
function releaseViews(){
 void stability.interrupt()
 rigGameDiscovery.cancelDeepScan()
 observing=false;rigView=false
 studioManager.monitor('Resources',false)
 studioManager.setRigMonitoringActive(false)
 rigProcessMonitor.setActive(false,'rig-ui')
 compatibility='';editorVisible=false;route='Core';previousPolicy=''
}
function registerResources(){
 const requireMain=(e:Electron.IpcMainInvokeEvent)=>{if(!isMainRenderer(e))throw Error('Untrusted resource sender')}
 ipcMain.on('resource:activity',(event,owner:string,state:string)=>{
  if(!isMainRenderer(event))return
  if(owner==='editor')editorVisible=state==='active'
  if(owner==='compatibility')compatibility=['recording','paused','buffering','stopping'].includes(state)?'Compatibility capture and audio · '+state:''
  evaluateResources()
 })
 ipcMain.handle('resource:route',(event,name:Module)=>{
  requireMain(event)
  if(modules.includes(name))route=name
  return evaluateResources().policy
 })
 ipcMain.handle('resource:monitor',async(event,active:boolean,patch?:unknown)=>{
  requireMain(event)
  if(typeof active!=='boolean')throw Error('Invalid monitor request')
  if(patch!==undefined){
   if(writing)throw Error('Save in progress')
   writing=true
   try{
    const next=preferences(patch)
    await writeResources(resourceFile,next)
    resources.prefs=next
    launchService.manual('mode')
   }finally{writing=false}
  }
  if(patch===undefined){
   if(active&&!observing&&resources.states.Telemetry!=='Protected')resources.stage('Telemetry','Loading')
   try{studioManager.monitor('Resources',active);observing=active}
   catch(error){resources.stage('Telemetry','Error');throw error}
  }
  if(!active)return
  const report=evaluateResources(patch!==undefined)
  return {prefs:resources.prefs,report,states:resources.states,samples:observing?studioManager.resourceView():[],
   processes:studioManager.resourceProcesses()}
 })
 ticker=setInterval(()=>evaluateResources(),3000)
}
const stability:RigStability=new RigStability(app.getPath('userData'),{
 active:on=>studioManager.monitor('Stability Lab',on),
 profiles:()=>tuning.profiles().map(({id,name})=>({id,name})),
 receipts:runs=>rigReceipts.stability(runs),
 conflicts:()=>[
  ...(process.platform!=='win32'?['Windows event monitoring required']:[]),
  ...(activeGameplay||overlayManager.foregroundGame?['Gameplay detected']:[]),
  ...(compatibility||protectedWorkloads().length?['Voice, media capture or export active']:[]),
  ...(recovery||tuning.unavailable||center.busy||centerBlocked()||rigGameDiscovery.scanning?['Competing workload, transaction or recovery']:[]),
  ...(powerMonitor.isOnBatteryPower()?['Battery power']:[])
 ],
 sample:()=>{
  const sys=studioManager.tuningInventory()
  const s=studioManager.latestResource()
  const t=sys.rigTelemetry,g=t?.nvidiaAdapters.find(a=>a.gpuIndex===0)
  return s&&{...s,management:undefined,diskByVolume:undefined,logicalMHz:t?.logicalMHz,
   sampleInterval:studioManager.resourceInterval(),gpuName:g?.name,nvidiaAt:g?.observedAt,windowsInterval:t?.windowsSampleIntervalMs,gpuInterval:t?.nvidiaSampleIntervalMs,
   gpuTemperatureC:g?.temperatureC,gpuPowerWatts:g?.powerWatts,gpuLimitWatts:g?.limitWatts,
   gpuTemperatureLimitC:g?.temperatureLimitC,gpuThermalMarginC:g?.marginC,
   thermalThrottle:g?.thermalThrottle,powerThrottle:g?.powerThrottle,gpuClockMHz:g?.graphicsClockMHz}
 },
 device:async profile=>{
  const audit=await studioManager.scanSystemConfiguration()
  const sys=await studioManager.refreshHardwareInventory(),hw=tuningFingerprint(sys)
  const selected=tuning.profiles().find(p=>p.id===profile&&tuningCompatible(p,hw))
  const plan=audit.activePowerPlan.value,source=audit.powerSource.value??'unknown'
  const digest=plan?(await planPolicies([plan],source))[0]?.digest:null
  const pending=(await rigOptimizationService.listHistory()).some(x=>x.status==='pending'||x.status==='recovery-required')
  return {key:hw.complete&&digest&&!pending?createHash('sha256').update(JSON.stringify([hw.key,plan?.guid,digest,source,selected])).digest('hex'):'',
   cpu:sys.cpuModel??'',memory:sys.memoryTotalBytes??0,drivers:(sys.gpuAdapters??[]).map(g=>g.name+' · '+g.driver),source,
   context:{lab:rigLab.evidenceRuns().length,memory:rigLab.optimizationMemorySnapshot().records.length,
    guard:rigGameBoost.snapshot().sessions.filter(s=>s.endedAt&&s.report?.frames?.guard).length},
   plan:plan?.name??'',reference:selected?.name}
 },
 confirm:async c=>{
  if(!mainWindow||mainWindow.isDestroyed())return false
  return (await dialog.showMessageBox(mainWindow,{type:'warning',message:'Start '+c.mode+'?',detail:stabilityDuration(c)+' seconds including warmup and cooldown. '+(mib(c)?'Checks '+mib(c)+' MiB of application memory.':'Passive observation only.')+' No settings will be changed. Keep this system idle.',buttons:['Cancel','Start test'],defaultId:0,cancelId:0})).response===1
 }
})
function driverMemory(){
 return eligibleMemory(rigLab.optimizationMemorySnapshot(),rigLab.evidenceRuns(),drivers.cutoff)
}
const drivers:RigDrivers=new RigDrivers(app.getPath('userData'),{
 idle:()=>!recovery&&!activeGameplay&&!compatibility&&!centerBlocked()&&!center.busy&&!stability.busy&&!rigGameDiscovery.scanning,
 open:url=>shell.openExternal(url),changed:()=>rigGameBoost.evidenceChanged(),runs:()=>rigLab.evidenceRuns(),
 context:async cutoff=>{
  const sessions=rigGameBoost.snapshot().sessions.filter(s=>s.endedAt&&s.report?.frames?.guard)
  const receipts=(await rigReceipts.history()).items
  const records=stability.view().history
  const inventory=tuningFingerprint(studioManager.tuningInventory())
  return {
   observations:[
    ...sessions.map(s=>({at:s.startedAt,end:s.endedAt!,source:'Frame Guard' as const,detail:s.gameName+' · '+s.report!.frames!.guard!.total+' recorded events'})),
    ...receipts.filter(r=>r.end).map(r=>({at:r.start,end:r.end!,source:'Receipt' as const,detail:r.game+' · '+r.state})),
    ...records.filter(r=>r.end).map(r=>({at:r.start,end:r.end!,source:'Stability Lab' as const,detail:r.config.mode+' · '+r.result}))
   ],
   guard:sessions.filter(s=>s.startedAt>=cutoff).length,
   receipts:receipts.filter(r=>r.start>=cutoff).length,
   stability:records.filter(r=>r.start>=cutoff).length,
   profiles:tuning.profiles().filter(p=>p.at<=cutoff||!tuningCompatible(p,inventory)).map(p=>p.name),
   memory:driverMemory().records.filter(r=>r.classification==='requires revalidation').length
  }
 }
})
const updateService = new UpdateService(() => mainWindow, protectedWorkloads, () => Boolean(overlayManager.foregroundGame), () => studioManager.flushPendingWrites())
let rigStorageBenchmark: AbortController | null = null
let compatibilityHighlightAvailable = false
const updateOverlayHighlightAvailability = () =>
  overlayManager.setHighlightAvailable(studioNativeRecording.canMarkHighlight || compatibilityHighlightAvailable)
studioNativeRecording.onHighlightAvailabilityChanged = updateOverlayHighlightAvailability
studioNativeRecording.managedReplayShortcut = () => overlayManager.getShortcutStatuses().saveReplay.registered
overlayManager.setReplayHandler(() => {
  void studioNativeRecording.snapshot().then(async (state) => {
    if (state.canSaveReplay) await studioNativeRecording.saveReplay()
    else if (state.phase === 'idle') mainWindow?.webContents.send('overlay:action', { action: 'save-replay' })
  }).catch((error: Error) => overlayManager.emit({ key: 'replay-shortcut-error', category: 'replay', severity: 'important',
    title: 'Replay could not be saved', detail: error.message }))
})
studioNativeRecording.onEvent = (event) => {
  if (event.category === 'recording' && event.title === 'Recording started') overlayManager.setRecording(true)
  if (event.title === 'Recording saved' || event.severity === 'critical' && event.key.endsWith(':failed') || event.key.endsWith(':interrupted')) overlayManager.setRecording(false)
  overlayManager.emit(event)
}
const confirmHighlight = (seconds: number) => overlayManager.emit({
  key: highlightConfirmationKey, category: 'highlight', severity: 'info', title: 'Highlight marked.',
  detail: `${mediaTimestamp(seconds)} · Find it later in Studio.`, duration: 2500,
})
async function markNativeHighlight() {
  const seconds = await studioNativeRecording.markHighlight()
  confirmHighlight(seconds)
  return seconds
}
overlayManager.setHighlightHandler(() => {
  void studioNativeRecording.snapshot().then(async (state) => {
    if (state.phase === 'recording') await markNativeHighlight()
    else if (state.phase === 'idle') mainWindow?.webContents.send('overlay:action', { action: 'mark-highlight' })
  }).catch((error: Error) => overlayManager.emit({ key: 'studio-highlight-failed', title: 'Highlight was not saved',
    detail: error.message, category: 'highlight', severity: 'important' }))
})
let recordingShortcutPending = false
overlayManager.setRecordingHandler(() => {
  if (recordingShortcutPending) return
  recordingShortcutPending = true
  void (async () => {
    const state = await studioNativeRecording.snapshot()
    if (state.phase === 'stopping' || state.phase === 'starting') return
    if (state.phase !== 'idle') { await studioNativeRecording.stop(); return }
    const { settings } = await studioManager.getSnapshot()
    if (!mainWindow || settings.recordingBackend !== 'native') throw new Error('Select Native — Experimental and a capture source in Studio.')
    if (overlayManager.isRecording) throw new Error('Stop the active Compatibility recording before starting Native.')
    await studioNativeRecording.start(mainWindow, {
      audio: settings.nativeAudio, inputDevice: settings.nativeInputDevice, outputDevice: settings.nativeOutputDevice,
      directory: settings.recordingsDirectory, remux: settings.nativeRemux, useConfiguredFolder: true,
      replaySeconds: settings.capturePreference === 'both' ? settings.replayDurationSeconds : undefined,
    })
  })().catch((error: Error) => overlayManager.emit({ key: 'recording-shortcut-error', title: 'Recording shortcut failed',
    detail: error.message, category: 'safety', severity: 'critical' })).finally(() => { recordingShortcutPending = false })
})
let studioExport: Awaited<ReturnType<typeof createStudioExportFile>> | null = null
let startingExport = false
let studioExportDestination: string | null = null
let offlineController: AbortController | null = null
let offlineProgress: { frames: number; elapsed: number; encoder: string; cudaDecode: boolean; gpuResident: boolean } | null = null
const completedStudioExports = new Map<string, { path: string; fingerprint: string }>()

async function studioExportFingerprint(destination: string) {
  const file = await lstat(destination)
  if (!file.isFile() || file.isSymbolicLink()) throw new Error('Choose a different filename.')
  return { file, fingerprint: JSON.stringify([file.dev, file.ino, file.size, file.mtimeMs, file.ctimeMs, file.nlink]) }
}

async function verifyStudioReplacement(destination: string) {
  const completed = [...completedStudioExports.values()].reverse().find((entry) => path.relative(entry.path, destination) === '')
  if (!completed) throw new Error('Studio can replace exports verified in this session. Use Keep both for this file.')
  const { file, fingerprint } = await studioExportFingerprint(destination)
  if (fingerprint !== completed.fingerprint || file.nlink !== 1 || await isRegisteredStudioMedia(destination, file.dev, file.ino)) {
    throw new Error('This file has changed or is used as source media. Choose a new filename.')
  }
  if ((await studioExportFingerprint(destination)).fingerprint !== fingerprint) throw new Error('The existing export changed. Choose a new filename.')
}

function isMainRenderer(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return event.sender === mainWindow?.webContents
    && event.senderFrame === event.sender.mainFrame
    && isTrustedAppUrl(event.senderFrame.url, developmentUrl)
}

function registerStudioExportIpc() {
  function getExport(event: Electron.IpcMainInvokeEvent, id: unknown) {
    if (!isMainRenderer(event) || !studioExport || studioExport.id !== id) throw new Error('Studio export is no longer active.')
    return studioExport
  }

  ipcMain.handle('studio:export-offline-available', async (event) => {
    if (!isMainRenderer(event)) return false
    const tools = offlineToolPaths()
    if (!tools) return false
    return Promise.all([access(tools.ffmpeg), access(tools.ffprobe)]).then(() => true, () => false)
  })
  ipcMain.handle('studio:export-offline-progress', (event, id: unknown) => {
    getExport(event, id)
    return offlineProgress
  })
  ipcMain.handle('studio:export-finalize-mp4', async (event, id: unknown) => {
    const output = getExport(event, id)
    const tools = offlineToolPaths()
    if (!tools || offlineController) throw new Error('Compatible MP4 finalization is unavailable.')
    const controller = new AbortController()
    offlineController = controller
    try {
      await output.finalizeMp4((source, target) => finalizeLegacyMp4(tools.ffmpeg, tools.ffprobe, source, target, controller.signal))
    } finally {
      offlineController = null
    }
  })
  ipcMain.handle('studio:export-offline-render', async (event, id: unknown, requested: unknown, overlays: unknown) => {
    const output = getExport(event, id)
    const tools = offlineToolPaths()
    const plan = requested as OfflineExportPlan | null
    const integer = (value: number) => Number.isSafeInteger(value) && value >= 0
    if (!tools || offlineController || !plan || (plan.frameRate !== 30 && plan.frameRate !== 60)
      || !Number.isSafeInteger(plan.width) || plan.width < 320 || plan.width > 4096
      || !Number.isSafeInteger(plan.height) || plan.height < 320 || plan.height > 4096
      || !Number.isSafeInteger(plan.bitrate) || plan.bitrate < 1_500_000 || plan.bitrate > 100_000_000
      || !Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 12
      || !plan.segments.every((segment) => segment && typeof segment.assetId === 'string'
        && Number.isSafeInteger(segment.startFrame) && segment.startFrame >= 0
        && Number.isSafeInteger(segment.frames) && segment.frames > 0)) throw new Error('Invalid offline export plan.')
    const composition = Array.isArray(plan.audio) && Array.isArray(plan.titles)
    const frames = offlineFrameCount(plan)
    const validFades = (section: { frames: number; fadeIn?: number; fadeOut?: number }) =>
      integer(section.fadeIn ?? 0) && integer(section.fadeOut ?? 0) && (section.fadeIn ?? 0) + (section.fadeOut ?? 0) <= section.frames
    if (!integer(frames) || !frames || (plan.audio !== undefined && !composition)
      || (!composition && plan.segments.some((segment) => segment.overlapFrames))
      || (composition && (
        plan.audio!.length > 12 || plan.titles!.length > 8
        || !plan.segments.every((segment, index) => integer(segment.overlapFrames!) && integer(segment.sourceWidth!)
          && integer(segment.sourceHeight!) && segment.sourceWidth! > 0 && segment.sourceHeight! > 0
          && validFades(segment)
          && (index > 0 || segment.overlapFrames === 0)
          && (segment.overlapFrames! + (plan.segments[index + 1]?.overlapFrames ?? 0)) < segment.frames)
        || !plan.audio!.every((track) => track && typeof track.assetId === 'string' && integer(track.startFrame) && integer(track.frames)
          && track.frames > 0 && integer(track.at) && track.at + track.frames <= frames
          && Number.isFinite(track.gain) && track.gain >= 0 && track.gain <= 1
          && integer(track.fadeIn) && integer(track.fadeOut) && track.fadeIn + track.fadeOut <= track.frames)
        || !plan.titles!.every((title) => title && integer(title.at) && integer(title.frames) && title.frames > 0 && title.at + title.frames <= frames
          && validFades(title))
        || !Array.isArray(overlays) || overlays.length !== plan.titles!.length
        || !overlays.every((image) => image instanceof Uint8Array && image.byteLength >= 24 && image.byteLength <= 8 * 1024 * 1024
          && Buffer.from(image.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          && Buffer.from(image.subarray(16, 24)).readUInt32BE(0) === plan.width
          && Buffer.from(image.subarray(16, 24)).readUInt32BE(4) === plan.height)
      ))) throw new Error('Invalid offline composition plan.')
    const controller = new AbortController()
    offlineController = controller
    offlineProgress = null
    const titleFiles: string[] = []
    let titleDirectory: string | undefined
    try {
      const allSources = new Map<string, { path: string; duration: number; channels: number }>()
      const sources: string[] = []
      const sourceChannels: number[] = []
      const audioSources: string[] = []
      const audioChannels: number[] = []
      try {
        for (const segment of plan.segments) {
          controller.signal.throwIfAborted()
          let source = allSources.get(segment.assetId)
          if (!source) {
            const sourcePath = await verifiedOfflineSource(segment.assetId)
            const expectedSize = composition ? { ...plan, width: segment.sourceWidth!, height: segment.sourceHeight! } : plan
            source = { path: sourcePath, ...await inspectOfflineSource(tools.ffprobe, sourcePath, expectedSize, controller.signal) }
            allSources.set(segment.assetId, source)
          }
          if ((segment.startFrame + segment.frames) / plan.frameRate > source.duration + 0.00001) return false
          sources.push(source.path)
          sourceChannels.push(source.channels)
        }
        const inspectedAudio = new Map<string, { path: string; duration: number; channels: number }>()
        for (const track of plan.audio ?? []) {
          controller.signal.throwIfAborted()
          let source = allSources.get(track.assetId) ?? inspectedAudio.get(track.assetId)
          if (!source) {
            const audioPath = await verifiedOfflineSource(track.assetId, true)
            source = { path: audioPath, ...await inspectOfflineAudio(tools.ffprobe, audioPath, controller.signal) }
            inspectedAudio.set(track.assetId, source)
          }
          if ((track.startFrame + track.frames) / plan.frameRate > source.duration + .00001) return false
          audioSources.push(source.path)
          audioChannels.push(source.channels)
        }
      } catch (error) {
        controller.signal.throwIfAborted()
        if (error instanceof Error && error.message.startsWith('Offline export requires')) return false
        throw error
      }
      if (composition && (overlays as Uint8Array[]).length) {
        titleDirectory = await mkdtemp(path.join(app.getPath('temp'), 'apx-export-titles-'))
        for (const [index, image] of (overlays as Uint8Array[]).entries()) {
          const file = path.join(titleDirectory, `title-${index}.png`)
          titleFiles.push(file)
          await writeFile(file, image, { flag: 'wx' })
        }
      }
      const encoder = await chooseOfflineEncoder(tools.ffmpeg, plan, controller.signal)
      let acceleration = composition ? await probeEditedAcceleration(tools.ffmpeg, encoder, sources, plan, controller.signal) : {}
      await output.renderToFile(async (destination) => {
        const render = () => {
          const args = composition ? editedOfflineArguments(plan, sources, audioSources, titleFiles, destination, encoder, audioChannels, acceleration)
            : offlineArguments(plan, sources, destination, encoder, sourceChannels)
          return renderOffline(tools.ffmpeg, args, controller.signal, (frames, elapsed) => {
            offlineProgress = { frames, elapsed, encoder, cudaDecode: Boolean(acceleration.cudaDecode), gpuResident: Boolean(acceleration.gpuResident) }
          })
        }
        try {
          await render()
        } catch (error) {
          if (!acceleration.cudaDecode || controller.signal.aborted || !(error instanceof Error)
            || !/CUDA_ERROR|hardware accelerator failed|Device creation failed|Impossible to convert between the formats|hardware frames|Error reinitializing filters/i.test(error.message)) throw error
          acceleration = acceleration.gpuResident ? { cudaDecode: true } : {}
          offlineProgress = null
          await render()
        }
        await verifyOfflineMp4(tools.ffprobe, destination, plan, controller.signal)
      })
      return true
    } finally {
      for (const file of titleFiles) await unlink(file).catch(() => undefined)
      if (titleDirectory) await rmdir(titleDirectory).catch(() => undefined)
      offlineController = null
      offlineProgress = null
    }
  })

  ipcMain.handle('studio:export-folder', async (event, current: unknown, pick: unknown) => {
    if (!isMainRenderer(event) || !mainWindow) throw new Error('Untrusted Studio export sender')
    const defaultPath = typeof current === 'string' && path.isAbsolute(current) ? current : app.getPath('videos')
    if (pick !== true) return defaultPath
    const result = await dialog.showOpenDialog(mainWindow, { title: 'Choose Studio export folder', defaultPath, properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('studio:export-plan', (event, folder: unknown, name: unknown, bytes: unknown, increment: unknown, replace: unknown) => {
    if (!isMainRenderer(event) || typeof folder !== 'string' || typeof name !== 'string' || typeof bytes !== 'number') throw new Error('Invalid Studio export settings.')
    return planStudioExport(folder, name, bytes, increment === true, replace === true ? verifyStudioReplacement : undefined)
  })
  ipcMain.handle('studio:export-start', async (event, destination: unknown, format: unknown, bytes: unknown, replace: unknown) => {
    if (!isMainRenderer(event) || !mainWindow || typeof destination !== 'string' || !path.isAbsolute(destination)
      || (format !== 'mp4' && format !== 'webm') || typeof bytes !== 'number') throw new Error('Invalid Studio export settings.')
    if (studioExport || startingExport) throw new Error('A Studio export is already active.')
    studioNativeRecording.cancelCalibration()
    startingExport = true
    const parent = mainWindow
    try {
      const replacement = replace === true ? verifyStudioReplacement : undefined
      const verified = await planStudioExport(path.dirname(destination), path.basename(destination), bytes, false, replacement)
      const output = await createStudioExportFile(verified, format, replacement ? () => replacement(verified) : undefined)
      if (parent.isDestroyed()) { await output.abort(); return null }
      studioExport = output
      studioExportDestination = verified
      parent.webContents.setBackgroundThrottling(false)
      return output.id
    } finally {
      startingExport = false
    }
  })
  ipcMain.handle('studio:export-write', (event, id: unknown, bytes: unknown) => {
    const output = getExport(event, id)
    if (!ArrayBuffer.isView(bytes) || !(bytes instanceof Uint8Array) || bytes.byteLength > 8 * 1024 * 1024) throw new Error('Invalid Studio export chunk.')
    return output.write(bytes)
  })
  ipcMain.handle('studio:export-seal', async (event, id: unknown, indexWebm: unknown) => {
    const output = getExport(event, id)
    const media = await output.seal(indexWebm === true)
    if (studioExport !== output) throw new Error('Studio export was cancelled.')
    pendingStudioExportMedia.set(output.id, media)
    return media.size
  })
  ipcMain.handle('studio:export-publish', async (event, id: unknown, notify: unknown, openFolder: unknown, sound: unknown) => {
    const output = getExport(event, id)
    const destination = studioExportDestination!
    await output.publish()
    pendingStudioExportMedia.delete(output.id)
    if (studioExport === output) studioExport = null
    if (!event.sender.isDestroyed()) event.sender.setBackgroundThrottling(true)
    const identity = await studioExportFingerprint(destination).catch(() => null)
    completedStudioExports.set(output.id, { path: destination, fingerprint: identity?.fingerprint ?? '' })
    if (completedStudioExports.size > 20) completedStudioExports.delete(completedStudioExports.keys().next().value!)
    try {
      if (notify === true) overlayManager.emit({ key: `export:${output.id}`, title: 'Export completed', category: 'export',
        severity: 'info', detail: path.basename(destination) })
      if (sound === true && overlayManager.shouldInterrupt('export')) shell.beep()
      if (openFolder === true) shell.showItemInFolder(destination)
    } catch (error) {
      console.warn('Studio exported the video but could not run a completion action', error)
    }
  })
  ipcMain.handle('studio:export-action', async (event, id: unknown, action: unknown) => {
    if (!isMainRenderer(event) || typeof id !== 'string') throw new Error('Untrusted Studio export sender')
    const destination = completedStudioExports.get(id)?.path
    if (!destination) throw new Error('The exported file is no longer available.')
    if (action === 'folder') shell.showItemInFolder(destination)
    else if (action === 'play') {
      const error = await shell.openPath(destination)
      if (error) throw new Error(error)
    }
  })
  ipcMain.handle('studio:export-failed', (event) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted Studio export sender')
    if (Notification.isSupported()) new Notification({ title: 'Studio export failed', body: 'Open APX Studio for details.', silent: true }).show()
  })
  ipcMain.handle('studio:export-abort', (event, id: unknown) => {
    getExport(event, id)
    return cancelStudioExport()
  })
}

function registerUpdateIpc() {
  const requireMain = (event: Electron.IpcMainInvokeEvent) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
  }
  ipcMain.handle('updates:get-status', (event) => { requireMain(event); return updateService.getStatus() })
  ipcMain.handle('updates:check', (event) => { requireMain(event); return updateService.checkForUpdates() })
  ipcMain.handle('updates:download', (event) => { requireMain(event); return updateService.downloadAvailable() })
  ipcMain.handle('updates:set-preferences', (event, input: unknown) => { requireMain(event); return updateService.setPreferences(input) })
  ipcMain.handle('updates:install', (event) => { requireMain(event); return updateService.install() })
}

function cancelStudioExport() {
  const output = studioExport
  if (!output) return
  offlineController?.abort()
  studioExport = null
  if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.setBackgroundThrottling(true)
  pendingStudioExportMedia.delete(output.id)
  return output.abort()
}

function isOverlayRenderer(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  const overlay = BrowserWindow.getAllWindows().find((window) => window.webContents === event.sender)
  if (!overlay || overlay === mainWindow) return false
  try {
    const url = new URL(event.senderFrame?.url ?? '')
    const expectedPath = developmentUrl ? '/overlay.html' : '/overlay.html'
    return event.senderFrame === event.sender.mainFrame
      && (url.protocol === 'apx:' && url.hostname === 'app' || Boolean(developmentUrl && url.origin === new URL(developmentUrl).origin))
      && url.pathname === expectedPath
  } catch {
    return false
  }
}

function registerOverlayIpc() {
  const requireMain = (event: Electron.IpcMainInvokeEvent) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
  }
  ipcMain.on('overlay:shortcut-capture', (event, active: unknown) => {
    if (isMainRenderer(event) && typeof active === 'boolean') overlayManager.setShortcutCapture(active)
  })

  ipcMain.handle('overlay:get-settings', (event) => {
    requireMain(event)
    return overlayManager.getSettings()
  })
  ipcMain.handle('overlay:history', (event) => {
    requireMain(event)
    return overlayManager.getEventHistory()
  })
  ipcMain.handle('overlay:social-delivery', (event, category: unknown, id: unknown) => {
    requireMain(event)
    if (typeof id !== 'string' || (category !== 'message' && category !== 'friend' && category !== 'community' &&
      category !== 'team' && category !== 'call')) return false
    return overlayManager.offerSocial(category, id.slice(0, 100))
  })
  ipcMain.on('overlay:studio-event', (event, value: Partial<OverlayEvent> | null) => {
    if (!isMainRenderer(event) || !value || !['highlight', 'recording', 'replay', 'safety', 'sync'].includes(value.category ?? '') ||
      !['info', 'important', 'critical'].includes(value.severity ?? '') || typeof value.key !== 'string' || typeof value.title !== 'string') return
    if (value.key === 'compatibility-start') {
      studioNativeRecording.cancelCalibration()
      overlayManager.setRecording(true)
    }
    if (value.key === 'compatibility-end') overlayManager.setRecording(false)
    if (value.key === 'compatibility-stopped') { overlayManager.setRecording(false); return }
    overlayManager.emit({ category: value.category!, severity: value.severity!, key: value.key.slice(0, 100), title: value.title.slice(0, 100),
      detail: typeof value.detail === 'string' ? value.detail.slice(0, 200) : undefined, duration: value.category === 'highlight' ? 2500 : undefined })
  })
  ipcMain.on('overlay:compatibility-highlight-available', (event, available: unknown) => {
    if (!isMainRenderer(event) || typeof available !== 'boolean') return
    compatibilityHighlightAvailable = available
    updateOverlayHighlightAvailability()
  })
  ipcMain.handle('overlay:get-displays', (event) => {
    requireMain(event)
    return overlayManager.getDisplays()
  })
  ipcMain.handle('overlay:get-shortcut-status', (event) => {
    requireMain(event)
    return overlayManager.getShortcutStatuses()
  })
  ipcMain.handle('overlay:update-settings', async (event, value: unknown) => {
    requireMain(event)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid overlay settings')
    return overlayManager.updateSettings(value as OverlaySettingsPatch)
  })
  ipcMain.handle('overlay:set-visible', (event, visible: unknown) => {
    requireMain(event)
    if (typeof visible !== 'boolean') throw new TypeError('Invalid overlay visibility')
    overlayManager.setVisible(visible)
  })
  ipcMain.handle('overlay:set-interactive', (event, interactive: unknown) => {
    requireMain(event)
    if (typeof interactive !== 'boolean') throw new TypeError('Invalid overlay interaction state')
    overlayManager.setInteractive(interactive)
  })
  ipcMain.on('overlay:layout-preview', (event, sample: OverlayPreviewSample | null) => {
    if (!isMainRenderer(event)) return
    if (sample === null) overlayManager.setLayoutPreview(null)
    else if (overlayPreviewSamples.includes(sample) && mainWindow?.isVisible() && !mainWindow.isMinimized()) {
      overlayManager.setLayoutPreview(sample)
    }
  })
  ipcMain.on('overlay:layout-draft', (event, patch: Partial<OverlayLayoutDraft> | null) => {
    if (isMainRenderer(event) && patch && typeof patch === 'object') overlayManager.updateLayoutPreview(patch)
  })
  ipcMain.handle('overlay:get-snapshot', (event) => {
    if (!isOverlayRenderer(event)) throw new Error('Untrusted overlay IPC sender')
    return overlayManager.getSnapshot()
  })
  ipcMain.on('overlay:publish-voice', (event, value: unknown) => {
    if (!isMainRenderer(event)) return
    overlayManager.updateVoiceSnapshot(value)
    if (overlayManager.isVoiceActive) studioNativeRecording.cancelCalibration()
  })
  ipcMain.on('overlay:request-action', (event, value: { action?: OverlayAction } | null) => {
    if (!isOverlayRenderer(event)) return
    if (value?.action === 'mark-highlight') overlayManager.requestHighlightFromOverlay()
    if (value?.action === 'toggle-microphone' || value?.action === 'toggle-deafen' || value?.action === 'leave-voice') overlayManager.requestVoiceAction(value.action)
  })
  ipcMain.on('overlay:hide', (event) => {
    if (isOverlayRenderer(event)) overlayManager.hideFromOverlay()
  })
  ipcMain.on('overlay:exit-interactive', (event) => {
    if (isOverlayRenderer(event)) overlayManager.exitInteractive()
  })
}

function registerScreenCaptureIpc() {
  ipcMain.on('capture:next-studio-layer', (event) => {
    if (isMainRenderer(event)) screenCaptureManager.setNextStudioLayerCapture()
  })
  ipcMain.on('capture:clear-next-studio-layer', (event) => {
    if (isMainRenderer(event)) screenCaptureManager.clearNextStudioLayerCapture()
  })
  ipcMain.handle('capture:resolve-source-picker', async (event, value: unknown) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted screen capture sender')
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid screen source response')
    const response = value as { requestId?: unknown; sourceId?: unknown; includeSystemAudio?: unknown }
    if (typeof response.requestId !== 'string' || response.requestId.length > 64
      || (response.includeSystemAudio !== undefined && typeof response.includeSystemAudio !== 'boolean')
      || !(response.sourceId === null || typeof response.sourceId === 'string' && response.sourceId.length <= 300)) {
      throw new TypeError('Invalid screen source response')
    }
    await screenCaptureManager.resolveRequest(response.requestId, response.sourceId, response.includeSystemAudio === true)
  })
}

function registerStudioIpc() {
  const requireMain = (event: Electron.IpcMainInvokeEvent) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
  }
  ipcMain.handle('studio:native-preview-available', (event) => {
    requireMain(event)
    return studioNativeRecording.available()
  })
  ipcMain.handle('studio:native-preview-start', (event) => {
    requireMain(event)
    if (!mainWindow) throw new Error('The APX window is unavailable.')
    return studioNativeRecording.start(mainWindow)
  })
  ipcMain.handle('studio:native-preview-stop', (event) => {
    requireMain(event)
    return studioNativeRecording.stop()
  })
  ipcMain.handle('studio:native-state', (event) => {
    requireMain(event)
    return studioNativeRecording.snapshot()
  })
  ipcMain.handle('studio:native-status', (event) => {
    requireMain(event)
    return studioNativeRecording.snapshot(false)
  })
  ipcMain.handle('studio:native-select', async (event) => {
    requireMain(event)
    if (!mainWindow || (await studioManager.getSnapshot()).settings.recordingBackend !== 'native') throw new Error('Enable Native — Experimental in Studio first.')
    await studioNativeRecording.select(mainWindow)
  })
  ipcMain.handle('studio:native-release', (event) => {
    requireMain(event)
    studioNativeRecording.release()
  })
  ipcMain.handle('studio:native-start', async (event) => {
    requireMain(event)
    const { settings } = await studioManager.getSnapshot()
    if (!mainWindow || settings.recordingBackend !== 'native') throw new Error('Enable Native — Experimental in Studio first.')
    return studioNativeRecording.start(mainWindow, {
      audio: settings.nativeAudio, inputDevice: settings.nativeInputDevice, outputDevice: settings.nativeOutputDevice,
      directory: settings.recordingsDirectory, remux: settings.nativeRemux, useConfiguredFolder: Boolean(settings.recordingsDirectory),
      replaySeconds: settings.capturePreference === 'both' ? settings.replayDurationSeconds : undefined,
    })
  })
  ipcMain.handle('studio:native-preview-frame', (event, quality: unknown) => {
    requireMain(event)
    if (quality !== 'low' && quality !== 'standard') throw new TypeError('Invalid native preview quality.')
    if (!mainWindow?.isVisible() || mainWindow.isMinimized()) return null
    return studioNativeRecording.preview(quality)
  })
  ipcMain.handle('studio:native-pause', (event, paused: unknown) => {
    requireMain(event)
    if (typeof paused !== 'boolean') throw new TypeError('Invalid native pause state.')
    return studioNativeRecording.pause(paused)
  })
  ipcMain.handle('studio:native-highlight', (event) => {
    requireMain(event)
    return markNativeHighlight()
  })
  ipcMain.handle('studio:native-replay', (event) => {
    requireMain(event)
    return studioNativeRecording.saveReplay()
  })
  ipcMain.handle('studio:get-snapshot', (event) => {
    requireMain(event)
    return studioManager.getSnapshot()
  })
  ipcMain.handle('studio:get-scenes', (event) => {
    requireMain(event)
    return studioManager.getSceneArrangement()
  })
  ipcMain.handle('studio:update-scenes', (event, value: unknown) => {
    requireMain(event)
    return studioManager.updateSceneArrangement(value)
  })
  ipcMain.handle('studio:get-rig', async (event, force: unknown) => {
    requireMain(event)
    if (force !== undefined && typeof force !== 'boolean') throw new TypeError('Invalid hardware refresh request.')
    const rig = await studioManager.getRigSnapshot(force === true)
    const [audioEndpoints, nativeEncoder] = await Promise.all([
      studioNativeRecording.audioEndpoints(force === true),
      studioNativeRecording.encoderVerification(rig.system),
    ])
    const workloads = [
      studioNativeRecording.activeCapture ? 'Native capture' : overlayManager.isRecording ? 'Compatibility capture' : null,
      studioNativeRecording.activeReplay ? 'Native replay buffer' : null,
      overlayManager.isVoiceActive ? 'Voice communication' : null,
      overlayManager.isOverlayVisible ? 'Overlay' : null,
      studioExport || startingExport ? 'Studio export' : null,
      studioNativeRecording.calibrating ? 'Encoder calibration' : null,
      overlayManager.foregroundGame ?? null,
    ].filter((workload): workload is string => Boolean(workload))
    return {
      ...rig, system: { ...rig.system, audioEndpoints: audioEndpoints?.map(({ name, direction, multimediaDefault, communicationsDefault }) =>
        ({ name, direction, multimediaDefault, communicationsDefault })) }, nativeEncoder, workloads,
      canCalibrate: studioNativeRecording.calibrationAvailable,
      captureBusy: studioNativeRecording.settingsLocked || overlayManager.isRecording,
      nativeTelemetry: studioNativeRecording.activeTelemetry,
      processMonitor: rigProcessMonitor.snapshot(),
      gameBoost: rigGameBoost.snapshot(),
    }
  })
  ipcMain.handle('studio:drivers',(event,cmd:import('../src/rig/drivers.ts').Command)=>{
    requireMain(event)
    return drivers.command(cmd)
  })
  ipcMain.handle('studio:stability',(event,cmd:import('../src/rig/stability.ts').Command)=>{
    requireMain(event)
    return stability.command(cmd)
  })
  ipcMain.handle('studio:tuning',async(event,cmd:import('../src/rig/tuning.ts').Command)=>{
    requireMain(event)
    return tuning.command(cmd,studioManager.tuningInventory(),stability.busy||centerBlocked()||!!compatibility)
  })
  ipcMain.handle('studio:optimization-center',async(event,cmd:import('../src/rig/center.ts').CenterCommand)=>{
    requireMain(event)
    if(cmd.kind!=='inspect'&&(await rigOptimizationService.listHistory()).some(t=>t.status==='pending'||t.status==='recovery-required'))throw Error('Resolve pending changes first.')
    return center.command(cmd)
  })
  ipcMain.handle('studio:scan-system-configuration', async (event) => {
    requireMain(event)
    const audit=await studioManager.scanSystemConfiguration()
    await center.certify(audit.availablePowerPlans.value??[],audit.powerSource.value??'',audit.activePowerPlan.value?.guid??'')
    return audit
  })
  ipcMain.handle('studio:lab',async (event,cmd:import('../src/rig/lab.js').LabCommand)=>{
    requireMain(event)
    if((stability.busy||tuning.pending)&&!rigLab.busy&&typeof cmd==='object'&&'duration' in cmd)throw Error('Resolve Stability Lab or tuning recovery first.')
    if(center.busy&&!rigLab.busy)throw Error('Optimization Center busy.')
    await rigLab.command(cmd,async detail=>{
      if(!mainWindow || mainWindow.isDestroyed()) return false
      const result=await dialog.showMessageBox(mainWindow,{title:'Optimization Lab',type:'warning',message:'Start this benchmark?',detail,buttons:['Start test','Cancel'],cancelId:1,defaultId:1})
      return result.response===0
    })
  })
  ipcMain.handle('studio:lab-state',event=>{requireMain(event);return rigLab.snapshot()})
  ipcMain.handle('studio:rig-receipts',(event,command?:ReceiptCommand)=>{requireMain(event);return rigReceipts.history(command)})
  ipcMain.handle('studio:rig-optimization-memory',event=>{requireMain(event);return driverMemory()})
  ipcMain.handle('studio:rig-optimization-memory-remove',async(event,id:unknown)=>{
    requireMain(event)
    if(typeof id!=='string'||id.length>80)throw new TypeError('Invalid Optimization Memory record ID.')
    await rigLab.removeOptimizationMemoryRecord(id)
    rigGameBoost.evidenceChanged()
    return driverMemory()
  })
  ipcMain.handle('studio:rig-optimization-memory-clear',async event=>{requireMain(event);const result=await rigLab.clearOptimizationMemory();rigGameBoost.evidenceChanged();return result})
  ipcMain.handle('studio:rig-game-boost-snapshot', (event) => {
    requireMain(event)
    return rigGameBoost.snapshot()
  })
  ipcMain.handle('studio:rig-engine-control',async(event,command:import('../src/rig/decision.ts').EngineCommand)=>{
    requireMain(event)
    await rigGameBoost.control(command)
  })
  ipcMain.handle('studio:rig-game-boost-activate', async (event, profileId: unknown) => {
    requireMain(event)
    if (typeof profileId !== 'string' || profileId.length > 120) throw new TypeError('Invalid game profile.')
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('The APX window is unavailable.')
    const settings = await studioManager.getRigGameProfiles()
    const profile = settings.find(item => item.id === profileId)
    if (!profile) throw new Error('This game profile is unavailable.')
    const session = rigGameBoost.snapshot().sessions.find(s => s.profileId === profileId && ['game-detected','monitoring'].includes(s.state))
    if (!session) return null
    rigGameBoost.reviewingProfile(session.id,true)
    try{
    const selection = rigGameBoost.busy ? null : await rigGameBoost.preview(session.id,profile)
    if(selection)rigGameBoost.review(session.id,selection)
    const candidate = selection?.plan ?? null
    const detail = candidate
      ? `${selection?.reason ?? 'The selected goal and current system state match this available plan.'} APX can temporarily switch to “${candidate.name}”. It records ownership and attempts verified restoration at session end. This may change power use, heat, fan noise or battery life; no FPS improvement is promised. Or start monitoring without changes.`
      : (rigGameBoost.snapshot().sessions.find(s=>s.id===session.id)?.report?.decisions?.at(-1)?.reason??'Maintain the current configuration.')+' Start monitoring without configuration changes.'
    const response = await dialog.showMessageBox(mainWindow, { type: candidate ? 'warning' : 'info', title: candidate ? 'Review Game Boost action' : 'Start Game Boost monitoring',
      message: 'Start a monitored session for ' + profile.name + '?', detail,
      ...(candidate && profile.autoBoostApproved ? { checkboxLabel: 'Authorize this exact game, objective, evidence and plan transition for 30 days in Adaptive mode', checkboxChecked: false } : {}),
      buttons: candidate ? [`Apply “${candidate.name}” and start`, 'Start monitoring only', 'Cancel'] : ['Start monitoring', 'Cancel'],
      defaultId: candidate ? 2 : 1, cancelId: candidate ? 2 : 1, noLink: true })
    if (selection && response.response === 0) return rigGameBoost.execute(session.id, profile, selection, response.checkboxChecked)
    if(selection)rigGameBoost.decline(session.id)
    if (response.response !== (candidate ? 1 : 0)) return null
    return rigGameBoost.approve(profileId)
    }finally{rigGameBoost.reviewingProfile(session.id,false)}
  })
  ipcMain.handle('studio:rig-game-boost-stop', async (event, profileId: unknown) => {
    requireMain(event)
    if (typeof profileId !== 'string' || profileId.length > 120) throw new TypeError('Invalid game profile.')
    return rigGameBoost.stop(profileId)
  })
  ipcMain.handle('library:request',(event,...args:unknown[])=>{
    requireMain(event)
    if(args.length!==1)throw Error('Invalid library request')
    return launchService.handle(args[0])
  })
  // Recheck launcher metadata on a new observed game, never trust a process name as an install.
  let observedGames=new Set<number>()
  const stopObserving=rigProcessMonitor.subscribe(sample=>{
    if(!sample.available||sample.stale)return
    const ids=new Set(sample.processes.filter(p=>p.category==='game'&&p.executablePath).map(p=>p.pid))
    if([...ids].some(id=>!observedGames.has(id))&&mainWindow&&!mainWindow.isDestroyed())
      mainWindow.webContents.send('studio:discovery-hint')
    observedGames=ids
  })
  app.once('will-quit',stopObserving)
  ipcMain.handle('library:session-preferences',event=>{requireMain(event);return gamingHistory.preferences()})
  ipcMain.handle('library:history',async(event,command:import('../src/library/gaming.ts').Command)=>{
    requireMain(event)
    try{return await gamingHistory.command(command)}
    finally{if(command?.action==='privacy')launchService.track(gamingHistory.tracking,gamingHistory.performance)}
  })
  ipcMain.handle('library:show-installation',async(event,id:unknown)=>{
    requireMain(event)
    if(typeof id!=='string'||!mainWindow?.isFocused())throw Error('Unavailable')
    const profile=(await studioManager.deviceSettings()).rigGameProfiles.find(p=>p.id===id)
    const file=profile?.primaryExecutablePath
    if(!file||!profile?.installationDirectory||!gamePath(file,profile.installationDirectory))throw Error('Invalid installation')
    const entry=await lstat(file)
    if(!entry.isFile()||entry.isSymbolicLink()||!same(await realpath(file),file)||!mainWindow?.isFocused())throw Error('Unavailable')
    shell.showItemInFolder(file)
  })
  ipcMain.handle('studio:discovery-settings',async event=>{
    requireMain(event)
    return (await studioManager.deviceSettings()).rigGameDiscovery
  })
  ipcMain.handle('studio:rig-installed-games', async (event,provider?:string) => {
    requireMain(event)
    const settings=await studioManager.deviceSettings()
    if(activeGameplay||overlayManager.foregroundGame||compatibility||protectedWorkloads().length)throw Error('Discovery paused during protected work')
    const prefs=settings.rigGameDiscovery
    const automatic=provider!==undefined
    const enabled=prefs.enabledLaunchers.filter(p=>!automatic||p===provider)
    const ready=()=>!!mainWindow?.isVisible()&&!mainWindow.isMinimized()&&!activeGameplay&&!overlayManager.foregroundGame&&!compatibility&&!protectedWorkloads().length&&!centerBlocked()
    if(automatic&&(!prefs.automaticQuickScan||!enabled.length||!ready()))throw Error('Discovery paused')
    const batch:import('../src/rig/installedGames.ts').InstalledRigGame[]=[]
    let sentAt=0
    const result=await rigGameDiscovery.quickScan(process.platform,process.env,enabled,{
      found:g=>{
        if(!automatic||!permitted(g,prefs)||!['listing','profile'].includes(classifyDiscovery(g)))return
        batch.push(g)
        if(Date.now()-sentAt<200||!ready()||event.sender.isDestroyed())return
        sentAt=Date.now()
        event.sender.send('studio:discovery-batch',batch.splice(0))
      },
      allowed:file=>!excluded(file,prefs),running:()=>!automatic||ready()
    })
    result.games=result.games.filter(g=>permitted(g,prefs))
    const registered:Record<string,boolean>={}
    for(const profile of settings.rigGameProfiles){
      const file=profile.primaryExecutablePath
      if(!file||excluded(file,prefs)||!/^[a-z]:\\[^:]+\.exe$/i.test(file)||file.includes('..'))continue
      registered[profile.id]=await lstat(file).then(info=>info.isFile()&&!info.isSymbolicLink(),()=>false)
    }
    if(automatic){
      if(!ready())throw Error('Discovery paused')
      for(const g of result.games){
        const safe=[]
        for(const exe of g.executableCandidates){
          if(await lstat(exe.path).then(f=>f.isFile()&&!f.isSymbolicLink(),()=>false))safe.push(exe)
        }
        g.executableCandidates=safe
      }
      const profiles=additions(result.games,settings.rigGameProfiles,registered)
      if(profiles.some((p,i)=>p!==settings.rigGameProfiles[i])){
        const next=await studioManager.reconcileDiscovered(settings,profiles,ready)
        launchService.configure(next.rigGameProfiles)
        rigGameBoost.setProfiles(next.rigGameProfiles,next.rigPerformanceTarget,next.rigPerformanceDisplayId,next.rigGuard)
        for(const p of next.rigGameProfiles)if(!Object.hasOwn(registered,p.id))registered[p.id]=true
      }
    }
    return {...result,registered}
  })
  ipcMain.handle('studio:rig-game-deep-scan', async event => {
    requireMain(event)
    const owner=mainWindow
    if(!owner||owner.isDestroyed())return []
    const result=await dialog.showOpenDialog(owner,{title:'Choose game library folders to scan',properties:['openDirectory','multiSelections']})
    if(result.canceled||!result.filePaths.length)return []
    const settings=await studioManager.deviceSettings()
    const limits=settings.rigGameDiscovery
    return rigGameDiscovery.deepScan(result.filePaths,progress=>{if(!owner.isDestroyed())owner.webContents.send('studio:rig-game-scan-progress',progress)},{...limits,shouldPause:()=>!mainWindow?.isVisible()||mainWindow.isMinimized()||activeGameplay||Boolean(overlayManager.foregroundGame||compatibility||protectedWorkloads().length)})
  })
  ipcMain.handle('studio:rig-game-deep-scan-cancel',event=>{requireMain(event);rigGameDiscovery.cancelDeepScan()})
  ipcMain.handle('studio:rig-game-deep-scan-pause',event=>{requireMain(event);rigGameDiscovery.pauseDeepScan()})
  ipcMain.handle('studio:rig-game-deep-scan-resume',event=>{requireMain(event);rigGameDiscovery.resumeDeepScan()})
  ipcMain.handle('studio:rig-game-scan-configured',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return []
    const settings=await studioManager.deviceSettings(),locations=settings.rigGameDiscovery.libraryLocations
    if(!locations.length)return []
    return rigGameDiscovery.deepScan(locations,progress=>{if(!owner.isDestroyed())owner.webContents.send('studio:rig-game-scan-progress',progress)},
      {...settings.rigGameDiscovery,shouldPause:()=>!mainWindow?.isVisible()||mainWindow.isMinimized()||activeGameplay||Boolean(overlayManager.foregroundGame||compatibility||protectedWorkloads().length)})
  })
  ipcMain.handle('studio:rig-game-pick-executables',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return []
    const result=await dialog.showOpenDialog(owner,{title:'Select gameplay executable(s)',properties:['openFile','multiSelections'],filters:[{name:'Windows executable',extensions:['exe']}]})
    const selected=[]
    for(const filePath of result.filePaths.slice(0,20)){try{const info=await lstat(filePath);if(info.isFile()&&!info.isSymbolicLink()&&path.extname(filePath).toLowerCase()==='.exe')selected.push({path:filePath,name:path.basename(filePath,'.exe')})}catch{/* inaccessible selections are ignored */}}
    return selected
  })
  ipcMain.handle('studio:rig-game-validate-drop',async(event,paths:unknown)=>{
    requireMain(event);if(!Array.isArray(paths))return []
    const selected=[]
    for(const filePath of paths.slice(0,20)){if(typeof filePath!=='string'||!path.isAbsolute(filePath)||path.extname(filePath).toLowerCase()!=='.exe')continue;try{const info=await lstat(filePath);if(info.isFile()&&!info.isSymbolicLink())selected.push({path:filePath,name:path.basename(filePath,'.exe')})}catch{/* Reject missing and inaccessible binaries. */}}
    return selected
  })
  ipcMain.handle('studio:rig-game-pick-folder',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return null
    const result=await dialog.showOpenDialog(owner,{title:'Select game installation folder',properties:['openDirectory']})
    return result.canceled?null:result.filePaths[0]??null
  })
  ipcMain.handle('studio:rig-game-pick-folders',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return []
    const result=await dialog.showOpenDialog(owner,{title:'Select game library folders',properties:['openDirectory','multiSelections']})
    return result.canceled?[]:result.filePaths.slice(0,40)
  })
  ipcMain.handle('studio:rig-game-pick-shortcut',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return null
    const result=await dialog.showOpenDialog(owner,{title:'Select a Windows game shortcut',properties:['openFile'],filters:[{name:'Windows shortcut',extensions:['lnk']}]})
    if(result.canceled||!result.filePaths[0])return null
    try{const target=shell.readShortcutLink(result.filePaths[0]).target;if(!target||path.extname(target).toLowerCase()!=='.exe')return null;const info=await lstat(target);return info.isFile()&&!info.isSymbolicLink()?{path:target,name:path.basename(target,'.exe')}:null}catch{return null}
  })
  ipcMain.handle('studio:rig-game-pick-artwork',async event=>{
    requireMain(event);const owner=mainWindow;if(!owner||owner.isDestroyed())return null
    const result=await dialog.showOpenDialog(owner,{title:'Choose game artwork',properties:['openFile'],filters:[{name:'Image',extensions:['png','jpg','jpeg','webp']}]})
    if(result.canceled||!result.filePaths[0])return null
    return readRigArtwork(result.filePaths[0])
  })
  ipcMain.handle('studio:rig-optimization-actions', (event) => {
    requireMain(event)
    return rigOptimizationService.listActions()
  })
  ipcMain.handle('studio:rig-optimization-history', (event) => {
    requireMain(event)
    return rigOptimizationService.listHistory()
  })
  ipcMain.handle('studio:rig-startup-entries', (event) => {
    requireMain(event)
    return rigOptimizationService.listStartupEntries()
  })
  ipcMain.handle('studio:rig-startup-change', async (event, name: unknown, enabled: unknown) => {
    requireMain(event)
    if (typeof name !== 'string' || name.length < 1 || name.length > 200 || typeof enabled !== 'boolean') throw new TypeError('Invalid startup application selection.')
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('The APX window is unavailable.')
    const entry = (await rigOptimizationService.listStartupEntries()).find(item => item.name === name)
    if (!entry || !entry.canChange || entry.protected || entry.enabled === enabled) throw new Error('This startup entry is unavailable, protected, or already in the requested state.')
    const response = await dialog.showMessageBox(mainWindow, {
      type: 'warning', title: enabled ? 'Restore this startup application?' : 'Disable this startup application?',
      message: `${enabled ? 'Enable' : 'Disable'} ${entry.name} at sign-in?`,
      detail: `APX will change only this recognized ${entry.category.replaceAll('-', ' ')} entry in the current user's Run key. The original command is saved in local optimization history and can be restored. APX will verify the change.`,
      buttons: [enabled ? 'Enable and verify' : 'Disable and verify', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    })
    if (response.response !== 0) return null
    if(center.busy)throw Error('Center busy.')
    return rigOptimizationService.setStartupEnabled(name, enabled, Date.now())
  })
  ipcMain.handle('studio:rig-startup-restore', async (event, transactionId: unknown) => {
    requireMain(event)
    if (typeof transactionId !== 'string' || transactionId.length > 150) throw new TypeError('Invalid startup optimization transaction.')
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('The APX window is unavailable.')
    const entry = (await rigOptimizationService.listHistory()).find(item => item.id === transactionId && item.actionId === 'windows:user-startup' && item.status === 'verified')
    if (!entry) throw new Error('This startup change has no verified recovery record.')
    const response = await dialog.showMessageBox(mainWindow, { type: 'warning', title: 'Restore the previous startup state?',
      message: 'Restore this application’s previous sign-in behavior?',
      detail: 'APX checks that the startup entry still matches its saved change. If Windows or another application changed it, APX leaves the newer setting untouched.',
      buttons: ['Restore and verify', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })
    if (response.response !== 0) return null
    if(center.busy)throw Error('Center busy.')
    return rigOptimizationService.restoreStartupChange(transactionId, Date.now())
  })
  ipcMain.handle('studio:rig-apply-power-plan', async (event, planGuid: unknown) => {
    requireMain(event)
    if (typeof planGuid !== 'string' || !/^[{]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[}]?$/i.test(planGuid)) {
      throw new TypeError('Invalid Windows power-plan selection.')
    }
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('The APX window is unavailable.')
    const audit = await studioManager.scanSystemConfiguration()
    const choices = audit.availablePowerPlans
    if (choices.status !== 'available' || !choices.value) throw new Error('APX could not verify the available Windows power plans.')
    const plan = choices.value.find(item => item.guid.toLowerCase() === planGuid.toLowerCase())
    if(stability.busy||tuning.pending)throw Error('Resolve Stability Lab or tuning recovery first.')
    if (plan&&center.owns(plan.guid))throw Error('Use Optimization Lab for processor trials.')
    if (!plan) throw new Error('That power plan is no longer available. Rescan the system configuration.')
    const active = audit.activePowerPlan.status === 'available' ? audit.activePowerPlan.value : null
    if (active?.guid.toLowerCase() === plan.guid.toLowerCase()) throw new Error('That power plan is already active; no change was made.')
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning', title: 'Change Windows power plan?',
      message: `Switch from “${active?.name ?? 'unknown plan'}” to “${plan.name}”?`,
      detail: 'This changes the active Windows power plan. Power use, heat, fan noise, or battery life can change. APX has no benchmark evidence that this plan will improve your game. APX will verify the new plan and attempt to restore the original plan if verification fails.',
      buttons: ['Switch and verify', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    })
    if (result.response !== 0) return null
    if (rigLab.busy || rigGameBoost.busy) throw new Error('Stop Game Boost before changing plans.')
    return rigOptimizationService.switchPowerPlan(plan, Date.now(), active?.guid)
  })
  ipcMain.handle('studio:rig-restore-power-plan', async (event, transactionId: unknown) => {
    requireMain(event)
    if (typeof transactionId !== 'string' || transactionId.length > 150) throw new TypeError('Invalid optimization transaction.')
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('The APX window is unavailable.')
    const entry = (await rigOptimizationService.listHistory()).find(item => item.id === transactionId && item.actionId === 'windows:power-plan' && item.status === 'verified')
    const originalGuid = entry?.original
    const proposedGuid = entry?.proposed
    if (!entry || typeof originalGuid !== 'string' || typeof proposedGuid !== 'string') throw new Error('This optimization has no verified change to restore.')
    const audit = await studioManager.scanSystemConfiguration()
    if (audit.activePowerPlan.status !== 'available' || audit.activePowerPlan.value?.guid.toLowerCase() !== proposedGuid.toLowerCase()) {
      throw new Error('Windows power settings changed after this optimization. APX did not overwrite the newer setting.')
    }
    const plans = audit.availablePowerPlans.status === 'available' ? audit.availablePowerPlans.value : null
    const original = plans?.find(plan => plan.guid.toLowerCase() === originalGuid.toLowerCase())
    if (!original) throw new Error('The original power plan is no longer available.')
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning', title: 'Restore the previous Windows power plan?',
      message: `Restore “${original.name}”?`,
      detail: 'APX will recheck the current setting before restoring and will not overwrite a newer Windows change.',
      buttons: ['Restore and verify', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    })
    if (result.response !== 0) return null
    if (rigLab.busy || rigGameBoost.busy) throw new Error('Stop Game Boost before restoring plans.')
    return rigOptimizationService.restorePowerPlan(transactionId, Date.now())
  })
  ipcMain.handle('studio:rig-monitoring', (event, active: unknown) => {
    requireMain(event)
    if (typeof active !== 'boolean') throw new TypeError('Invalid Rig monitoring state.')
    rigView=active && !mainWindow?.isDestroyed()
    studioManager.setRigMonitoringActive(rigView)
  })
  ipcMain.handle('studio:rig-process-monitoring', (event, active: unknown) => {
    requireMain(event)
    if (typeof active !== 'boolean') throw new TypeError('Invalid process monitoring state.')
    rigProcessMonitor.setActive(active, 'rig-ui')
  })
  ipcMain.handle('studio:storage-benchmark', async (event, sizeMb: unknown) => {
    requireMain(event)
    if (!Number.isInteger(sizeMb) || ![16, 32, 64, 128].includes(Number(sizeMb))) throw new TypeError('Invalid storage benchmark size.')
    if (!mainWindow || rigStorageBenchmark) throw new Error('A storage benchmark is already running or APX is closing.')
    const response = await dialog.showMessageBox(mainWindow, {
      type: 'warning', title: 'Run a temporary storage benchmark?',
      message: `APX will write and read a ${sizeMb} MiB temporary file in your recording folder, then delete that file. This may temporarily affect disk activity.`,
      detail: 'The benchmark is optional. Do not run it during gameplay. Active recording and replay capture must be stopped.',
      buttons: ['Run benchmark', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    })
    if (response.response !== 0) return null
    const settings = await studioManager.deviceSettings()
    if (!settings.recordingsDirectory) throw new Error('Choose a recording folder before testing storage.')
    const busy = studioNativeRecording.activeCapture || studioNativeRecording.activeReplay || overlayManager.isRecording || Boolean(studioExport || startingExport)
    if (busy) throw new Error('Stop recording, replay capture, and exports before testing storage.')
    const controller = new AbortController()
    if(stability.busy||center.busy||centerBlocked())throw Error('Storage tests require an idle system.')
    rigStorageBenchmark = controller
    try { return await runRigStorageBenchmark(settings.recordingsDirectory, Number(sizeMb) * 1024 ** 2, busy, controller.signal) as RigStorageBenchmarkResult }
    finally { if (rigStorageBenchmark === controller) rigStorageBenchmark = null }
  })
  ipcMain.on('studio:storage-benchmark-cancel', (event) => {
    if (isMainRenderer(event)) rigStorageBenchmark?.abort()
  })
  ipcMain.handle('studio:calibrate-encoder', async (event) => {
    requireMain(event)
    const rig = await studioManager.getRigSnapshot()
    if (rig.settings.gameplayMode || overlayManager.foregroundGame || overlayManager.isRecording ||
      overlayManager.isVoiceActive || studioExport || startingExport) {
      throw new Error('Pause gameplay and finish recording, voice, or export before running calibration.')
    }
    return studioNativeRecording.calibrateEncoder(rig.system)
  })
  ipcMain.handle('studio:audio-endpoints', (event, refresh: unknown) => {
    requireMain(event)
    if (refresh !== undefined && typeof refresh !== 'boolean') throw new TypeError('Invalid audio device refresh request.')
    return studioNativeRecording.audioEndpoints(refresh === true)
  })
  ipcMain.on('studio:cancel-calibration', (event) => {
    if (isMainRenderer(event)) studioNativeRecording.cancelCalibration()
  })
  ipcMain.handle('studio:apply-recommended-profile', (event) => {
    requireMain(event)
    return studioManager.applyRecommendedProfile()
  })
  ipcMain.handle('studio:restore-configuration', (event) => {
    requireMain(event)
    return studioManager.restorePreviousConfiguration()
  })
  ipcMain.handle('studio:audio-streams', (event, id: unknown) => {
    requireMain(event)
    if (typeof id !== 'string') throw new TypeError('Invalid audio source.')
    return inspectStudioAudioStreams(id)
  })
  ipcMain.handle('studio:waveform', async (event, id: unknown, begin: unknown, duration: unknown, buckets: unknown, stream: unknown = 0) => {
    requireMain(event)
    if (typeof id !== 'string' || typeof begin !== 'number' || !Number.isFinite(begin) || begin < 0 ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 21610 ||
      typeof buckets !== 'number' || !Number.isInteger(buckets) || buckets < 8 || buckets > 512 ||
      typeof stream !== 'number' || !Number.isInteger(stream) || stream < 0 || stream >= 32) throw new TypeError('Invalid waveform range or audio stream.')
    const settings = await studioManager.deviceSettings()
    return readStudioWaveform(id, begin, duration, buckets, stream, studioBackgroundPolicy(
      settings.gameplayMode, settings.performancePreference, Boolean(settings.output),
      studioNativeRecording.activeCapture || overlayManager.isRecording, Boolean(overlayManager.foregroundGame)))
  })
  ipcMain.handle('studio:update-settings', async (event, value: unknown) => {
    requireMain(event)
    if (value && typeof value === 'object' && ['recordingBackend', 'nativeAudio', 'nativeInputDevice', 'nativeOutputDevice', 'nativeRemux', 'capturePreference', 'replayDurationSeconds'].some((key) => key in value)
      && studioNativeRecording.settingsLocked) {
      throw new Error('Stop the native recording before changing native recording settings.')
    }
    const settings = await studioManager.updateSettings(value)
    if(value&&typeof value==='object'&&'rigGameProfiles' in value)launchService.configure(settings.rigGameProfiles)
    if (value && typeof value === 'object' && ['rigGameProfiles','rigGuard','rigPerformanceTarget','rigPerformanceDisplayId'].some(key => key in value)) rigGameBoost.setProfiles(settings.rigGameProfiles,settings.rigPerformanceTarget,settings.rigPerformanceDisplayId,settings.rigGuard)
    return settings
  })
  ipcMain.handle('studio:choose-recordings-directory', (event) => {
    requireMain(event)
    if (studioNativeRecording.settingsLocked || overlayManager.isRecording) throw new Error('Stop recording before changing its folder.')
    return studioManager.chooseRecordingsDirectory()
  })
  ipcMain.handle('studio:check-compatibility-storage', async (event) => {
    requireMain(event)
    const storage = await statfs(app.getPath('userData')).catch(() => null)
    if (storage && storage.bavail * storage.bsize < 128 * 1024 ** 2) {
      throw new Error('Compatibility needs at least 128 MiB free on the APX profile drive to start recording. Free space, or choose Native and set a recording folder on a drive with space.')
    }
  })
  ipcMain.handle('studio:open-recordings-directory', (event) => {
    requireMain(event)
    return studioManager.openRecordingsDirectory()
  })
  ipcMain.handle('studio:reveal-local-recording', async (event, id: unknown) => {
    requireMain(event)
    if (typeof id !== 'string') throw new TypeError('Invalid recording identifier.')
    shell.showItemInFolder(await verifiedOfflineSource(id))
  })
}

async function createSplash() {
  const logo = await readFile(path.join(here, 'apx-mark.png'))
  splashWindow = new BrowserWindow({
    width: 480,
    height: 460,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    frame: false,
    show: true,
    center: true,
    backgroundColor: '#080808',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  splashWindow.setMenuBarVisibility(false)
  await splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(createSplashHtml(logo.toString('base64')))}`)
  splashWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  splashWindow.webContents.on('will-navigate', (event) => event.preventDefault())
}

let captionTheme: 'light' | 'dark' = 'dark'

function styleNativeCaption(window: BrowserWindow) {
  if (process.platform !== 'win32') return
  const directory = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : here
  const handle = window.getNativeWindowHandle()
  const hwnd = handle.length === 8 ? handle.readBigInt64LE().toString() : handle.readInt32LE().toString()
  execFile(path.join(directory, 'StyleMainWindow.exe'), [hwnd, captionTheme], { windowsHide: true, timeout: 3000 }, (error) => {
    if (error) console.warn('[APX Desktop] Could not style the native caption:', error.message)
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    ...(process.platform === 'win32' && { title: ' ' }),
    show: false,
    backgroundColor: '#080808',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.setMenuBarVisibility(false)
  if (process.platform === 'win32') {
    mainWindow.on('page-title-updated', (event) => event.preventDefault())
  }

  mainWindow.webContents.on('render-process-gone',releaseViews)
  mainWindow.webContents.on('did-start-navigation',(_e,_url,inPlace,top)=>{if(top&&!inPlace)releaseViews()})
  mainWindow.once('closed',releaseViews)
  installExternalLinkHandling(mainWindow, developmentUrl)

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return
    console.info('[APX Desktop] Renderer is ready; showing the application window.')
    mainWindow.show()
    styleNativeCaption(mainWindow)
    const splash = splashWindow
    splashWindow = null
    if (!splash || splash.isDestroyed()) return
    void splash.webContents.executeJavaScript(`new Promise((resolve) => {
      document.body.addEventListener('transitionend', (event) => {
        if (event.target === document.body) resolve();
      }, { once: true });
      document.body.classList.add('leaving');
    })`).then(() => {
      if (!splash.isDestroyed()) splash.close()
    }).catch(() => {
      if (!splash.isDestroyed()) splash.close()
    })
  })

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) console.error(`[APX Desktop] Renderer failed to load (${code}): ${description} [${url}]`)
  })
  mainWindow.webContents.on('render-process-gone', () => {
    void studioNativeRecording.stopIdlePreview()
    studioNativeRecording.cancelCalibration()
    overlayManager.setLayoutPreview(null)
    compatibilityHighlightAvailable = false
    updateOverlayHighlightAvailability()
    screenCaptureManager.cancelPending()
    void cancelStudioExport()?.catch(console.warn)
  })
  mainWindow.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return
    overlayManager.setLayoutPreview(null)
    compatibilityHighlightAvailable = false
    updateOverlayHighlightAvailability()
  })
  const suspendDesktopPreviews = () => {
    void studioNativeRecording.stopIdlePreview()
    overlayManager.setLayoutPreview(null)
  }
  mainWindow.on('hide', suspendDesktopPreviews)
  mainWindow.on('minimize', suspendDesktopPreviews)

  if (developmentUrl) {
    const applicationUrl = `${developmentUrl.replace(/\/+$/, '')}/app`
    console.info(`[APX Desktop] Loading development renderer from ${applicationUrl}`)
    void mainWindow.loadURL(applicationUrl)
  } else {
    console.info('[APX Desktop] Loading packaged renderer.')
    void mainWindow.loadURL('apx://app/app')
  }

  void overlayManager.initialize(mainWindow)
  mainWindow.on('closed', () => {
    launchService.suspend()
    rigProcessMonitor.stop()
    studioNativeRecording.cancelCalibration()
    compatibilityHighlightAvailable = false
    updateOverlayHighlightAvailability()
    screenCaptureManager.cancelPending()
    void cancelStudioExport()?.catch(console.warn)
    mainWindow = null
    overlayManager.shutdown()
  })
}

app.whenReady().then(async () => {
  let displayRefreshTimer:ReturnType<typeof setTimeout>|undefined
  const refreshDisplays=()=>{if(displayRefreshTimer)clearTimeout(displayRefreshTimer);displayRefreshTimer=setTimeout(()=>{void studioManager.refreshHardwareInventory().catch(()=>undefined)},800)}
  screen.on('display-added',refreshDisplays);screen.on('display-removed',refreshDisplays);screen.on('display-metrics-changed',refreshDisplays)
  Menu.setApplicationMenu(null)
  await configurePermissions(developmentUrl, () => mainWindow)
  screenCaptureManager.initialize()
  ipcMain.on('desktop:caption-theme', (event, theme: unknown) => {
    if (process.platform !== 'win32' || !mainWindow || !isMainRenderer(event)) return
    if (theme !== 'light' && theme !== 'dark') return
    captionTheme = theme
    if (mainWindow.isVisible()) styleNativeCaption(mainWindow)
  })
  ipcMain.handle('desktop:get-info', (event) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
    return { version: app.getVersion(), platform: process.platform }
  })
  ipcMain.handle('studio:register-local-media', (event, selectedPath: unknown) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted Studio media sender')
    return registerStudioLocalMedia(selectedPath)
  })
  ipcMain.handle('studio:legacy-video-source', (event, assetId: unknown, name: unknown, size: unknown, modified: unknown) => {
    if (!isMainRenderer(event) || typeof assetId !== 'string' || typeof name !== 'string' || typeof size !== 'number' || typeof modified !== 'number'
      || !Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(modified)) return null
    return findLegacyVideoSource(assetId, name, size, modified)
  })
  ipcMain.handle('studio:remember-legacy-video-source', (event, assetId: unknown, name: unknown, size: unknown, modified: unknown, localId: unknown) => {
    if (!isMainRenderer(event) || typeof assetId !== 'string' || typeof name !== 'string' || typeof localId !== 'string'
      || typeof size !== 'number' || typeof modified !== 'number' || !Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(modified)) return
    return rememberLegacyVideoSource(assetId, name, size, modified, localId)
  })
  resources.prefs=preferences(await readResources(resourceFile).catch(()=>null))
  registerResources()
  registerOverlayIpc()
  registerScreenCaptureIpc()
  registerStudioIpc()
  registerStudioExportIpc()
  registerUpdateIpc()

  resources.stage('Recovery','Protected')
  launchPermissions=devicePermissions()
  await rigReceipts.initialize()
  await tuning.initialize()
  powerMonitor.on('suspend',()=>{
    launchService.suspend()
    void stability.interrupt()
    void rigLab.cancel().catch(console.error)
    rigStorageBenchmark?.abort()
  })
  powerMonitor.on('resume',()=>{refreshDisplays();if(gamingHistory.tracking)launchService.track(true,gamingHistory.performance)})
  await stability.initialize()
  await center.initialize()
  await drivers.initialize()
  await rigLab.initialize()
  await rigGameBoost.initialize()
  const rigSnapshot={settings:await studioManager.deviceSettings()}
  recovery=false
  resources.stage('Recovery','Dormant')
  launchService.configure(rigSnapshot.settings.rigGameProfiles)
  if(gamingHistory.tracking)launchService.track(true,gamingHistory.performance)
  try{
   const info=await lstat(launchLog)
   if(info.isFile()&&!info.isSymbolicLink()&&info.size<=500000)launchService.restore(JSON.parse(await readFile(launchLog,'utf8')))
  }catch{/* First use or unreadable local history */}
  rigGameBoost.setProfiles(rigSnapshot.settings.rigGameProfiles,rigSnapshot.settings.rigPerformanceTarget,rigSnapshot.settings.rigPerformanceDisplayId,rigSnapshot.settings.rigGuard)
  await createSplash()
  createWindow()
  void updateService.initialize()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createSplash().then(createWindow)
    }
  })
})

let completingQuit = false
app.on('before-quit', event => {
  launchService.dispose()
  if (!completingQuit) {
    event.preventDefault()
    completingQuit = true
    recovery=true
    clearInterval(ticker)
    void Promise.allSettled([stability.stop(),rigLab.cancel(),launchService.drain()]).catch(console.error).then(()=>{rigLab.dispose();return rigGameBoost.close()}).then(()=>Promise.allSettled([rigReceipts.flush(),gamingHistory.flush()])).finally(() => app.quit())
    return
  }
  updateService.stop()
  studioManager.shutdownMonitoring()
  void studioNativeRecording.stopIdlePreview()
  try { studioNativeRecording.requestStop() } catch (error) { console.error('Could not signal native recording to stop', error) }
  if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy()
  splashWindow = null
  overlayManager.shutdown()
  screenCaptureManager.shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
