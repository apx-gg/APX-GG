import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'

const bundle=await build({entryPoints:['electron/studio/RigGameDiscovery.ts'],platform:'node',bundle:true,format:'esm',write:false})
const {RigGameDiscovery}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

test('quick scan discovers verified Steam and Epic installs and reports unsupported adapters',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-discovery-'))
  try{
    const steam=path.join(root,'Steam'),steamGame=path.join(steam,'steamapps','common','Steam Game')
    await mkdir(steamGame,{recursive:true});await mkdir(path.join(steam,'steamapps'),{recursive:true})
    await writeFile(path.join(steam,'steamapps','appmanifest_123.acf'),'"appid" "123" "name" "Steam Game" "installdir" "Steam Game"')
    await writeFile(path.join(steamGame,'SteamGame.exe'),Buffer.alloc(1024*1024))
    const programData=path.join(root,'ProgramData'),epicRoot=path.join(programData,'Epic','EpicGamesLauncher','Data','Manifests'),epicGame=path.join(root,'Epic Game')
    await mkdir(epicRoot,{recursive:true});await mkdir(path.join(epicGame,'Binaries'),{recursive:true});await writeFile(path.join(epicGame,'Binaries','epic.exe'), 'game')
    await writeFile(path.join(epicRoot,'epic.item'),JSON.stringify({AppName:'epic-id',DisplayName:'Epic Game',InstallLocation:epicGame,CatalogItemId:'catalog',LaunchExecutable:'Binaries/epic.exe'}))
    const env={'ProgramFiles(x86)':root,ProgramFiles:root,LOCALAPPDATA:path.join(root,'Local'),PROGRAMDATA:programData}
    const ubisoftPf=path.join(root,'PfX86');await mkdir(path.join(ubisoftPf,'Ubisoft','Ubisoft Game Launcher','games','Ubisoft Title'),{recursive:true})
    await writeFile(path.join(ubisoftPf,'Ubisoft','Ubisoft Game Launcher','games','Ubisoft Title','Game.exe'),Buffer.alloc(1024*1024))
    const riotGame=path.join(root,'Riot Games','VALORANT','live');await mkdir(riotGame,{recursive:true});await writeFile(path.join(riotGame,'VALORANT.exe'),'exe')
    const result=await new RigGameDiscovery().quickScan('win32',{...env,'ProgramFiles(x86)':ubisoftPf,SystemDrive:root})
    assert.deepEqual(result.games.map(g=>g.name).sort(),['Epic Game','Steam Game','Ubisoft Title','VALORANT'])
    assert.ok(result.games.every(g=>g.installVerified&&g.requiresConfirmation))
    assert.equal(result.adapters.find(a=>a.launcher==='steam')?.available,true)
    assert.equal(result.adapters.find(a=>a.launcher==='epic')?.available,true)
    assert.equal(result.adapters.find(a=>a.launcher==='ubisoft')?.support,'partial')
    assert.equal(result.adapters.find(a=>a.launcher==='riot')?.support,'partial')
    assert.equal(result.adapters.find(a=>a.launcher==='battlenet')?.support,'unavailable')
    for(const launcher of ['ea','battlenet','xbox','gog','rockstar','minecraft'])assert.equal(result.adapters.find(a=>a.launcher===launcher)?.support,'unavailable')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('discovery safely returns no games outside Windows',async()=>{
  const result=await new RigGameDiscovery().quickScan('linux',{})
  assert.equal(result.games.length,0)
  assert.ok(result.adapters.every(a=>!a.available))
})

test('Deep Scan requires corroborating game evidence and leaves candidates for review',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-deep-scan-'))
  try{
    const game=path.join(root,'Title'),ordinary=path.join(root,'ordinary')
    await mkdir(game);await mkdir(ordinary)
    await writeFile(path.join(game,'UnityPlayer.dll'),'marker');await writeFile(path.join(game,'Title.exe'),'exe')
    await writeFile(path.join(ordinary,'not-a-game.exe'),'exe')
    const progress=[];const games=await new RigGameDiscovery().deepScan(root,value=>progress.push(value))
    assert.equal(games.length,1);assert.equal(games[0].name,'Title');assert.equal(games[0].requiresConfirmation,true)
    assert.equal(games[0].executableCandidates[0].certainty,'user-review');assert.equal(progress.at(-1).current,'Complete')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('Deep Scan cancellation is cooperative',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-deep-cancel-'))
  try{
    for(let n=0;n<30;n++)await mkdir(path.join(root,`folder-${n}`))
    const service=new RigGameDiscovery(),task=service.deepScan(root)
    service.cancelDeepScan()
    const result=await task
    assert.equal(result.length,0)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('Deep Scan pause and resume retain bounded progress',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'apx-deep-pause-'))
  try{
    for(let n=0;n<12;n++)await mkdir(path.join(root,`folder-${n}`))
    const service=new RigGameDiscovery(),paused=new Promise(resolve=>globalThis.__apxScanPaused=resolve),events=[]
    const task=service.deepScan(root,value=>{events.push(value);if(value.directories===1)service.pauseDeepScan();if(value.paused)globalThis.__apxScanPaused()})
    await paused;await new Promise(resolve=>setTimeout(resolve,30));service.resumeDeepScan()
    const result=await task
    assert.equal(result.length,0);assert.ok(events.some(value=>value.paused));assert.ok(events.at(-1).directories>1)
    delete globalThis.__apxScanPaused
  }finally{await rm(root,{recursive:true,force:true})}
})
