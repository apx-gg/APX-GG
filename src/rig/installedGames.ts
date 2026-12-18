export type RigGameLauncher='steam'|'epic'|'ubisoft'|'ea'|'battlenet'|'riot'|'xbox'|'gog'|'rockstar'|'minecraft'|'manual'
export type GameExecutableCandidate={name:string;path:string;certainty:'launcher-metadata'|'user-review'}
export type InstalledRigGame={
  /** Stable title identity, independent of the install path. */
  id:string
  /** Stable identity for one installation; distinct installs remain separate. */
  installationId:string
  name:string
  launcher:RigGameLauncher
  launchers:{launcher:RigGameLauncher;id:string}[]
  installPath:string
  installVerified:boolean
  executableCandidates:GameExecutableCandidate[]
  source:'launcher-manifest'|'documented-default-location'|'deep-scan'|'manual'
  confidence:'verified'|'high'|'medium'|'low'
  requiresConfirmation:boolean
}
export type RigGameDiscoveryAdapter={launcher:RigGameLauncher;support:'supported'|'partial'|'unavailable';available:boolean;reason:string}
export type RigGameDiscoveryResult={registered?:Record<string,boolean>;games:InstalledRigGame[];adapters:RigGameDiscoveryAdapter[];scannedAt:number}

function normalizedPath(value:string){return value.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase()}
function shortHash(value:string){let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return (hash>>>0).toString(16).padStart(8,'0')}
export function installationIdentity(launcherId:string,installPath:string){return `install-${shortHash(normalizedPath(installPath))}-${shortHash(launcherId.toLowerCase())}`}

export function parseSteamLibraryFolders(text:string,primarySteamPath:string):string[]{
  const libraries=new Set([primarySteamPath])
  const block=/"\d+"\s*\{\s*"path"\s+"((?:[^"\\]|\\.)*)"/gi
  for(const match of text.matchAll(block))libraries.add(match[1]!.replace(/\\\\/g,'\\'))
  const legacy=/"\d+"\s+"([A-Za-z]:\\\\[^"\r\n]+)"/g
  for(const match of text.matchAll(legacy))libraries.add(match[1]!.replace(/\\\\/g,'\\'))
  return [...libraries]
}
export function parseSteamAppManifest(text:string,installPath:string):InstalledRigGame|null{
  const appId=text.match(/"appid"\s+"(\d{1,12})"/i)?.[1]
  const name=text.match(/"name"\s+"((?:[^"\\]|\\.)*)"/i)?.[1]
  if(!appId||!name?.trim())return null
  const id=`steam-${appId}`
  return {id,installationId:installationIdentity(id,installPath),name:name.replaceAll('\\"','"').trim(),launcher:'steam',launchers:[{launcher:'steam',id:appId}],installPath,
    installVerified:false,executableCandidates:[],source:'launcher-manifest',confidence:'medium',requiresConfirmation:true}
}
export function parseSteamInstallDir(text:string):string|null{
  const name=text.match(/"installdir"\s+"((?:[^"\\]|\\.)*)"/i)?.[1]
  return name?.trim()||null
}

/** Parse only explicit fields from an Epic .item launcher manifest. */
export function parseEpicManifest(text:string):InstalledRigGame|null{
  let value:unknown
  try{value=JSON.parse(text)}catch{return null}
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const item=value as Record<string,unknown>
  const appName=typeof item.AppName==='string'?item.AppName.trim():''
  const title=typeof item.DisplayName==='string'&&item.DisplayName.trim()?item.DisplayName.trim():appName
  const installPath=typeof item.InstallLocation==='string'?item.InstallLocation.trim():''
  const catalogItem=typeof item.CatalogItemId==='string'?item.CatalogItemId.trim():''
  const namespace=typeof item.CatalogNamespace==='string'?item.CatalogNamespace.trim():''
  const artifact=typeof item.ArtifactId==='string'?item.ArtifactId.trim():''
  const executable=typeof item.LaunchExecutable==='string'?item.LaunchExecutable.trim():''
  if(!appName||!title||!installPath||!catalogItem||item.bIsIncompleteInstall===true||item.bIsApplication===false)return null
  const launcherId=[namespace,catalogItem,artifact||appName].filter(Boolean).join(':')
  const id=`epic-${shortHash(launcherId.toLowerCase())}`
  const candidate=executable&&!/^(?:[\\/]|[A-Za-z]:)/.test(executable)&&!executable.split(/[\\/]/).some(part=>part==='..')
    ?[{name:executable.split(/[\\/]/).at(-1)!.replace(/\.exe$/i,''),path:`${installPath.replace(/[\\/]$/,'')}\\${executable.replace(/\//g,'\\')}`,certainty:'launcher-metadata' as const}]:[]
  return {id,installationId:installationIdentity(launcherId,installPath),name:title,launcher:'epic',launchers:[{launcher:'epic',id:launcherId}],installPath,
    installVerified:false,executableCandidates:candidate,source:'launcher-manifest',confidence:'medium',requiresConfirmation:true}
}

export function mergeInstalledGames(games:readonly InstalledRigGame[]):InstalledRigGame[]{
  const byInstallation=new Map<string,InstalledRigGame>()
  for(const game of games){
    if(!game.id||!game.installationId||!game.name||!game.installPath)continue
    const key=normalizedPath(game.installPath)
    const old=byInstallation.get(key)
    if(!old){byInstallation.set(key,game);continue}
    const launchers=[...old.launchers,...game.launchers].filter((entry,index,all)=>all.findIndex(other=>other.launcher===entry.launcher&&other.id===entry.id)===index)
    const executableCandidates=[...old.executableCandidates,...game.executableCandidates].filter((entry,index,all)=>all.findIndex(other=>normalizedPath(other.path)===normalizedPath(entry.path))===index)
    byInstallation.set(key,{...old,launchers,executableCandidates,installVerified:old.installVerified||game.installVerified,confidence:old.confidence==='verified'||game.confidence==='verified'?'verified':old.confidence==='high'||game.confidence==='high'?'high':old.confidence,requiresConfirmation:old.requiresConfirmation&&game.requiresConfirmation})
  }
  return [...byInstallation.values()].sort((left,right)=>left.name.localeCompare(right.name))
}
