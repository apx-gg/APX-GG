import type {InstalledRigGame as Game} from '../rig/installedGames.ts'
import type {RigGameDiscoverySettings as Settings} from '../rig/gameDiscoverySettings.ts'
import type {RigGameProfile} from '../rig/gameProfiles.ts'
import {installationIdentity} from '../rig/installedGames.ts'
import {label,normalize,register,steam,validExe} from './registry.ts'

const pathKey=(s:string)=>s.replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
export function excluded(file:string,s:Settings){
 return s.excludedDirectories.some(dir=>(pathKey(file)+'\\').startsWith(pathKey(dir)+'\\'))
}
export function permitted(g:Game,s:Settings){
 return s.enabledLaunchers.includes(g.launcher)&&!s.ignoredGameIds.some(id=>id===g.id||id===g.installationId||g.executableCandidates.some(e=>e.name.toLowerCase()===id.toLowerCase().replace(/\.exe$/,''))||g.launchers.some(l=>l.id===id))&&
 ![g.installPath,...g.executableCandidates.map(e=>e.path)].some(p=>excluded(p,s))
}
export function classify(g:Game){
 if(!g.installVerified||g.confidence!=='verified'||!label(g.name)||!['launcher-manifest','documented-default-location'].includes(g.source))return 'review'
 if(g.launcher==='steam'&&['228980','431960'].includes(g.launchers[0]?.id))return 'ignore'
 const known=g.launcher==='steam'&&Object.values(steam).includes(g.launchers[0]?.id)
 const exe=g.executableCandidates.length===1?g.executableCandidates[0]:undefined
 const match=exe&&pathKey(exe.path).endsWith('\\'+exe.name.toLowerCase()+'.exe')&&(exe.certainty==='launcher-metadata'||normalize(exe.name)===normalize(g.name)||
  (g.id==='steam-714010'&&exe.name.toLowerCase()==='aimlab_tb'))
 if(match&&exe&&validExe(exe.path)&&pathKey(exe.path).startsWith(pathKey(g.installPath)+'\\')&&
   !/(crashhandler|crashreport|uninstall|redist|setup|launcher|anticheat|updater)/i.test(exe.name))return 'profile'
 return known||g.launcher==='epic'||g.launcher==='riot'?'listing':'review'
}
export function titleId(g:Game){
 return Object.keys(steam).find(k=>g.launcher==='steam'&&steam[k]===g.launchers[0]?.id)??installationIdentity(g.launcher,g.launchers[0]?.id??g.id)
}
export function needsReview(g:Game,profiles:RigGameProfile[]){
 return !profiles.some(p=>p.primaryExecutablePath&&g.executableCandidates.some(exe=>
   pathKey(exe.path)===pathKey(p.primaryExecutablePath!)))
}
export function additions(games:Game[],existing:RigGameProfile[],registered:Record<string,boolean>){
 const profiles=[...existing]
 for(const g of games){
  if(classify(g)!=='profile'||profiles.length>=100)continue
  const file=g.executableCandidates[0].path
  const same=profiles.find(p=>p.launcherAssociations?.some(a=>g.launchers.some(b=>a.launcher===b.launcher&&a.id===b.id)))
  if(same&&(!same.id.startsWith('discovered-')||registered[same.id]!==false||same.autoBoostApproved||same.allowPlan!==false||same.collectFrames||same.target||same.guard||same.conditions||same.artworkDataUrl||same.preset!=='balanced'||same.performanceGoal!=='balanced'||same.associatedExecutablePaths?.length||same.name!==g.name))continue
  try{
   const p=register(g,g.name,file,profiles)
   p.id='discovered-'+crypto.randomUUID()
   p.libraryGameId=titleId(g)
   p.allowPlan=false
   // A relocated binary never inherits a prior launch grant or optimization scope.
   if(same)profiles[profiles.indexOf(same)]=p
   else profiles.push(p)
  }catch{/* Existing executable ownership wins. */}
 }
 return profiles
}
