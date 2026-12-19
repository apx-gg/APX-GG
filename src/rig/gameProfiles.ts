import {validLimits,type GuardLimits} from './frameGuard.ts'
import {validTarget,type Target} from './targets.ts'
import { conditions, type Conditions } from './lab.ts'
import type { RigProcessInfo } from './processes.ts'

export type RigGamePreset = 'competitive' | 'balanced' | 'quality' | 'creator' | 'custom'
export type RigGameProfile = {
  id: string
  libraryGameId?: string
  name: string
  executableNames: string[]
  installationDirectory?: string
  primaryExecutablePath?: string
  associatedExecutablePaths?: string[]
  launcherAssociations?: {launcher:string;id:string}[]
  artworkDataUrl?: string
  preset: RigGamePreset
  performanceGoal: 'competitive' | 'casual' | 'balanced' | 'visual-quality' | 'gaming-recording' | 'content-creation' | 'battery-efficiency' | 'custom'
  guard?:GuardLimits
  target?:Target
  displayId?: string
  conditions?: Conditions
  allowPlan?: boolean
  collectFrames?: boolean
  autoBoostApproved: boolean
}

const presets = new Set<RigGamePreset>(['competitive', 'balanced', 'quality', 'creator', 'custom'])
const goals = new Set<RigGameProfile['performanceGoal']>(['competitive', 'casual', 'balanced', 'visual-quality', 'gaming-recording', 'content-creation', 'battery-efficiency', 'custom'])
const idPattern = /^[a-z0-9][a-z0-9-]{2,99}$/
const executablePattern = /^[a-z0-9][a-z0-9._-]{0,119}$/i
const windowsPathPattern = /^(?:[a-z]:\\|\\\\)[^\u0000-\u001f]{1,1020}$/i

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)) }
function normalizeExecutable(value: string) { return value.trim().replace(/\.exe$/i, '').toLowerCase() }

export function normalizeRigGameProfiles(value: unknown): RigGameProfile[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const profiles: RigGameProfile[] = []
  for (const raw of value.slice(0, 100)) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !idPattern.test(raw.id) || seen.has(raw.id)
      || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80
      || !Array.isArray(raw.executableNames) || raw.executableNames.length > 20
      || raw.executableNames.some(name => typeof name !== 'string' || !executablePattern.test(name.replace(/\.exe$/i, '')))
      || !presets.has(raw.preset as RigGamePreset) || !goals.has(raw.performanceGoal as RigGameProfile['performanceGoal'])
      || typeof raw.autoBoostApproved !== 'boolean') continue
    const executableNames = [...new Set((raw.executableNames as string[]).map(normalizeExecutable).filter(Boolean))]
    if (!executableNames.length) continue
    const installationDirectory=typeof raw.installationDirectory==='string'&&windowsPathPattern.test(raw.installationDirectory)?raw.installationDirectory:undefined
    const primaryExecutablePath=typeof raw.primaryExecutablePath==='string'&&windowsPathPattern.test(raw.primaryExecutablePath)&&/\.exe$/i.test(raw.primaryExecutablePath)?raw.primaryExecutablePath:undefined
    const associatedExecutablePaths=Array.isArray(raw.associatedExecutablePaths)?[...new Set(raw.associatedExecutablePaths.filter((v):v is string=>typeof v==='string'&&windowsPathPattern.test(v)&&/\.exe$/i.test(v)))].slice(0,20):[]
    const launcherAssociations=Array.isArray(raw.launcherAssociations)?raw.launcherAssociations.filter((v):v is {launcher:string;id:string}=>isRecord(v)&&typeof v.launcher==='string'&&v.launcher.length<=30&&typeof v.id==='string'&&v.id.length<=200).slice(0,20):[]
    const artworkDataUrl=typeof raw.artworkDataUrl==='string'&&raw.artworkDataUrl.length<=3_000_000&&/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(raw.artworkDataUrl)?raw.artworkDataUrl:undefined
    seen.add(raw.id)
    const snapshot = conditions(raw.conditions)
    profiles.push({ ...(typeof raw.libraryGameId==='string'&&/^[a-z0-9][a-z0-9_-]{0,100}$/.test(raw.libraryGameId)?{libraryGameId:raw.libraryGameId}:{}), ...(validLimits(raw.guard)?{guard:raw.guard}:{}), ...(validTarget(raw.target)?{target:raw.target}:{}), ...(typeof raw.displayId==='string'&&raw.displayId.length<=200?{displayId:raw.displayId}:{}), ...(installationDirectory?{installationDirectory}:{}),...(primaryExecutablePath?{primaryExecutablePath}:{}),...(associatedExecutablePaths.length?{associatedExecutablePaths}:{}),...(launcherAssociations.length?{launcherAssociations}:{}),...(artworkDataUrl?{artworkDataUrl}:{}), ...(snapshot ? {conditions:snapshot} : {}), id: raw.id, name: raw.name.trim(), executableNames, preset: raw.preset as RigGamePreset,
      performanceGoal: raw.performanceGoal as RigGameProfile['performanceGoal'], ...(raw.allowPlan === false ? { allowPlan: false } : {}), ...(raw.collectFrames === true ? { collectFrames: true } : {}), autoBoostApproved: raw.autoBoostApproved })
  }
  return profiles
}

export function validateRigGameProfilesPatch(value: unknown): RigGameProfile[] {
  if (!Array.isArray(value) || value.length > 100) throw new TypeError('Invalid game profiles.')
  const normalized = normalizeRigGameProfiles(value)
  if (normalized.length !== value.length) throw new TypeError('Game profiles contain invalid or duplicate entries.')
  return normalized
}

/** Automatic profiles require a matching path. Manual name associations remain supported. */
export function detectRunningRigGames(profiles: readonly RigGameProfile[], processes: readonly RigProcessInfo[]) {
  const running = new Set(processes.map(process => normalizeExecutable(process.name)).filter(Boolean))
  const paths=new Set(processes.map(process=>process.executablePath?.replaceAll('/','\\').toLowerCase()).filter((value):value is string=>!!value))
  return profiles.map(profile => ({ profile, running: (!profile.id.startsWith('discovered-')&&profile.executableNames.some(name => running.has(name)))||[profile.primaryExecutablePath,...(profile.associatedExecutablePaths??[])].some(value=>!!value&&paths.has(value.replaceAll('/','\\').toLowerCase())) }))
}
