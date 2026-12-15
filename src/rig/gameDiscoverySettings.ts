import type {RigGameLauncher} from './installedGames.ts'

export type RigGameDiscoverySettings={
  automaticQuickScan:boolean;startupRefresh:boolean;liveNotifications:boolean
  enabledLaunchers:RigGameLauncher[];libraryLocations:string[];excludedDirectories:string[];ignoredGameIds:string[]
  maximumDirectories:number;maximumDepth:number
}
export const DEFAULT_RIG_GAME_DISCOVERY:RigGameDiscoverySettings={automaticQuickScan:false,startupRefresh:false,liveNotifications:false,
  enabledLaunchers:['steam','epic'],libraryLocations:[],excludedDirectories:[],ignoredGameIds:[],maximumDirectories:3000,maximumDepth:5}
const launchers=new Set<RigGameLauncher>(['steam','epic','ubisoft','ea','battlenet','riot','xbox','gog','rockstar','minecraft','manual'])
const winPath=/^(?:[a-z]:\\|\\\\)[^\u0000-\u001f]{1,1020}$/i
function paths(v:unknown){return Array.isArray(v)?[...new Set(v.filter((item):item is string=>typeof item==='string'&&winPath.test(item)))].slice(0,40):[]}
function ids(v:unknown){return Array.isArray(v)?[...new Set(v.filter((item):item is string=>typeof item==='string'&&item.length>0&&item.length<=200))].slice(0,500):[]}
export function normalizeRigGameDiscoverySettings(value:unknown):RigGameDiscoverySettings{
  if(!value||typeof value!=='object'||Array.isArray(value))return structuredClone(DEFAULT_RIG_GAME_DISCOVERY)
  const v=value as Record<string,unknown>
  const enabledLaunchers=Array.isArray(v.enabledLaunchers)?[...new Set(v.enabledLaunchers.filter((id):id is RigGameLauncher=>typeof id==='string'&&launchers.has(id as RigGameLauncher)))]:DEFAULT_RIG_GAME_DISCOVERY.enabledLaunchers
  return {automaticQuickScan:v.automaticQuickScan===true,startupRefresh:v.startupRefresh===true,liveNotifications:v.liveNotifications===true,enabledLaunchers,
    libraryLocations:paths(v.libraryLocations),excludedDirectories:paths(v.excludedDirectories),ignoredGameIds:ids(v.ignoredGameIds),
    maximumDirectories:Number.isInteger(v.maximumDirectories)?Math.max(100,Math.min(10000,Number(v.maximumDirectories))):3000,
    maximumDepth:Number.isInteger(v.maximumDepth)?Math.max(1,Math.min(8,Number(v.maximumDepth))):5}
}
export function validateRigGameDiscoverySettings(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Invalid game discovery preferences.')
  const raw=value as Record<string,unknown>
  for(const key of ['automaticQuickScan','startupRefresh','liveNotifications'])if(key in raw&&typeof raw[key]!=='boolean')throw new TypeError(`Invalid ${key} preference.`)
  for(const key of ['enabledLaunchers','libraryLocations','excludedDirectories','ignoredGameIds'])if(key in raw&&!Array.isArray(raw[key]))throw new TypeError(`Invalid ${key} setting.`)
  if('maximumDirectories'in raw&&(!Number.isInteger(raw.maximumDirectories)||Number(raw.maximumDirectories)<100||Number(raw.maximumDirectories)>10000))throw new TypeError('Invalid maximum directory count.')
  if('maximumDepth'in raw&&(!Number.isInteger(raw.maximumDepth)||Number(raw.maximumDepth)<1||Number(raw.maximumDepth)>8))throw new TypeError('Invalid maximum scan depth.')
  const result=normalizeRigGameDiscoverySettings(raw)
  if(result.enabledLaunchers.length!==(Array.isArray(raw.enabledLaunchers)?new Set(raw.enabledLaunchers).size:result.enabledLaunchers.length))throw new TypeError('Unknown game launcher adapter.')
  return result
}
