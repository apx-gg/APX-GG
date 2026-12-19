import { access, lstat, readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { installationIdentity, mergeInstalledGames, parseEpicManifest, parseSteamAppManifest, parseSteamInstallDir, parseSteamLibraryFolders, type InstalledRigGame, type RigGameLauncher, type RigGameDiscoveryAdapter, type RigGameDiscoveryResult } from '../../src/rig/installedGames.js'

type ScanScope={found?:(game:InstalledRigGame)=>void;allowed:(file:string)=>boolean;running:()=>boolean}
const unrestricted:ScanScope={allowed:()=>true,running:()=>true}
function originalLocal(value:string){return /^[a-z]:\\/i.test(value)&&!value.slice(2).includes(':')&&!value.includes('..')}
async function manifest(file:string){
 const info=await lstat(file)
 if(!info.isFile()||info.isSymbolicLink()||info.size>2_097_152)throw Error('Invalid launcher metadata')
 return readFile(file,'utf8')
}
const launchers:RigGameLauncher[]=['steam','epic','ubisoft','ea','battlenet','riot','xbox','gog','rockstar','minecraft']
const unverifiedReasons:Partial<Record<RigGameLauncher,string>>={
  ubisoft:'Partial: scans Ubisoft’s documented default games folder and requires executable review; custom libraries need manual folder selection.',
  ea:'EA App manifest and registry formats have not been independently validated for this build; use manual registration or Deep Scan review.',
  battlenet:'Battle.net product.db is a private protobuf format and is not parsed until a stable supported interface is verified.',
  riot:'Partial: checks Riot-published default executable paths for VALORANT, League, LoR, TFT and 2XKO; custom locations require manual registration or Deep Scan.',
  xbox:'Windows package enumeration is available but does not reliably distinguish installed Xbox games from other packages yet.',
  gog:'GOG Galaxy database is not queried because its schema and location are not a stable public API.',
  rockstar:'No documented local Rockstar game-install manifest is currently integrated.',
  minecraft:'Minecraft Launcher profiles are not parsed because profile metadata does not reliably prove a full game installation.',
}
// Unity players can be small launch stubs. Keep them review-only and require the matching game layout.
async function plausibleGameBinary(file:string){
  const size=(await stat(file)).size
  if(size>=1024*1024)return true
  const root=path.dirname(file)
  return size>0 && (await stat(file.slice(0,-4)+'_Data')).isDirectory()
    && (await stat(path.join(root,'UnityPlayer.dll'))).isFile()
}
const excludedExecutables=/^(setup|install|uninstall|update|updater|unitycrashhandler(?:32|64)?|crashreporter|crashhandler|launcher|bootstrap|helper|redist|vc_redist|dxsetup)([-_.].*)?$/i

export class RigGameDiscovery {
  private deepScanCancelled=false
  private deepScanPaused=false
  cancelDeepScan(){this.deepScanCancelled=true}
  pauseDeepScan(){this.deepScanPaused=true}
  resumeDeepScan(){this.deepScanPaused=false}
  scanning=false
  async deepScan(...args:Parameters<RigGameDiscovery['scanDirectories']>){
    if(this.scanning)throw Error('Another discovery scan is active.')
    this.scanning=true
    try{return await this.scanDirectories(...args)}finally{this.scanning=false}
  }
  private async scanDirectories(roots:string|string[],progress?:(value:{directories:number;maximum:number;candidates:number;current:string;paused:boolean})=>void,limits:{maximumDirectories?:number;maximumDepth?:number;excludedDirectories?:string[];shouldPause?:()=>boolean|Promise<boolean>}={}):Promise<InstalledRigGame[]>{
    this.deepScanCancelled=false;this.deepScanPaused=false
    const selectedRoots=[...new Set((Array.isArray(roots)?roots:[roots]).filter(root=>process.platform==='win32'&&path.isAbsolute(root)).map(root=>path.resolve(root)))]
    if(!selectedRoots.length)return []
    const maximum=Math.max(100,Math.min(10000,Math.floor(limits.maximumDirectories??3000)))
    const maximumDepth=Math.max(1,Math.min(8,Math.floor(limits.maximumDepth??5)))
    const skipped=new Set(['users','appdata','windows','windowsapps','system volume information','$recycle.bin','programdata','recovery','config.msi','documents','desktop','downloads','pictures','videos','music','contacts','favorites','onedrive'])
    const queue:[string,number][]=selectedRoots.map(root=>[root,0]),games:InstalledRigGame[]=[]
    const excluded=(limits.excludedDirectories??[]).filter(value=>path.isAbsolute(value)).map(value=>path.resolve(value).toLowerCase())
    let directories=0
    while(queue.length&&directories<maximum&&!this.deepScanCancelled){
      while((this.deepScanPaused||await limits.shouldPause?.())&&!this.deepScanCancelled){progress?.({directories,maximum,candidates:games.length,current:this.deepScanPaused?'Paused by user':'Paused for gameplay or recording',paused:true});await new Promise(resolve=>setTimeout(resolve,500))}
      if(this.deepScanCancelled)break
      const [folder,depth]=queue.shift()!;directories++
      if(excluded.some(value=>folder.toLowerCase()===value||folder.toLowerCase().startsWith(value+path.sep.toLowerCase())))continue
      progress?.({directories,maximum,candidates:games.length,current:folder,paused:false})
      let entries
      try{if((await lstat(folder)).isSymbolicLink())continue;entries=await readdir(folder,{withFileTypes:true})}catch{continue}
      const names=entries.filter(entry=>!entry.isSymbolicLink()).map(entry=>entry.name),lower=names.map(name=>name.toLowerCase())
      const exes=entries.filter(entry=>entry.isFile()&&/\.exe$/i.test(entry.name)&&!excludedExecutables.test(path.basename(entry.name,'.exe'))).slice(0,40)
      const corroborated=lower.includes('steam_appid.txt')||lower.includes('unityplayer.dll')||lower.includes('gameassembly.dll')||lower.includes('.egstore')||lower.some(name=>name.endsWith('.pak'))||entries.some(entry=>entry.isDirectory()&&/^binaries$/i.test(entry.name))
      if(corroborated&&exes.length){
        const installationId=`install-${installationIdentity('deep-scan',folder).replace(/^install-/,'')}`
        games.push({id:`local-${installationId.slice(8,16)}`,installationId,name:path.basename(folder)||folder,launcher:'manual',launchers:[],installPath:folder,installVerified:true,
          executableCandidates:exes.map(entry=>({name:path.basename(entry.name,'.exe'),path:path.join(folder,entry.name),certainty:'user-review' as const})),source:'deep-scan',confidence:'medium',requiresConfirmation:true})
      }
      if(depth<maximumDepth){for(const entry of entries){if(queue.length+directories<maximum&&entry.isDirectory()&&!entry.isSymbolicLink()&&!skipped.has(entry.name.toLowerCase()))queue.push([path.join(folder,entry.name),depth+1])}}
      await new Promise<void>(resolve=>setImmediate(resolve))
    }
    progress?.({directories,maximum,candidates:games.length,current:this.deepScanCancelled?'Cancelled':queue.length?'Directory limit reached':'Complete',paused:false})
    return mergeInstalledGames(games)
  }
  async adapterStatus(platform=process.platform,env:NodeJS.ProcessEnv=process.env):Promise<RigGameDiscoveryAdapter[]>{
    if(platform!=='win32')return launchers.map(launcher=>({launcher,support:launcher==='steam'||launcher==='epic'?'supported':'unavailable',available:false,reason:'Windows launcher discovery is only available on Windows.'}))
    const roots=this.steamRoots(env),epic=this.epicManifestRoot(env),ubisoft=this.ubisoftRoots(env),riot=this.riotRoot(env)
    const [steamAvailable,epicAvailable,ubisoftAvailable,riotAvailable]=await Promise.all([this.exists(roots),epic?this.exists([epic]):Promise.resolve(false),this.exists(ubisoft),riot?this.exists([riot]):Promise.resolve(false)])
    return launchers.map(launcher=>launcher==='steam'?{launcher,support:'supported',available:steamAvailable,reason:steamAvailable?'Reads Steam libraryfolders.vdf and per-library appmanifest_*.acf metadata.':'Steam install metadata was not found; additional user-selected Steam libraries can be scanned.'}
      :launcher==='epic'?{launcher,support:'supported',available:epicAvailable,reason:epicAvailable?'Reads Epic .item manifests and verifies installed directories.':'Epic manifest directory was not found.'}
        :launcher==='ubisoft'?{launcher,support:'partial',available:ubisoftAvailable,reason:unverifiedReasons.ubisoft!}
        :launcher==='riot'?{launcher,support:'partial',available:riotAvailable,reason:unverifiedReasons.riot!}
        :{launcher,support:'unavailable',available:false,reason:unverifiedReasons[launcher]??'No validated local adapter is available.'})
  }

  async quickScan(platform=process.platform,env:NodeJS.ProcessEnv=process.env,enabled:readonly RigGameLauncher[]=launchers,scope=unrestricted):Promise<RigGameDiscoveryResult>{
    if(this.scanning)throw Error('Discovery already active')
    this.scanning=true
    try{
    const [steam,epic,ubisoft,riot,adapters]=await Promise.all([enabled.includes('steam')?this.scanSteam(platform,env,scope):Promise.resolve([]),enabled.includes('epic')?this.scanEpic(platform,env,scope):Promise.resolve([]),enabled.includes('ubisoft')?this.scanUbisoft(platform,env,scope):Promise.resolve([]),enabled.includes('riot')?this.scanRiot(platform,env,scope):Promise.resolve([]),this.adapterStatus(platform,env)])
    return {games:mergeInstalledGames([...steam,...epic,...ubisoft,...riot]),adapters,scannedAt:Date.now()}
    }finally{this.scanning=false}
  }

  async scanUbisoft(platform=process.platform,env:NodeJS.ProcessEnv=process.env,scope=unrestricted):Promise<InstalledRigGame[]>{
    if(platform!=='win32')return []
    const games:InstalledRigGame[]=[]
    for(const root of this.ubisoftRoots(env)){
      let entries;try{entries=await readdir(root,{withFileTypes:true})}catch{continue}
      for(const entry of entries.filter(item=>item.isDirectory()&&!item.isSymbolicLink()).slice(0,1000)){
        const installPath=path.join(root,entry.name)
        if(!scope.running())break
        if(!scope.allowed(installPath))continue
        try{const children=await readdir(installPath,{withFileTypes:true}),executables=children.filter(item=>item.isFile()&&/\.exe$/i.test(item.name)&&!excludedExecutables.test(path.basename(item.name,'.exe'))).slice(0,40)
          const candidates=await Promise.all(executables.map(async item=>{const candidate={name:path.basename(item.name,'.exe'),path:path.join(installPath,item.name),certainty:'user-review' as const};try{return await plausibleGameBinary(candidate.path)?candidate:null}catch{return null}}))
          const valid=candidates.filter((candidate):candidate is NonNullable<typeof candidate>=>candidate!==null);if(!valid.length)continue
          const id=`ubisoft-local-${installationIdentity('ubisoft',installPath).slice(-8)}`
          games.push({id,installationId:installationIdentity(id,installPath),name:entry.name,launcher:'ubisoft',launchers:[{launcher:'ubisoft',id:entry.name}],installPath,installVerified:true,executableCandidates:valid,source:'documented-default-location',confidence:'medium',requiresConfirmation:true})
        }catch{/* inaccessible game folder */}
      }
    }
    return mergeInstalledGames(games)
  }

  async scanRiot(platform=process.platform,env:NodeJS.ProcessEnv=process.env,scope=unrestricted):Promise<InstalledRigGame[]>{
    if(platform!=='win32')return []
    const root=this.riotRoot(env);if(!root)return []
    const titles=[
      {id:'valorant',name:'VALORANT',directory:'VALORANT',executables:['live/VALORANT.exe','live/ShooterGame/Binaries/Win64/VALORANT-Win64-Shipping.exe']},
      {id:'league-of-legends',name:'League of Legends',directory:'League of Legends',executables:['Game/League of Legends.exe']},
      {id:'teamfight-tactics',name:'Teamfight Tactics',directory:'Teamfight Tactics',executables:['Live/TFTClient.exe','Live/TFT/Binaries/Win64/TFTClient-Win64-Shipping.exe']},
      {id:'legends-of-runeterra',name:'Legends of Runeterra',directory:'LoR',executables:['Live/Game/LoR.exe']},
      {id:'2xko',name:'2XKO',directory:'2XKO',executables:['Live/Lion.exe']},
    ]
    const games:InstalledRigGame[]=[]
    for(const title of titles){const installPath=path.join(root,title.directory),candidates=[] as InstalledRigGame['executableCandidates']
      if(!scope.running())break
      if(!scope.allowed(installPath))continue
      for(const relative of title.executables){const candidatePath=path.join(installPath,relative);try{if((await stat(candidatePath)).isFile())candidates.push({name:path.basename(candidatePath,'.exe'),path:candidatePath,certainty:'launcher-metadata'})}catch{/* documented candidate path is absent */}}
      if(!candidates.length)continue
      games.push({id:`riot-${title.id}`,installationId:installationIdentity(`riot-${title.id}`,installPath),name:title.name,launcher:'riot',launchers:[{launcher:'riot',id:title.id}],installPath,installVerified:true,executableCandidates:candidates,source:'documented-default-location',confidence:'verified',requiresConfirmation:true})
    }
    return mergeInstalledGames(games)
  }

  async scanSteam(platform=process.platform,env:NodeJS.ProcessEnv=process.env,scope=unrestricted):Promise<InstalledRigGame[]>{
    if(platform!=='win32')return []
    const roots=this.steamRoots(env),games:InstalledRigGame[]=[]
    for(const root of roots){
      let libraries=[root]
      try{libraries=parseSteamLibraryFolders(await manifest(path.join(root,'steamapps','libraryfolders.vdf')),root)}catch{/* library list may not exist yet */}
      for(const library of libraries.slice(0,32)){
        if(!/^[a-z]:\\/i.test(library)||library.includes('..'))continue
        if(!scope.running())break
        if(!scope.allowed(library))continue
        const appsPath=path.join(library,'steamapps')
        let entries
        try{entries=await readdir(appsPath,{withFileTypes:true})}catch{continue}
        for(const entry of entries.slice(0,5000)){
          if(!scope.running()||games.length>=2000)break
          const match=entry.name.match(/^appmanifest_(\d{1,12})\.acf$/i)
          if(!entry.isFile()||!match)continue
          try{
            const text=await manifest(path.join(appsPath,entry.name)),installDir=parseSteamInstallDir(text)
            if(!installDir||installDir.includes(':')||installDir==='.'||installDir.includes('..')||/[\\/]/.test(installDir))continue
            const installPath=path.join(library,'steamapps','common',installDir),game=parseSteamAppManifest(text,installPath)
            if(game&&scope.allowed(installPath)&&game.id===`steam-${match[1]}`){
              const verified=await this.verifyInstallation(game)
              games.push(verified)
              scope.found?.(verified)
            }
          }catch{/* Ignore malformed metadata and inaccessible installations. */}
        }
      }
    }
    return mergeInstalledGames(games).slice(0,2000)
  }

  async scanEpic(platform=process.platform,env:NodeJS.ProcessEnv=process.env,scope=unrestricted):Promise<InstalledRigGame[]>{
    if(platform!=='win32')return []
    const root=this.epicManifestRoot(env)
    if(!root)return []
    let entries
    try{entries=await readdir(root,{withFileTypes:true})}catch{return []}
    const games:InstalledRigGame[]=[]
    for(const entry of entries.slice(0,5000)){
      if(!scope.running()||games.length>=2000)break
      if(!entry.isFile()||!entry.name.toLowerCase().endsWith('.item'))continue
      try{
        const parsed=parseEpicManifest(await manifest(path.join(root,entry.name)))
        if(!parsed||!originalLocal(parsed.installPath)||!scope.allowed(parsed.installPath)||parsed.executableCandidates.some(c=>!scope.allowed(c.path)))continue
        const verified=await this.verifyInstallation(parsed)
        games.push(verified)
        scope.found?.(verified)
      }catch{/* Ignore malformed, incomplete or inaccessible manifests. */}
    }
    return mergeInstalledGames(games).slice(0,2000)
  }

  private async verifyInstallation(game:InstalledRigGame):Promise<InstalledRigGame>{
    try{if(!(await stat(game.installPath)).isDirectory())return game}catch{return game}
    let candidates=game.executableCandidates.filter(candidate=>originalLocal(candidate.path)&&path.isAbsolute(candidate.path)&&candidate.path.toLowerCase().startsWith(path.resolve(game.installPath).toLowerCase()+path.sep.toLowerCase()))
    candidates=await Promise.all(candidates.map(async candidate=>{try{return await stat(candidate.path).then(info=>info.isFile()?candidate:null)}catch{return null}})).then(values=>values.filter((v):v is NonNullable<typeof v>=>v!==null))
    if(!candidates.length){
      try{const children=await readdir(game.installPath,{withFileTypes:true});candidates=await Promise.all(children.filter(item=>item.isFile()&&item.name.toLowerCase().endsWith('.exe')&&!excludedExecutables.test(path.basename(item.name,'.exe'))).slice(0,20).map(async item=>{
        const candidate={name:path.basename(item.name,'.exe'),path:path.join(game.installPath,item.name),certainty:'user-review' as const}
        try{return await plausibleGameBinary(candidate.path)?candidate:null}catch{return null}
      })).then(values=>values.filter((v):v is NonNullable<typeof v>=>v!==null))}catch{/* No safe candidate in the game root. */}
    }
    return {...game,installVerified:true,executableCandidates:candidates,confidence:'verified',requiresConfirmation:true}
  }
  private steamRoots(env:NodeJS.ProcessEnv){return [...new Set([env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter((v):v is string=>Boolean(v)).map(v=>path.join(v,...(v===env.LOCALAPPDATA?['Programs','Steam']:['Steam']))))]}
  private ubisoftRoots(env:NodeJS.ProcessEnv){const root=env['ProgramFiles(x86)']??env.ProgramFiles;return root?[path.join(root,'Ubisoft','Ubisoft Game Launcher','games')]:[]}
  private riotRoot(env:NodeJS.ProcessEnv){const configured=env.SystemDrive;const base=configured?(path.isAbsolute(configured)?configured:`${configured}\\`):path.parse(env.SystemRoot??'').root;return base?path.join(base,'Riot Games'):null}
  private epicManifestRoot(env:NodeJS.ProcessEnv){const root=env.PROGRAMDATA??env.ProgramData;return root?path.join(root,'Epic','EpicGamesLauncher','Data','Manifests'):null}
  private async exists(paths:string[]){for(const value of paths){try{await access(value);return true}catch{/* keep checking */}}return false}
}
