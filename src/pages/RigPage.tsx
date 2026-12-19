import {hardwareCard} from '../intel/deviceEvidence.ts'
import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {label} from '../intel/ecosystem.ts'
import '../rig/workspace.css'
import {needsReview} from '../library/discovery.ts'
import {useDiscovery,syncDiscoverySettings,statusText} from '../library/AutomaticDiscovery.tsx'
import {quickScan} from '../library/shared.ts'
import {useResourcePolicy} from '../resourcePolicy.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import {AdaptiveWorkspace} from '../rig/AdaptiveWorkspace.tsx'
import {ReceiptHistory} from '../rig/ReceiptHistory.tsx'
import {GuardWorkspace} from '../rig/GuardWorkspace.tsx'
import {guardMessage} from '../rig/frameGuard.ts'
import {defaults,validLimits} from '../rig/frameGuard.ts'
import {ResourceMonitor} from '../rig/ResourceMonitor.tsx'
import {RigGuide} from '../rig/RigGuide.tsx'
import {DriverIntelligence} from '../rig/DriverIntelligence.tsx'
import {StabilityLab} from '../rig/StabilityLab.tsx'
import {HardwareTuning} from '../rig/HardwareTuning.tsx'
import {OptimizationCenter} from '../rig/OptimizationCenter.tsx'
import {TargetControl} from '../rig/TargetControl.tsx'
import { Lab } from '../rig/Lab.tsx'
import { OptimizationMemory } from '../rig/OptimizationMemory.tsx'
import { Link,useLocation } from 'react-router-dom'
import {useAuth} from '../context/AuthContext.tsx'
import { Activity, ClipboardList, Cpu, Gauge, HardDrive, LayoutDashboard, ListChecks, Monitor, RefreshCw, Search, Settings2, ShieldCheck, Thermometer, Workflow } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { recommendStudioOutput, studioMediaBudget } from '../studio/recordingProfile.ts'
import { StudioOutputControls } from '../studio/StudioOutputControls.tsx'
import { StudioNativeAudioControls } from '../studio/StudioNativeAudioControls.tsx'
import { DEFAULT_STUDIO_SETTINGS, STUDIO_REPLAY_DURATIONS, type RigAdvancedLayout, type RigGraphHistorySeconds, type RigGraphMetric, type RigInterfaceMode, type StudioRigConfiguration, type StudioRigSnapshot, type StudioSettings, type StudioSnapshot } from '../studio/types.ts'
import { field, primaryButton, secondaryButton } from '../styles/ui.ts'
import { buildSanitizedRigReport, deriveRigFindings } from '../rig/diagnostics.ts'
import type { RigDiagnosticFinding } from '../rig/diagnostics.ts'
import { normalizeRigDashboardPreferences, rigMetricPath, RIG_GRAPH_METRICS, selectRigGraphSamples, summarizeRigMetric, type RigDashboardPreferences } from '../rig/dashboard.ts'
import type { AuditField, SystemConfigurationSnapshot } from '../rig/systemAudit.ts'
import type { OptimizationTransaction } from '../rig/optimizationActions.ts'
import type { RigStartupEntry } from '../rig/startup.ts'
import { detectRunningRigGames, type RigGameProfile } from '../rig/gameProfiles.ts'
import { resolveDisplay } from '../rig/targets.ts'
import type { InstalledRigGame, RigGameDiscoveryAdapter } from '../rig/installedGames.ts'
import { buildRigRecommendations } from '../rig/recommendations.ts'

type Mode = 'rig' | 'hardware' | 'performance' | 'processes' | 'thermals' | 'displays' | 'diagnostics' | 'recording' | 'replay' | 'storage' | 'capabilities' | 'configuration' | 'system-audit' | 'startup' | 'games' | 'lab' | 'memory' | 'guard' | 'receipts' | 'drivers' | 'stability' | 'tuning' | 'resources' | 'center' | 'adaptive'
const gib = (bytes: number | null | undefined) => bytes == null ? 'Unavailable' : `${(bytes / 1024 ** 3).toFixed(1)} GiB`
const percent = (value: number | null | undefined) => value == null ? 'Unavailable' : `${value.toFixed(1)}%`
const formatThroughput = (value: number | null | undefined) => value == null ? 'Unavailable'
  : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MiB/s` : `${(value / 1024).toFixed(1)} KiB/s`
const sumAvailable = (values: (number | null | undefined)[]) => values.some(value => value != null) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
const maxAvailable = (values: (number | null | undefined)[]) => values.some(value => value != null) ? Math.max(...values.filter((value): value is number => value != null)) : null
const rigGraphLabel = (metric: RigGraphMetric) => ({ cpu: 'System CPU', memory: 'System memory used', gpu: 'GPU utilization', vram: 'Dedicated VRAM',
  encoder: 'GPU encoder', temperature: 'GPU temperature', disk: 'Disk throughput', network: 'Network throughput' })[metric]
function formatRigGraphValue(metric: RigGraphMetric, value: number | null, temperatureUnit: 'celsius' | 'fahrenheit') {
  if (value == null) return 'Unavailable'
  if (metric === 'memory' || metric === 'cpu' || metric === 'gpu' || metric === 'encoder' || metric === 'vram') return `${value.toFixed(1)}%`
  if (metric === 'temperature') return `${(temperatureUnit === 'fahrenheit' ? value * 9 / 5 + 32 : value).toFixed(1)} °${temperatureUnit === 'fahrenheit' ? 'F' : 'C'}`
  return formatThroughput(value)
}

type RigGraphPresentation = 'none' | 'compact' | 'full' | 'combined'
const rigDensityClass = (density: 'compact' | 'comfortable') => density === 'compact' ? 'is-compact' : 'is-comfortable'
const auditStatusLabel = (status: string) => ({ available: 'Available', 'not-configured': 'Not configured', inaccessible: 'Inaccessible', unsupported: 'Unsupported', unavailable: 'Unavailable' }[status] ?? 'Unavailable')
function auditFields(snapshot: SystemConfigurationSnapshot): { title: string; field: AuditField<unknown> }[] {
  return [
    ['Windows Game Mode', snapshot.gameMode], ['Hardware GPU scheduling', snapshot.gpuScheduling], ['Background game recording', snapshot.backgroundRecording],
    ['Active power plan', snapshot.activePowerPlan], ['Available power plans', snapshot.availablePowerPlans], ['Application graphics preferences', snapshot.graphicsPreferences],
    ['GPU drivers', snapshot.gpuDrivers], ['Active displays', snapshot.activeDisplays], ['Supported display modes', snapshot.supportedDisplayModes],
    ['Startup applications', snapshot.startupApplications], ['Virtual memory', snapshot.virtualMemory], ['Memory pressure', snapshot.memoryPressurePercent],
    ['APX resource use', snapshot.backgroundResources], ['Storage contention', snapshot.storageContention], ['Recording applications', snapshot.concurrentRecordingApplications],
    ['Pending restart', snapshot.pendingSystemRestart], ['Power source', snapshot.powerSource],
  ] as unknown as { title: string; field: AuditField<unknown> }[]
}

export function RigPanel({ onReading, mode, simpleMode = false, graphPresentation = 'none', graphHistorySeconds = 60, graphUpdateSeconds = 1, visibleGraphs = ['cpu', 'memory'], graphColors = { cpu: '#dc143c', memory: '#7ea7ff' }, showGrid = true, showTooltips = true, temperatureUnit = 'celsius', backgroundMonitoring = false, editDashboard = false, dashboardOrder, cardSizes, onDashboardOrderChange, onCardSizesChange, openLab, openMemory, focusRunId }: {
  onReading?:(s:StudioRigSnapshot)=>void
  mode: Mode
  simpleMode?: boolean
  graphPresentation?: RigGraphPresentation
  graphHistorySeconds?: RigGraphHistorySeconds
  graphUpdateSeconds?: 1 | 2 | 5
  visibleGraphs?: RigGraphMetric[]
  graphColors?: Partial<Record<RigGraphMetric, string>>
  showGrid?: boolean
  showTooltips?: boolean
  temperatureUnit?: 'celsius' | 'fahrenheit'
  backgroundMonitoring?: boolean
  editDashboard?: boolean
  dashboardOrder?: string[]
  cardSizes?: Record<string, 'small' | 'wide'>
  onDashboardOrderChange?: (order: string[]) => void
  onCardSizesChange?: (sizes: Record<string, 'small' | 'wide'>) => void
  openLab?: (runId?: string) => void
  openMemory?: () => void
  focusRunId?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [snapshot, setSnapshot] = useState<StudioRigSnapshot | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [working, setWorking] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const refreshRef = useRef<((force?: boolean) => Promise<void>) | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const [processQuery, setProcessQuery] = useState('')
  const [processSort, setProcessSort] = useState<'cpu' | 'memory'>('cpu')
  const [reportPreview, setReportPreview] = useState('')
  const [benchmarkSize, setBenchmarkSize] = useState<16 | 32 | 64 | 128>(16)
  const [benchmarking, setBenchmarking] = useState(false)
  const [benchmarkResult, setBenchmarkResult] = useState<NonNullable<StudioRigSnapshot['benchmarkResult']> | null>(null)
  const [systemAudit, setSystemAudit] = useState<SystemConfigurationSnapshot | null>(null)
  const [auditBusy, setAuditBusy] = useState(false)
  const [optimizationBusy, setOptimizationBusy] = useState(false)
  const [optimizationHistory, setOptimizationHistory] = useState<OptimizationTransaction[]>([])
  const [startupEntries, setStartupEntries] = useState<RigStartupEntry[]>([])
  const [startupBusy, setStartupBusy] = useState(false)
  const [startupQuery, setStartupQuery] = useState('')
  const [gameNameDraft, setGameNameDraft] = useState('')
  const [gameExecutablesDraft, setGameExecutablesDraft] = useState('')
  const [gameInstallationDraft,setGameInstallationDraft]=useState('')
  const [gameExecutablePaths,setGameExecutablePaths]=useState<{path:string;name:string}[]>([])
  const [gameArtworkDraft,setGameArtworkDraft]=useState<string|undefined>()
  const [gameLauncherDraft,setGameLauncherDraft]=useState<{launcher:string;id:string}[]>([])
  const [editingGameId,setEditingGameId]=useState<string|null>(null)
  const [gameSearch,setGameSearch]=useState('')
  const hubLocation=useLocation(),hubUser=useAuth().user
  const visitedHub=useRef('')
  const [gameLauncherFilter,setGameLauncherFilter]=useState('all')
  const [gameLibraryView,setGameLibraryView]=useState<'grid'|'list'>('grid')
  const [gameSort,setGameSort]=useState<'name'|'recent'>('name')
  const [dismissedGameCandidates,setDismissedGameCandidates]=useState<string[]>([])
  const [installedGames, setInstalledGames] = useState<InstalledRigGame[]>([])
  const [gameAdapters, setGameAdapters] = useState<RigGameDiscoveryAdapter[]>([])
  const [gameScanBusy, setGameScanBusy] = useState(false)
  const [deepScanProgress, setDeepScanProgress] = useState<{directories:number;maximum:number;candidates:number;current:string;paused:boolean}|null>(null)
  const [graphsPaused, setGraphsPaused] = useState(false)
  const [pausedHistory, setPausedHistory] = useState<NonNullable<StudioRigSnapshot['resourceHistory']>>([])
  const [graphResetAt, setGraphResetAt] = useState(0)
  const [graphNow, setGraphNow] = useState(0)
  const [expandedGraph, setExpandedGraph] = useState(false)
  const benchmarkOwns = useRef(false)
  const ownsCalibration = useRef(false)
  const startupDiscoveryChecked=useRef(false)
  const automatic=useDiscovery()
  useEffect(()=>desktopBridge.studio.onRigGameScanProgress(setDeepScanProgress),[])
  useEffect(() => {
    if (mode !== 'system-audit' && mode !== 'configuration' && mode !== 'startup') return
    let live = true
    setAuditBusy(true)
    const scan = mode === 'startup' ? Promise.all([desktopBridge.studio.getRigStartupEntries(), desktopBridge.studio.getRigOptimizationHistory()])
      .then(([entries, history]) => { if (live) { setStartupEntries(entries); setOptimizationHistory(history) } })
      : mode === 'configuration' ? Promise.all([desktopBridge.studio.scanSystemConfiguration(), desktopBridge.studio.getRigOptimizationHistory()])
      .then(([value, history]) => { if (live) { setSystemAudit(value); setOptimizationHistory(history) } })
      : desktopBridge.studio.scanSystemConfiguration().then(value => { if (live) setSystemAudit(value) })
    void scan
      .catch(cause => { if (live) setError(cause instanceof Error ? cause.message : 'System configuration scan failed.') })
      .finally(() => { if (live) setAuditBusy(false) })
    return () => { live = false }
  }, [mode])
  const rendererRefreshMs = mode === 'guard' || mode === 'performance' || graphPresentation !== 'none' ? graphUpdateSeconds * 1000 : mode === 'tuning' ? 1500 : mode === 'processes' ? 2000 : 4500
  useEffect(() => {
    if (!desktopBridge.isAvailable) return
    let live = true
    let running = false
    let generation=0
    const isForeground = () => !document.hidden && document.hasFocus()
    const syncRigMonitoring = () => void desktopBridge.studio.setRigMonitoring(backgroundMonitoring || (isForeground() && Boolean(host.current?.getClientRects().length))).catch(() => undefined)
    syncRigMonitoring()
    async function refresh(force = false) {
      if ((!force && running) || (document.hidden || !backgroundMonitoring && !isForeground()) || !host.current?.getClientRects().length) return
      if ((mode === 'processes'||mode==='center') && isForeground()) void desktopBridge.studio.setRigProcessMonitoring(true).catch(() => undefined)
      const request=++generation
      running = true
      try {
        const rig = await desktopBridge.studio.getRig(force)
        if (live&&request===generation) {
          onReading?.(rig)
          setSnapshot(rig)
          setGraphNow(rig.resourceHistory?.at(-1)?.at ?? Date.now())
        }
      } catch (cause) {
        if (live&&request===generation) setError(cause instanceof Error ? cause.message : 'Studio hardware information could not be loaded.')
      } finally { if (request===generation) running = false }
    }
    refreshRef.current = refresh
    void refresh()
    const syncProcessMonitoring = () => { void desktopBridge.studio.setRigProcessMonitoring((mode === 'processes'||mode==='center') && isForeground()).catch(() => undefined) }
    const onWindowFocus = () => { syncRigMonitoring(); syncProcessMonitoring(); void refresh() }
    const onWindowBlur = () => { syncRigMonitoring(); syncProcessMonitoring() }
    syncProcessMonitoring()
    document.addEventListener('visibilitychange', syncProcessMonitoring)
    document.addEventListener('visibilitychange', syncRigMonitoring)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('focus', onWindowFocus)
    const timer = window.setInterval(() => { if(!document.hidden)void refresh() }, rendererRefreshMs)
    return () => {
      live = false
      refreshRef.current = null
      document.removeEventListener('visibilitychange', syncProcessMonitoring)
      document.removeEventListener('visibilitychange', syncRigMonitoring)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('focus', onWindowFocus)
      void desktopBridge.studio.setRigMonitoring(false).catch(() => undefined)
      void desktopBridge.studio.setRigProcessMonitoring(false).catch(() => undefined)
      window.clearInterval(timer)
      if (ownsCalibration.current) desktopBridge.studio.cancelCalibration()
      if (benchmarkOwns.current) desktopBridge.studio.cancelStorageBenchmark()
    }
  }, [mode, graphPresentation, graphUpdateSeconds, backgroundMonitoring])

  async function persistChange(apply: () => Promise<StudioSettings>) {
    setWorking(true); setSaved(''); setError('')
    try {
      const settings = await apply()
      setSnapshot((current) => current && { ...current, settings })
      setSaved('Saved on this device.')
      if (mode === 'configuration') void refreshRef.current?.()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The setting could not be saved.') }
    finally { setWorking(false) }
  }

  const save = (patch: Partial<StudioSettings>) => persistChange(() => desktopBridge.studio.updateSettings(patch))

  async function folder() {
    setError('')
    try {
      await desktopBridge.studio.chooseRecordingsDirectory()
      const rig = await desktopBridge.studio.getRig()
      setSnapshot((current) => current && { ...current, storage: rig.storage, settings: rig.settings })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The folder could not be opened.') }
  }

  async function openFolder() {
    setError('')
    try { await desktopBridge.studio.openRecordingsDirectory() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The recording folder could not be opened.') }
  }

  async function benchmarkStorage() {
    setBenchmarking(true); setBenchmarkResult(null); setError('')
    benchmarkOwns.current = true
    try {
      const result = await desktopBridge.studio.runStorageBenchmark(benchmarkSize)
      if (result) setBenchmarkResult(result)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Storage benchmark failed.') }
    finally { benchmarkOwns.current = false; setBenchmarking(false) }
  }

  async function calibrate() {
    setError('')
    setCalibrating(true)
    ownsCalibration.current = true
    try {
      const nativeEncoder = await desktopBridge.studio.calibrateEncoder()
      setSnapshot((current) => current && { ...current, nativeEncoder })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Calibration could not be completed.') }
    finally { ownsCalibration.current = false; setCalibrating(false) }
  }

  async function applyPowerPlan(planGuid: string) {
    setOptimizationBusy(true); setError(''); setSaved('')
    try {
      const result = await desktopBridge.studio.applyRigPowerPlan(planGuid)
      if (!result) setSaved('No change made.')
      else if (result.status === 'verified' || result.status === 'unchanged') {
        setSaved(result.status === 'verified' ? 'Power plan changed and verified.' : 'That power plan is already active.')
        const [audit, history] = await Promise.all([desktopBridge.studio.scanSystemConfiguration(), desktopBridge.studio.getRigOptimizationHistory(), refreshRef.current?.(true)])
        setSystemAudit(audit)
        setOptimizationHistory(history)
      } else setError(result.status === 'recovery-required' ? 'Power plan recovery needs attention.' : 'The power plan change was rolled back.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The Windows power plan could not be changed.') }
    finally { setOptimizationBusy(false) }
  }

  async function restorePowerPlan(transactionId: string) {
    setOptimizationBusy(true); setError(''); setSaved('')
    try {
      const result = await desktopBridge.studio.restoreRigPowerPlan(transactionId)
      if (!result) setSaved('No change made.')
      else if (result.status === 'verified' || result.status === 'unchanged') {
        setSaved('Previous power plan restored and verified.')
        const [audit, history] = await Promise.all([desktopBridge.studio.scanSystemConfiguration(), desktopBridge.studio.getRigOptimizationHistory()])
        setSystemAudit(audit); setOptimizationHistory(history); await refreshRef.current?.(true)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The previous power plan could not be restored.') }
    finally { setOptimizationBusy(false) }
  }

  async function changeStartup(entry: RigStartupEntry, enabled: boolean) {
    setStartupBusy(true); setError(''); setSaved('')
    try {
      const result = await desktopBridge.studio.changeRigStartup(entry.name, enabled)
      if (!result) return
      const [entries, history] = await Promise.all([desktopBridge.studio.getRigStartupEntries(), desktopBridge.studio.getRigOptimizationHistory()])
      setStartupEntries(entries); setOptimizationHistory(history)
      setSaved(result.status === 'verified' ? `${entry.name} startup change verified.` : 'No startup change was needed.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Startup application could not be changed.') }
    finally { setStartupBusy(false) }
  }

  async function restoreStartup(transactionId: string) {
    setStartupBusy(true); setError(''); setSaved('')
    try {
      const result = await desktopBridge.studio.restoreRigStartup(transactionId)
      if (!result) return
      const [entries, history] = await Promise.all([desktopBridge.studio.getRigStartupEntries(), desktopBridge.studio.getRigOptimizationHistory()])
      setStartupEntries(entries); setOptimizationHistory(history)
      setSaved(result.status === 'verified' ? 'Previous startup state restored and verified.' : 'No startup change was needed.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Startup state could not be restored.') }
    finally { setStartupBusy(false) }
  }

  async function activateGameMonitoring(profileId: string) {
    try { await desktopBridge.studio.activateRigGameBoost(profileId); await refreshRef.current?.(true) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The game session could not be started.') }
  }

  async function stopGameMonitoring(profileId: string) {
    try { await desktopBridge.studio.stopRigGameBoost(profileId); await refreshRef.current?.(true) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The game session could not be stopped.') }
  }
  async function scanInstalledGames() {
    setGameScanBusy(true); setError('')
    try { const result = await quickScan(); setInstalledGames(result.games); setGameAdapters(result.adapters) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Installed games could not be scanned.') }
    finally { setGameScanBusy(false) }
  }
  async function scanGameFolder() {
    setGameScanBusy(true);setError('')
    try{const discovered=await desktopBridge.studio.deepScanRigGameFolder();setInstalledGames(current=>[...current,...discovered.filter(game=>!current.some(old=>old.installationId===game.installationId))])}
    catch(cause){setError(cause instanceof Error?cause.message:'The selected folder could not be scanned.')}
    finally{setGameScanBusy(false);setDeepScanProgress(null)}
  }
  async function scanConfiguredGameLocations(){setGameScanBusy(true);setError('');try{const found=await desktopBridge.studio.scanConfiguredRigGameLocations();setInstalledGames(current=>[...current,...found.filter(game=>!current.some(old=>old.installationId===game.installationId))])}catch(cause){setError(cause instanceof Error?cause.message:'Configured folders could not be scanned.')}finally{setGameScanBusy(false);setDeepScanProgress(null)}}
  async function removeProfile(profile:RigGameProfile){
    if(!settings)return
    const rigGameProfiles=settings.rigGameProfiles.filter(p=>p.id!==profile.id)
    const prefs=settings.rigGameDiscovery
    const ids=profile.launcherAssociations?.map(a=>a.id)??[]
    if(!prefs.automaticQuickScan||!ids.length)return saveGameProfiles(rigGameProfiles)
    const ignoredGameIds=[...new Set([...prefs.ignoredGameIds,...ids])]
    if(ignoredGameIds.length>500){setError('Discovery ignore list is full. Disable automatic discovery before removing this profile.');return}
    await persistChange(async()=>{
      const saved=await desktopBridge.studio.updateSettings({rigGameProfiles,rigGameDiscovery:{...prefs,ignoredGameIds}})
      syncDiscoverySettings(saved.rigGameDiscovery)
      return saved
    })
  }
  async function saveGameProfiles(profiles: RigGameProfile[]) {
    try { await save({ rigGameProfiles: profiles }); return true }
    catch { return false }
  }
  async function saveGameDiscovery(patch:Partial<StudioRigSnapshot['settings']['rigGameDiscovery']>){if(!settings)return;try{const next={...settings.rigGameDiscovery,...patch};await persistChange(async()=>{
    const saved=await desktopBridge.studio.updateSettings({rigGameDiscovery:next})
    syncDiscoverySettings(saved.rigGameDiscovery)
    return saved
  })}catch(cause){setError(cause instanceof Error?cause.message:'Game discovery settings could not be saved.')}}

  async function addGameProfile() {
    const name = gameNameDraft.trim()
    const executableNames = [...new Set([...gameExecutablesDraft.split(/[;,\n]/).map(value => value.trim()).filter(Boolean),...gameExecutablePaths.map(executable=>executable.name)])]
    if (!name || !executableNames.length) { setError('Enter a game name and at least one executable name.'); return }
    const profiles=settings?.rigGameProfiles??[]
    const prior=profiles.find(value=>value.id===editingGameId)
    const profile: RigGameProfile = { ...(prior??{}), id: editingGameId??`game-${crypto.randomUUID()}`, name, executableNames, preset: prior?.preset??'balanced',
      performanceGoal: prior?.performanceGoal??'balanced', autoBoostApproved: prior?.autoBoostApproved??false,
      installationDirectory:gameInstallationDraft||undefined,
      primaryExecutablePath:gameExecutablePaths[0]?.path,
      associatedExecutablePaths:gameExecutablePaths.slice(1).map(item=>item.path),
      launcherAssociations:gameLauncherDraft,
      artworkDataUrl:gameArtworkDraft }
    if (await saveGameProfiles(editingGameId?profiles.map(old=>old.id===editingGameId?{...old,...profile}:old):[...profiles, profile])) {
      setGameNameDraft(''); setGameExecutablesDraft('');setGameInstallationDraft('');setGameExecutablePaths([]);setGameArtworkDraft(undefined);setGameLauncherDraft([]);setEditingGameId(null);setSaved(`${name} profile saved.`)
    }
  }
  function editGameProfile(profile:RigGameProfile){setEditingGameId(profile.id);setGameNameDraft(profile.name);setGameExecutablesDraft(profile.executableNames.join('; '));setGameInstallationDraft(profile.installationDirectory??'');setGameArtworkDraft(profile.artworkDataUrl);setGameLauncherDraft(profile.launcherAssociations??[]);setGameExecutablePaths([...(profile.primaryExecutablePath?[{path:profile.primaryExecutablePath,name:profile.executableNames[0]??'Primary'}]:[]),...(profile.associatedExecutablePaths??[]).map(path=>({path,name:path.split(/[\\/]/).at(-1)?.replace(/\.exe$/i,'')??'Associated'}))])}
  async function addSelectedGameExecutables(){const selected=await desktopBridge.studio.pickRigGameExecutables();if(selected.length)setGameExecutablePaths(current=>[...current,...selected].filter((v,i,a)=>a.findIndex(other=>other.path.toLowerCase()===v.path.toLowerCase())===i).slice(0,20))}

  const system = snapshot?.system
  const settings = snapshot?.settings
  useEffect(()=>{
    if(mode!=='games'||!settings||!hubUser||hubLocation.state?.hubOwner!==hubUser.id||visitedHub.current===hubLocation.key)return
    visitedHub.current=hubLocation.key
    const p=settings.rigGameProfiles.find(x=>x.id===hubLocation.state?.profile)
    if(p)setGameSearch(p.name)
  },[mode,settings,hubLocation,hubUser])
  useEffect(()=>{if(!settings||startupDiscoveryChecked.current)return;startupDiscoveryChecked.current=true;if(!settings.rigGameDiscovery.automaticQuickScan&&settings.rigGameDiscovery.startupRefresh)void scanInstalledGames()},[settings?.rigGameDiscovery.startupRefresh])
  const registeredExecutableNames=new Set(settings?.rigGameProfiles.flatMap(profile=>profile.executableNames.map(name=>name.toLowerCase()))??[])
  const pendingReview=automatic.review.filter(g=>needsReview(g,settings?.rigGameProfiles??[]))
  const discoveredProcessCandidates=(snapshot?.processMonitor?.processes??[]).filter(process=>process.category==='game'&&!registeredExecutableNames.has(process.name.replace(/\.exe$/i,'').toLowerCase())&&!settings?.rigGameDiscovery.ignoredGameIds.includes(process.name.toLowerCase())&&!dismissedGameCandidates.includes(process.name.toLowerCase()))
  const lastPlayed=new Map((snapshot?.gameBoost?.sessions??[]).filter(session=>session.endedAt).map(session=>[session.profileId,session.endedAt??0]))
  const filteredGameProfiles=[...(settings?.rigGameProfiles??[])].filter(profile=>`${profile.name} ${profile.executableNames.join(' ')} ${profile.launcherAssociations?.map(item=>item.launcher).join(' ')??''}`.toLowerCase().includes(gameSearch.toLowerCase())&&(gameLauncherFilter==='all'?(true):gameLauncherFilter==='manual'?!profile.launcherAssociations?.length:profile.launcherAssociations?.some(item=>item.launcher===gameLauncherFilter)===true)).sort((a,b)=>gameSort==='recent'?(lastPlayed.get(b.id)??0)-(lastPlayed.get(a.id)??0):a.name.localeCompare(b.name))
  const busy = Boolean(snapshot?.captureBusy || working)
  const recommended = system && recommendStudioOutput(system, settings?.performancePreference ?? 'balanced')
  const budget = settings && recommended ? studioMediaBudget(settings, recommended) : null
  const recommendationMatches = settings && !settings.output && settings.performancePreference === 'balanced'
  const findings = system ? deriveRigFindings({ samples: (snapshot?.resourceHistory ?? []).map(sample => ({ ...sample, vramCapacityBytes: sample.vramTotalBytes })), volumes: system.volumes ?? [],
    cpuPercent: system.systemCpuPercent ?? null, memoryTotalBytes: system.memoryTotalBytes, memoryAvailableBytes: system.memoryAvailableBytes }) : []
  const gpuTelemetry = system?.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)
  const gamingRecommendations = buildRigRecommendations({ goal: settings?.rigPerformanceGoal ?? 'balanced', system: systemAudit,
    cpuPercent: system?.systemCpuPercent ?? null,
    cpuSamples: (snapshot?.resourceHistory ?? []).map(sample => sample.cpuPercent),
    memoryAvailableBytes: system?.memoryAvailableBytes ?? null, memoryTotalBytes: system?.memoryTotalBytes ?? null,
    gpuPercent: gpuTelemetry?.graphicsPercent ?? null, gpuName: gpuTelemetry?.name ?? system?.gpuAdapters?.[0]?.name ?? null,
    dedicatedGpuMemoryUsedBytes: gpuTelemetry?.dedicatedUsedBytes ?? null, dedicatedGpuMemoryCapacityBytes: gpuTelemetry?.dedicatedCapacityBytes ?? null,
    diskActivePercent: system?.rigTelemetry?.drives.filter(drive => !/^_total$/i.test(drive.id)).reduce<number | null>((max, drive) =>
      drive.activePercent == null ? max : Math.max(max ?? 0, drive.activePercent), null) ?? null,
    batteryPower: systemAudit?.powerSource.status === 'available'
      ? systemAudit.powerSource.value === 'battery' ? true : systemAudit.powerSource.value === 'ac' ? false : null : null,
  })
  const hiddenRecommendationIds = new Set([...(settings?.rigDismissedRecommendations ?? []), ...(settings?.rigIntentionalRecommendations ?? [])])
  const visibleGamingRecommendations = gamingRecommendations.filter(item => !hiddenRecommendationIds.has(item.id))
  const graphSamples = selectRigGraphSamples(graphsPaused ? pausedHistory : snapshot?.resourceHistory ?? [], graphHistorySeconds, graphNow, graphResetAt)
  const [draggingCard, setDraggingCard] = useState<string | null>(null)
  const statusCards = system && snapshot ? [
    { id: 'processor', title: 'Processor', value: percent(system.systemCpuPercent), detail: system.cpuModel ?? 'Model unavailable' },
    { id: 'graphics', title: 'Graphics', value: system.gpuAdapters?.[0]?.name ?? 'Adapter unavailable', detail: system.gpuAdapters?.[0]?.driver
      ? `Driver ${system.gpuAdapters[0].driver} · ${system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.name === system.gpuAdapters?.[0]?.name)?.graphicsPercent == null ? 'utilization unavailable' : `${system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.name === system.gpuAdapters?.[0]?.name)?.graphicsPercent?.toFixed(0)}% GPU`}`
      : 'GPU utilization unavailable' },
    { id: 'memory', title: 'Memory', value: gib(system.memoryAvailableBytes), detail: system.memoryTotalBytes == null ? 'Installed capacity unavailable' : `${gib(system.memoryTotalBytes)} installed` },
    { id: 'storage', title: 'Recording storage', value: snapshot.storage.availableBytes == null ? 'Unavailable' : gib(snapshot.storage.availableBytes), detail: snapshot.storage.directory ? snapshot.storage.exists && snapshot.storage.writable ? 'Destination is writable' : 'Destination needs attention' : 'No recording destination selected' },
    { id: 'studio', title: 'Studio readiness', value: snapshot.storage.exists && snapshot.storage.writable ? 'Storage ready' : 'Check destination', detail: snapshot.nativeEncoder?.status === 'verified' ? 'Native test encoder verified' : 'Encoder verification unavailable or not run' },
    { id: 'configuration', title: 'System configuration', value: 'Not audited', detail: 'Configuration audit belongs to the upcoming Rig optimization stage.' },
    { id: 'thermals', title: 'Thermals', value: system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.temperatureC == null ? 'Unavailable'
      : `${(temperatureUnit === 'fahrenheit' ? system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.temperatureC! * 9 / 5 + 32 : system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.temperatureC!).toFixed(0)}°${temperatureUnit === 'fahrenheit' ? 'F' : 'C'}`,
      detail: 'GPU sensor reading; CPU temperature is not exposed by this provider.' },
  ] : []

  function prepareDiagnosticReport() {
    if (!system) return
    const report = buildSanitizedRigReport({ generatedAt: new Date().toISOString(), operatingSystem: system.operatingSystem,
      architecture: system.architecture, cpuModel: system.cpuModel, cpuManufacturer: system.cpuManufacturer, logicalCores: system.logicalCores,
      physicalCores: system.physicalCores, maxClockMHz: system.maxClockMHz, memoryTotalBytes: system.memoryTotalBytes,
      memoryAvailableBytes: system.memoryAvailableBytes, hardwareDetails: system.hardwareDetails, gpuAdapters: system.gpuAdapters,
      displays: system.displays, volumes: system.volumes ?? [], samples: snapshot?.resourceHistory ?? [], findings, rigTelemetry: system.rigTelemetry })
    setReportPreview(JSON.stringify(report, null, 2))
  }

  function downloadDiagnosticReport() {
    if (!reportPreview) return
    const blob = new Blob([reportPreview], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `APX-Rig-Diagnostics-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return <div ref={host} className="apx-settings-panel">
    {!desktopBridge.isAvailable ? <p>This category is available in APX Desktop.</p> : !snapshot || !settings || !system ? error?<button type="button" className={secondaryButton} onClick={()=>{setError('');void refreshRef.current?.(true)}}>Retry hardware detection</button>:<p className="rig-skeleton" role="status">Reading this device…</p> : <>
      {(mode === 'rig' || mode === 'hardware') && <>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{mode === 'rig' ? simpleMode ? 'Your gaming setup' : 'System overview' : 'Detected hardware'}</h2>{system&&<AttachEvidence module="My Rig" read={()=>hardwareCard(system)}/>}
          <button type="button" className={secondaryButton} disabled={refreshing} onClick={() => {
            setError('')
            setRefreshing(true)
            void (refreshRef.current?.(true) ?? Promise.resolve()).finally(() => setRefreshing(false))
          }}><RefreshCw size={14} aria-hidden="true" />{refreshing ? 'Refreshing…' : 'Refresh hardware'}</button></div>
        <dl className="apx-rig-metrics">
          <div><dt>Processor</dt><dd>{system.cpuModel ?? 'Unavailable'}</dd><small>{system.cpuManufacturer ?? system.architecture} · {system.physicalCores == null ? 'Physical core count unavailable' : `${system.physicalCores} physical`} · {system.logicalCores ?? 'Unknown'} logical</small>
            {system.maxClockMHz != null && <small className="block">Reported maximum {system.maxClockMHz.toLocaleString()} MHz</small>}</div>
          <div><dt>Physical memory</dt><dd>{gib(system.memoryTotalBytes)}</dd><small>{gib(system.memoryAvailableBytes)} available</small></div>
          <div><dt>Operating system</dt><dd>{system.operatingSystem}</dd><small>{system.architecture}</small></div>
        </dl>
        <h3 className="text-sm font-semibold">Graphics adapters</h3>
        {system.gpuAdapters?.length ? <ul className="apx-rig-detail-list">{system.gpuAdapters.map(({ name, driver }) =>
          <li key={name}><strong>{name}</strong><span>{driver ? `Driver ${driver}` : 'Driver information unavailable'}</span>
            {system.hardwareDetails?.gpus.find(gpu => gpu.name === name) && <small>{system.hardwareDetails.gpus.find(gpu => gpu.name === name)?.classification === 'unknown' ? 'Adapter class unavailable' : system.hardwareDetails.gpus.find(gpu => gpu.name === name)?.classification}
              {system.hardwareDetails.gpus.find(gpu => gpu.name === name)?.dedicatedMemoryBytes != null ? ` · ${gib(system.hardwareDetails.gpus.find(gpu => gpu.name === name)?.dedicatedMemoryBytes)} dedicated VRAM · NVIDIA` : ' · Dedicated VRAM unavailable'}</small>}</li>)}</ul>
          : <p className="text-sm text-muted">Graphics adapter details unavailable.</p>}
        {mode === 'hardware' && <>
          <h3 className="text-sm font-semibold">Processor details</h3>
          <dl className="apx-rig-metrics">
            <div><dt>Cache</dt><dd>{system.hardwareDetails?.cpu.l2CacheBytes == null && system.hardwareDetails?.cpu.l3CacheBytes == null ? 'Unavailable' : `L2 ${gib(system.hardwareDetails.cpu.l2CacheBytes)} · L3 ${gib(system.hardwareDetails.cpu.l3CacheBytes)}`}</dd></div>
            <div><dt>Advertised maximum clock</dt><dd>{system.maxClockMHz == null ? 'Unavailable' : `${system.maxClockMHz.toLocaleString()} MHz`}</dd><small>Hardware specification, not current frequency</small></div>
          </dl>
          <h3 className="text-sm font-semibold">Memory modules</h3>
          {system.hardwareDetails?.memoryModules.length ? <ul className="apx-rig-detail-list">{system.hardwareDetails.memoryModules.map((module, index) =>
            <li key={index}><strong>{gib(module.capacityBytes)}</strong><span>{module.type ?? 'Type unavailable'} · {module.configuredSpeedMHz == null ? 'Speed unavailable' : `${module.configuredSpeedMHz} MT/s configured`}</span></li>)}</ul>
            : <p className="text-sm text-muted">Module details unavailable.</p>}
          <h3 className="text-sm font-semibold">Motherboard and firmware</h3>
          <ul className="apx-rig-detail-list">
            <li><strong>{system.hardwareDetails?.motherboard.model ?? 'Motherboard model unavailable'}</strong><span>{system.hardwareDetails?.motherboard.manufacturer ?? 'Manufacturer unavailable'}</span></li>
            <li><strong>BIOS / UEFI</strong><span>{system.hardwareDetails?.motherboard.biosVersion ?? 'Version unavailable'}{system.hardwareDetails?.motherboard.biosDate ? ` · ${system.hardwareDetails.motherboard.biosDate}` : ''}</span></li>
            <li><strong>{system.hardwareDetails?.motherboard.systemModel ?? 'System model unavailable'}</strong><span>{system.hardwareDetails?.motherboard.systemManufacturer ?? 'System manufacturer unavailable'}</span></li>
          </ul>
          <h3 className="text-sm font-semibold">Physical drives</h3>
          {system.hardwareDetails?.physicalDrives.length ? <ul className="apx-rig-detail-list">{system.hardwareDetails.physicalDrives.map((drive, index) =>
            <li key={`${drive.model}:${index}`}><strong>{drive.model}</strong><span>{drive.mediaType.toUpperCase()} · {gib(drive.sizeBytes)} · {drive.interfaceType ?? 'Interface unavailable'} · Health {drive.health ?? 'unavailable'}{drive.temperatureC == null ? '' : ` · ${temperatureUnit === 'fahrenheit' ? `${(drive.temperatureC * 9 / 5 + 32).toFixed(1)} °F` : `${drive.temperatureC} °C`}`}</span></li>)}</ul>
            : <p className="text-sm text-muted">Physical drive details unavailable.</p>}
          <h3 className="text-sm font-semibold">Operating system</h3>
          <ul className="apx-rig-detail-list"><li><strong>{system.hardwareDetails?.os.caption ?? system.operatingSystem}</strong><span>{system.hardwareDetails?.os.version ?? 'Version unavailable'} · Build {system.hardwareDetails?.os.build ?? 'unavailable'} · {system.hardwareDetails?.os.architecture ?? system.architecture ?? 'Architecture unavailable'}</span></li></ul>
        </>}
        <h3 className="text-sm font-semibold">Connected displays</h3>
        <ul className="apx-rig-detail-list">{system.displays.map((display) => <li key={display.id}><strong>{display.label}{display.primary ? ' · Primary' : ''}</strong>
          <span>{Math.round(display.width * display.scaleFactor)} × {Math.round(display.height * display.scaleFactor)} · {display.refreshRate ? `${Math.round(display.refreshRate)} Hz` : 'Refresh unavailable'} · {Math.round(display.scaleFactor * 100)}% scaling</span></li>)}</ul>
        {mode === 'rig' && simpleMode && <section className="apx-rig-simple-health" aria-labelledby="rig-simple-health-heading">
          <div><h3 id="rig-simple-health-heading">How your PC is doing</h3><p>Live readings from the hardware APX can currently measure.</p></div>
          <div className="apx-rig-simple-health-grid">
            <RigUsageBar label="Processor" value={system.systemCpuPercent ?? null} detail="System CPU usage" />
            <RigUsageBar label="Memory in use" value={system.memoryTotalBytes && system.memoryAvailableBytes != null
              ? 100 * (system.memoryTotalBytes - system.memoryAvailableBytes) / system.memoryTotalBytes : null} detail={system.memoryAvailableBytes == null ? 'Availability unavailable' : `${gib(system.memoryAvailableBytes)} available`} />
            <RigUsageBar label="Graphics" value={system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.graphicsPercent ?? null}
              detail={system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.dedicatedUsedBytes != null
                ? `${gib(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.dedicatedUsedBytes)} of ${gib(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.dedicatedCapacityBytes)} VRAM`
                : 'Hardware GPU utilization unavailable'} />
            <RigUsageBar label="Recording storage" value={snapshot.storage.totalBytes && snapshot.storage.availableBytes != null
              ? 100 * (snapshot.storage.totalBytes - snapshot.storage.availableBytes) / snapshot.storage.totalBytes : null}
              detail={snapshot.storage.availableBytes == null ? 'Choose a recording folder to check capacity.' : `${gib(snapshot.storage.availableBytes)} available`} />
          </div>
          <p className="text-xs text-muted">Temperature sensors are shown only when exposed by the graphics driver. CPU temperature is unavailable without a trusted sensor provider. These measurements are observations, not a health score.</p>
        </section>}
        {mode === 'rig' && simpleMode && <section className="apx-rig-prepare" aria-labelledby="rig-prepare-heading">
          <div><h3 id="rig-prepare-heading">Prepare to play</h3><p>Check Studio capture and storage readiness before a session.</p></div>
          <div className="apx-rig-prepare-cards">
            <article><strong>{snapshot.storage.exists && snapshot.storage.writable ? 'Recording folder ready' : 'Check recording folder'}</strong>
              <span>{snapshot.storage.availableBytes == null ? 'Available space could not be measured.' : `${gib(snapshot.storage.availableBytes)} available`}</span>
              <Link className={secondaryButton} to="/settings/storage">Review storage</Link></article>
            <article><strong>{snapshot.storage.exists && snapshot.storage.writable ? 'Studio can write recordings' : 'Recording destination needs attention'}</strong>
              <span>{snapshot.nativeEncoder?.status === 'verified' ? 'Native encoder calibration verified.' : 'Encoder status has not been fully verified.'}</span>
              <Link className={secondaryButton} to="/settings/recording">Review recording setup</Link></article>
          </div>
          <p className="text-xs text-muted">Open Games to review Game Boost profiles and session results.</p>
        </section>}
        {mode === 'rig' && !simpleMode && <section className={`apx-rig-dashboard-cards ${rigDensityClass(snapshot.settings.rigDashboardDensity)}`} aria-label="Hardware and readiness summary">
          {(dashboardOrder ?? statusCards.map(card => card.id)).map((id, index, ordered) => {
            const card = statusCards.find(item => item.id === id)
            if (!card) return null
            const moveTo = (target: number) => { if (target < 0 || target >= ordered.length) return; const next = [...ordered]; const [item] = next.splice(index, 1); next.splice(target, 0, item); onDashboardOrderChange?.(next) }
            return <div key={card.id} className={`apx-rig-dashboard-card ${cardSizes?.[card.id] === 'wide' ? 'is-wide' : ''} ${editDashboard ? 'is-editing' : ''}`}
              draggable={editDashboard} onDragStart={() => setDraggingCard(card.id)} onDragOver={event => { if (editDashboard) event.preventDefault() }} onDrop={event => {
                event.preventDefault(); if (!editDashboard || !draggingCard || draggingCard === card.id) return
                const next = [...ordered]; next.splice(next.indexOf(draggingCard), 1); next.splice(next.indexOf(card.id), 0, draggingCard); onDashboardOrderChange?.(next); setDraggingCard(null)
              }} onDragEnd={() => setDraggingCard(null)}>
              <RigStatusCard title={card.title} value={card.value} detail={card.detail} />
              {editDashboard && <div className="apx-rig-card-edit-controls" aria-label={`${card.title} card layout controls`}>
                <button type="button" disabled={index===0} className={secondaryButton} aria-label={`Move ${card.title} up`} onClick={() => moveTo(index - 1)}>↑</button>
                <button type="button" disabled={index===ordered.length-1} className={secondaryButton} aria-label={`Move ${card.title} down`} onClick={() => moveTo(index + 1)}>↓</button>
                <button type="button" className={secondaryButton} aria-label={`${cardSizes?.[card.id] === 'wide' ? 'Narrow' : 'Expand'} ${card.title} card`} onClick={() => onCardSizesChange?.({ ...cardSizes, [card.id]: cardSizes?.[card.id] === 'wide' ? 'small' : 'wide' })}>{cardSizes?.[card.id] === 'wide' ? 'Narrow' : 'Wide'}</button>
              </div>}
            </div>
          })}
        </section>}
        {mode === 'rig' && graphPresentation !== 'none' && <RigTelemetryGraphs samples={graphSamples} metrics={visibleGraphs} colors={graphColors} showGrid={showGrid} showTooltips={showTooltips} temperatureUnit={temperatureUnit}
          combined={graphPresentation === 'combined'} compact expanded={expandedGraph} />}
        {mode === 'hardware' && <><h3 className="text-sm font-semibold">Audio endpoints</h3>
          {system.audioEndpoints?.length ? <ul className="apx-rig-detail-list">{system.audioEndpoints.map((endpoint, index) => <li key={`${endpoint.direction}:${index}`}>
            <strong>{endpoint.name}</strong><span>{endpoint.direction === 'input' ? 'Input' : 'Output'}{endpoint.multimediaDefault ? ' · Multimedia default' : ''}{endpoint.communicationsDefault ? ' · Communications default' : ''}</span></li>)}</ul>
            : <p className="text-sm text-muted">{system.audioEndpoints ? 'No active audio endpoints detected.' : 'Audio endpoint details unavailable.'}</p>}</>}
        {mode === 'rig' && <div className="apx-rig-callout"><h3 className="font-semibold">Studio configuration</h3>
          <p>{settings.recordingBackend === 'native' ? 'Native — Experimental' : 'Compatibility'} · {settings.output ? 'Manual output' : 'Automatic output'}</p>
          <p className="text-sm text-muted">{snapshot.nativeEncoder?.status === 'verified' ? 'Native H.264 hardware encoding verified by calibration.' : 'Run optional calibration to verify the Native H.264 path.'}</p>
          <Link className={secondaryButton} to="/settings/recording">Studio recording settings</Link></div>}
      </>}
      {mode === 'performance' && <>
        <h2 className="font-semibold">Current resources</h2>
        <dl className="apx-rig-metrics">
          <div><dt>System CPU</dt><dd>{percent(system.systemCpuPercent)}</dd><small>Smoothed system-wide utilization</small></div>
          <div><dt>APX CPU</dt><dd>{percent(system.appCpuPercent)}</dd><small>Sum across Electron processes</small></div>
          <div><dt>APX memory</dt><dd>{gib(system.appMemoryBytes)}</dd><small>Combined Electron working sets</small></div>
          <div><dt>System memory in use</dt><dd>{system.memoryTotalBytes && system.memoryAvailableBytes != null
            ? percent(100 * (system.memoryTotalBytes - system.memoryAvailableBytes) / system.memoryTotalBytes) : 'Unavailable'}</dd></div>
          <div><dt>Native frames encoded</dt><dd>{snapshot.nativeTelemetry?.encodedSamples.toLocaleString() ?? 'No active samples'}</dd>
            <small>{snapshot.nativeTelemetry ? `${snapshot.nativeTelemetry.poolDrops} pool drops · ${snapshot.nativeTelemetry.repeatedFrames} repeated` : 'Available during Native capture'}</small></div>
          <div><dt>GPU utilization</dt><dd>{percent(system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.graphicsPercent ?? maxAvailable(system.rigTelemetry?.gpuCounters.flatMap(adapter => adapter.engines.filter(engine => /^(3d|graphics|compute|cuda)$/i.test(engine.engineType)).map(engine => engine.utilizationPercent)) ?? []))}</dd><small>Vendor reading or peak reported graphics/compute engine; unrelated engine percentages are not added.</small></div>
          <div><dt>Dedicated VRAM</dt><dd>{system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.dedicatedUsedBytes == null ? 'Unavailable'
            : `${gib(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.dedicatedUsedBytes)} / ${gib(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.dedicatedCapacityBytes)}`}</dd></div>
          <div><dt>GPU encoder / decoder</dt><dd>{system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.encoderPercent == null ? 'Unavailable'
            : `${percent(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.encoderPercent)} / ${percent(system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.decoderPercent)}`}</dd></div>
          <div><dt>GPU temperature / clock / power</dt><dd>{system.rigTelemetry?.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)?.temperatureC == null ? 'Unavailable'
            : `${formatRigGraphValue('temperature', system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.temperatureC, temperatureUnit)} · ${system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.graphicsClockMHz ?? '—'} MHz · ${system.rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)!.powerWatts ?? '—'} W`}</dd><small>Reported by NVIDIA driver telemetry</small></div>
          <div><dt>Per-process GPU and disk activity</dt><dd>Unavailable</dd><small>No supported process telemetry provider is installed.</small></div>
          <div><dt>Committed memory / limit</dt><dd>Unavailable</dd><small>Not exposed by the current provider.</small></div>
          <div><dt>Storage read / write</dt><dd>{formatThroughput(system.rigTelemetry?.drives.filter(drive => !/^_total$/i.test(drive.id)).reduce((sum, drive) => sum + (drive.readBytesPerSecond ?? 0), 0) ?? null)} / {formatThroughput(system.rigTelemetry?.drives.filter(drive => !/^_total$/i.test(drive.id)).reduce((sum, drive) => sum + (drive.writeBytesPerSecond ?? 0), 0) ?? null)}</dd><small>Windows PhysicalDisk counters; a blank counter means unavailable.</small></div>
          <div><dt>Disk active time</dt><dd>{percent(maxAvailable(system.rigTelemetry?.drives.filter(drive => !/^_total$/i.test(drive.id)).map(drive => drive.activePercent) ?? []))}</dd><small>Highest reported physical-drive activity.</small></div>
          <div><dt>Network receive / send</dt><dd>{formatThroughput(sumAvailable(system.rigTelemetry?.networks.map(adapter => adapter.receiveBytesPerSecond) ?? []))} / {formatThroughput(sumAvailable(system.rigTelemetry?.networks.map(adapter => adapter.sendBytesPerSecond) ?? []))}</dd><small>{system.rigTelemetry?.networks.map(adapter => adapter.name).join(', ') || 'Adapter counters unavailable'}</small></div>
        </dl>
        {system.rigTelemetry?.nvidiaAdapters.length ? <><h3 className="mt-4 text-sm font-semibold">Per-adapter NVIDIA telemetry</h3><ul className="apx-rig-detail-list">{system.rigTelemetry.nvidiaAdapters.map(adapter => <li key={adapter.uuid}>
          <strong>{adapter.name}</strong><span>GPU {percent(adapter.graphicsPercent)} · VRAM {gib(adapter.dedicatedUsedBytes)} / {gib(adapter.dedicatedCapacityBytes)} · encoder {percent(adapter.encoderPercent)} · decoder {percent(adapter.decoderPercent)}</span>
          <small>{adapter.pciBusId ?? 'PCI bus unavailable'} · {adapter.temperatureC == null ? 'temperature unavailable' : formatRigGraphValue('temperature', adapter.temperatureC, temperatureUnit)} · {adapter.graphicsClockMHz == null ? 'clock unavailable' : `${adapter.graphicsClockMHz} MHz`} · {adapter.powerWatts == null ? 'power unavailable' : `${adapter.powerWatts} W`}</small>
        </li>)}</ul></> : <p className="text-sm text-muted">Vendor-specific GPU telemetry unavailable. Windows per-engine counters may still be available under each adapter LUID.</p>}
        {system.rigTelemetry?.gpuCounters.length ? <ul className="apx-rig-detail-list">{system.rigTelemetry.gpuCounters.map(adapter => <li key={`${adapter.adapterLuid}:${adapter.physicalIndex}`}>
          <strong>Windows GPU adapter · {adapter.adapterLuid}</strong><span>Physical index {adapter.physicalIndex} · dedicated {gib(adapter.dedicatedUsedBytes)} · shared {gib(adapter.sharedUsedBytes)}</span>
          <small>{adapter.engines.map(engine => `${engine.engineType} ${percent(engine.utilizationPercent)}`).join(' · ') || 'Engine readings unavailable'}</small>
        </li>)}</ul> : null}
        {graphPresentation !== 'none' && <section className="apx-rig-callout apx-rig-graph-controls" aria-label="Live graph controls">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Live telemetry</h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButton} onClick={() => { if (!graphsPaused) setPausedHistory(snapshot.resourceHistory ?? []); setGraphsPaused(value => !value) }}>{graphsPaused ? 'Resume graphs' : 'Pause graphs'}</button>
              <button type="button" className={secondaryButton} onClick={() => setGraphResetAt(Date.now())}>Reset displayed history</button>
              <button type="button" className={secondaryButton} aria-pressed={expandedGraph} onClick={() => setExpandedGraph(value => !value)}>{expandedGraph ? 'Collapse graphs' : 'Expand graphs'}</button>
            </div>
          </div>
          <RigTelemetryGraphs samples={graphSamples} metrics={visibleGraphs} colors={graphColors} showGrid={showGrid} showTooltips={showTooltips} temperatureUnit={temperatureUnit} combined={graphPresentation === 'combined'} expanded={expandedGraph} />
          <p className="text-xs text-muted">Windows counters and supported NVIDIA readings feed one bounded history. Each line is scaled independently; disk and network charts scale to the visible window peak. Pausing freezes the visualization while collection remains shared.</p>
          {system.perCoreCpuPercent?.length ? <div className="mt-2 flex flex-wrap gap-2">{system.perCoreCpuPercent.map((value, index) =>
            <span key={index} className="rounded border border-line px-2 py-1 text-xs">Core {index + 1}: {percent(value)}</span>)}</div>
            : <small>Per-core load unavailable until a valid sample is collected.</small>}
        </section>}
        <section className="apx-rig-callout"><h3 className="font-semibold">Active workloads</h3>
          <p>{snapshot.workloads.join(' · ') || 'No tracked workload is active.'}</p>
          <p className="text-xs text-muted">Measured providers: Windows counters every {system.rigTelemetry?.windowsSampleIntervalMs == null ? 'unavailable' : `${(system.rigTelemetry.windowsSampleIntervalMs / 1000).toFixed(2)} s`} · NVIDIA every {system.rigTelemetry?.nvidiaSampleIntervalMs == null ? 'unavailable' : `${(system.rigTelemetry.nvidiaSampleIntervalMs / 1000).toFixed(2)} s`} · PowerShell collector CPU {percent(system.rigTelemetry?.windowsCollectorCpuPercent)} · renderer refresh target {(rendererRefreshMs / 1000).toFixed(1)} s · history {(snapshot.resourceHistory?.length ?? 0)} / 900 samples.</p>
          <label className="flex items-center gap-2" data-settings-target="gameplay-mode">
            <input type="checkbox" checked={settings.gameplayMode} disabled={working} onChange={(event) => void save({ gameplayMode: event.currentTarget.checked })} />
            Gameplay Mode
          </label><p className="text-sm text-muted">Limits CPU threads and queued work for new local audio waveforms while you play.</p>
        </section>
      </>}
      {mode === 'processes' && <>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Running applications</h2>
          <div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2"><Search size={14} aria-hidden="true" /><input className={field} value={processQuery} onChange={event => setProcessQuery(event.target.value)} placeholder="Filter processes" /></label>
            <label>Sort by<select className={field} value={processSort} onChange={event => setProcessSort(event.target.value as 'cpu' | 'memory')}><option value="cpu">CPU</option><option value="memory">Memory</option></select></label></div></div>
        {!snapshot.processMonitor?.available ? <p role="status">{snapshot.processMonitor?.unavailableReason ?? 'Process monitoring unavailable.'}</p>
          : snapshot.processMonitor.stale ? <p role="status">Process data is stale. Open this section while APX is visible to resume sampling.</p>
            : !snapshot.processMonitor.processes.length ? <p role="status">Collecting the first process sample…</p>
              : <div className="overflow-x-auto"><table className="w-full min-w-[44rem] text-left text-sm"><thead><tr><th>Application</th><th>Category</th><th>CPU</th><th>Working set</th><th>Private memory</th><th>Process ID</th></tr></thead><tbody>
                {snapshot.processMonitor.processes.filter(process => `${process.name} ${process.pid} ${process.category}`.toLowerCase().includes(processQuery.toLowerCase()))
                  .sort((a, b) => processSort === 'cpu' ? (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1) || (b.workingSetBytes ?? 0) - (a.workingSetBytes ?? 0)
                    : (b.workingSetBytes ?? 0) - (a.workingSetBytes ?? 0)).map(process => <tr key={`${process.pid}:${process.startedAt}`}>
                    <td><details><summary className="cursor-pointer">{process.name}{process.inaccessible ? ' · limited access' : ''}</summary><small>{process.executablePath ?? 'Executable path unavailable'}{process.startedAt ? ` · Started ${new Date(process.startedAt).toLocaleString()}` : ''}</small></details></td>
                    <td>{process.category.replaceAll('-', ' ')}</td><td>{percent(process.cpuPercent)}</td><td>{gib(process.workingSetBytes)}</td><td>{gib(process.privateBytes)}</td><td>{process.pid}</td>
                  </tr>)}</tbody></table><p className="text-xs text-muted">Read-only Windows process samples. CPU uses cumulative process CPU time between samples; GPU, per-process disk, network, publisher, parent and foreground indicators are unavailable. Unknown processes are not treated as safe or unnecessary.</p></div>}
      </>}
      {mode === 'thermals' && <>
        <h2 className="font-semibold"><Thermometer size={16} className="inline" /> Thermal sensors</h2>
        <p className="text-sm text-muted">Values come from supported NVIDIA driver telemetry and Windows drive sensors. APX does not infer temperatures from utilization or hardware model.</p>
        {system.rigTelemetry?.nvidiaAdapters.length ? <ul className="apx-rig-detail-list">{system.rigTelemetry.nvidiaAdapters.map(adapter => <li key={adapter.uuid}>
          <strong>{adapter.name}</strong><span>{adapter.temperatureC == null ? 'GPU temperature unavailable' : formatRigGraphValue('temperature', adapter.temperatureC, temperatureUnit)}
            {adapter.temperatureLimitC == null ? ' · operating limit unavailable' : ` · driver limit ${formatRigGraphValue('temperature', adapter.temperatureLimitC, temperatureUnit)}`}</span>
          <small>{adapter.gpuIndex === 0 ? `Min ${formatRigGraphValue('temperature', summarizeRigMetric(snapshot.resourceHistory ?? [], 'temperature').minimum, temperatureUnit)} · Max ${formatRigGraphValue('temperature', summarizeRigMetric(snapshot.resourceHistory ?? [], 'temperature').maximum, temperatureUnit)} · Avg ${formatRigGraphValue('temperature', summarizeRigMetric(snapshot.resourceHistory ?? [], 'temperature').average, temperatureUnit)}` : 'Historical graph currently follows GPU 0'}
            {' · '}{adapter.throttleReasons ?? 'Throttle indicators unavailable'}</small>
          {adapter.thermalThrottle === true && <small role="status">The graphics driver reports active thermal slowdown.</small>}</li>)}</ul>
          : <p className="text-sm">GPU package temperature: unavailable from supported providers.</p>}
        <dl className="apx-rig-detail-list">{['CPU package and cores', 'GPU hotspot and memory', 'SSD and motherboard', 'Fan speed and power'].map(sensor => <div key={sensor}><dt>{sensor}</dt><dd>Unavailable unless a trusted hardware sensor provider exposes it.</dd></div>)}</dl>
      </>}
      {mode === 'displays' && <>
        <h2 className="font-semibold"><Monitor size={16} className="inline" /> Connected displays</h2>
        <ul className="apx-rig-detail-list">{system.displays.map(display => <li key={display.id}><strong>{display.label}{display.primary ? ' · Primary' : ''}</strong>
          <span>{Math.round(display.width * display.scaleFactor)} × {Math.round(display.height * display.scaleFactor)} · {display.refreshRate ? `${Math.round(display.refreshRate)} Hz active` : 'Active refresh unavailable'} · {Math.round(display.scaleFactor * 100)}% scaling</span>
          <small>Supported modes, HDR/VRR capability and graphics-adapter association are unavailable from the current display provider.</small></li>)}</ul>
        <p className="text-sm text-muted">Display observations are informational. APX does not change Windows display settings.</p>
      </>}
      {mode === 'diagnostics' && <>
        <h2 className="font-semibold"><Workflow size={16} className="inline" /> Diagnostics</h2>
        <p className="text-sm text-muted">Findings are observations from available measurements. Missing metrics remain unavailable and do not count as confirmed problems.</p>
        {findings.length ? <ul className="apx-rig-detail-list">{findings.map((finding: RigDiagnosticFinding, index: number) => <li key={`${finding.title}:${index}`}>
          <strong>{finding.title} · {finding.confidence} confidence</strong><span>{finding.supportingData} {finding.explanation} Potential impact: {finding.potentialImpact} Suggested next step: {finding.nextStep}</span></li>)}</ul>
          : <p>No current findings; more measured samples are needed.</p>}
        <ul className="apx-rig-detail-list">
          <li><strong>GPU resource measurements</strong><span>{system.rigTelemetry?.nvidiaAdapters.length
            ? `${system.rigTelemetry.nvidiaAdapters.length} NVIDIA adapter(s) · live utilization, VRAM, encode/decode, clock, temperature and power where supported`
            : system.rigTelemetry?.gpuCounters.length ? `${system.rigTelemetry.gpuCounters.length} Windows adapter counter group(s) · LUID and per-engine metrics; vendor identity unavailable`
              : 'Unavailable · no active adapter counters returned'}</span></li>
          <li><strong>Thermal constraints</strong><span>{system.rigTelemetry?.nvidiaAdapters.some(adapter => adapter.thermalThrottle === true)
            ? 'Graphics driver reports active thermal slowdown' : system.rigTelemetry?.nvidiaAdapters.some(adapter => adapter.thermalThrottle === false)
              ? 'No active NVIDIA thermal throttle indicator at the latest sample; CPU temperature remains unavailable' : 'Unavailable · no supported GPU throttle sensor; CPU temperature remains unavailable'}</span></li>
          <li><strong>Storage activity</strong><span>{system.rigTelemetry?.drives.length
            ? `${system.rigTelemetry.drives.filter(drive => !/^_total$/i.test(drive.id)).length} physical disk counter group(s) · read, write and active-time counters where available`
            : 'Unavailable · Windows physical disk counters did not return data'}</span></li>
          <li><strong>Network activity</strong><span>{system.rigTelemetry?.networks.length
            ? `${system.rigTelemetry.networks.length} adapter(s) · byte throughput counters; packet contents are not inspected`
            : 'Unavailable · Windows network counters did not return data'}</span></li>
          <li><strong>Display configuration</strong><span>{system.displays.length} display(s) detected · supported modes not enumerated</span></li>
        </ul>
        <p className="text-xs text-muted">CPU utilization is not treated as a problem from a single reading. Current history is collected while Rig is visible only.</p>
        <section className="grid gap-2 border-t border-line pt-3"><h3 className="font-semibold">Local diagnostic report</h3>
          <p className="text-sm text-muted">Review the report before saving it. It excludes account identifiers, serial numbers and filesystem paths by default. APX does not upload it.</p>
          <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={prepareDiagnosticReport}>Generate report preview</button>
            {reportPreview && <button type="button" className={primaryButton} onClick={downloadDiagnosticReport}>Download reviewed report</button>}</div>
          {reportPreview && <textarea className={`${field} min-h-64 font-mono text-xs`} aria-label="Diagnostic report preview" readOnly value={reportPreview} />}
        </section>
      </>}
      {mode === 'configuration' && <>
        <section className="apx-rig-callout" aria-labelledby="rig-system-recommendations-heading">
          <h2 id="rig-system-recommendations-heading" className="font-semibold">System recommendations</h2>
          <p className="text-sm text-muted">Review measured evidence, tradeoffs, and a reversible action before approving it. Recommendations remain informational until you confirm a supported change; APX does not promise FPS gains.</p>
          <label>Performance target<select className={field} value={settings?.rigPerformanceGoal ?? 'balanced'} onChange={event => void save({ rigPerformanceGoal: event.target.value as StudioSettings['rigPerformanceGoal'] })}>
            <option value="competitive">Competitive gaming</option><option value="casual">Casual gaming</option><option value="balanced">Balanced performance</option>
            <option value="visual-quality">Visual quality</option><option value="gaming-recording">Gaming and recording</option><option value="content-creation">Content creation</option>
            <option value="battery-efficiency">Battery efficiency</option><option value="custom">Custom</option>
          </select></label>
          {systemAudit ? <>{visibleGamingRecommendations.length ? <ul className="apx-rig-detail-list">{visibleGamingRecommendations.map(item => <li key={item.id}>
            <strong>{item.title}</strong><span>{item.condition}</span>
            <details><summary>Review evidence and tradeoffs</summary><p>{item.evidence.join(' · ')}</p><p>Current: {item.currentConfiguration} · Proposed: {item.proposedConfiguration}</p>
              <p>Potential benefit: {item.expectedBenefit}</p><p>Tradeoffs: {item.disadvantages.join(' · ')}</p>
              <p>{item.confidence} confidence · Permissions: {item.requiredPermissions} · {item.restartRequired == null ? 'Restart requirement unknown' : item.restartRequired ? 'Restart required' : 'No restart required'} · {item.reversible ? 'Reversible' : 'Not automatically reversible'}</p>
              <p>Verify: {item.verificationMethod}</p></details>
            <div className="flex flex-wrap gap-2">{item.action?.actionId === 'windows:power-plan' && <button type="button" className={primaryButton} disabled={optimizationBusy || working || busy}
              onClick={() => void applyPowerPlan(item.action!.value)}>{optimizationBusy ? 'Verifying…' : `Review ${item.proposedConfiguration}`}</button>}<button type="button" className={secondaryButton} onClick={() => void save({
              rigIntentionalRecommendations: [...new Set([...(settings?.rigIntentionalRecommendations ?? []), item.id])],
              rigDismissedRecommendations: (settings?.rigDismissedRecommendations ?? []).filter(id => id !== item.id),
            })}>Mark as intentional</button><button type="button" className={secondaryButton} onClick={() => void save({
              rigDismissedRecommendations: [...new Set([...(settings?.rigDismissedRecommendations ?? []), item.id])],
              rigIntentionalRecommendations: (settings?.rigIntentionalRecommendations ?? []).filter(id => id !== item.id),
            })}>Dismiss</button></div>
          </li>)}</ul> : <p className="text-sm">No recommendation is justified by the current measurements and goal.</p>
            }{hiddenRecommendationIds.size > 0 && <button type="button" className={secondaryButton} onClick={() => void save({ rigDismissedRecommendations: [], rigIntentionalRecommendations: [] })}>Restore hidden recommendations ({hiddenRecommendationIds.size})</button>}
          </> : <p role="status" className="text-sm">Scanning supported Windows settings…</p>}
        </section>
        <section className="grid gap-2" aria-labelledby="rig-optimization-history-heading">
          <h3 id="rig-optimization-history-heading" className="font-semibold">Optimization history</h3>
          {optimizationHistory.length ? <ol className="apx-rig-detail-list">{[...optimizationHistory].reverse().slice(0, 10).map(entry => {
            const planName = (guid: unknown) => typeof guid === 'string'
              ? systemAudit?.availablePowerPlans.value?.find(plan => plan.guid.toLowerCase() === guid.toLowerCase())?.name ?? 'Unavailable plan'
              : 'Unavailable plan'
            return <li key={entry.id}><strong>{entry.status === 'verified' ? 'Verified power plan change' : entry.status === 'rolled-back' ? 'Change rolled back' : entry.status === 'recovery-required' || entry.status === 'pending' ? 'Recovery review required' : 'No change needed'}</strong>
              <span>{planName(entry.original)} → {planName(entry.proposed)} · {new Date(entry.createdAt).toLocaleString()}{entry.error ? ` · ${entry.error}` : ''}</span>
              {entry.status === 'verified' && <button type="button" className={secondaryButton} disabled={optimizationBusy || working || busy}
                onClick={() => void restorePowerPlan(entry.id)}>Restore previous plan</button>}
            </li>
          })}</ol> : <p className="text-sm text-muted">No APX optimization changes have been recorded on this device.</p>}
        </section>
        {simpleMode && <div className="apx-rig-note"><strong>Optimize for recording</strong><p>System-wide optimization recommendations are not available yet. This section only changes APX Compatibility recording settings; it does not change Windows settings.</p></div>}
        <fieldset disabled={working} className="grid gap-3">
          <h2 className="font-semibold">Compatibility capture profile</h2>
          <label>Compatibility performance profile
            <select className={field} value={settings.output ? 'manual' : settings.performancePreference ?? 'balanced'}
              onChange={(event) => {
                const value = event.target.value
                if (value === 'manual') void save({ output: recommended ?? null })
                else if (value === 'gameplay-first' || value === 'balanced' || value === 'quality-first') void save({ performancePreference: value, output: null })
              }}><option value="gameplay-first">Gameplay First</option><option value="balanced">Balanced</option>
              <option value="quality-first">Creator First</option><option value="manual">Full Control</option></select>
          </label>
          <p className="text-sm text-muted">Target for the selected profile is {recommended?.height}p · {recommended?.frameRate} fps · {recommended?.bitrateMbps} Mbps. Automatic output accounts for the selected source at capture start.</p>
          {settings.output && <StudioOutputControls snapshot={snapshot} disabled={working} onChange={(output) => void save({ output })} />}
          {snapshot.captureBusy && <p className="text-sm text-muted">Saved output changes apply to the next Compatibility recording.</p>}
        </fieldset>
        <div className="apx-rig-callout">
          <h3 className="font-semibold">Balanced recommendation</h3>
          <p className="text-sm text-muted">Uses the primary display, CPU capacity, installed memory, and Chromium’s encoder feature status. Applying it replaces the manual Compatibility output selection if one is set.</p>
          <button type="button" className={primaryButton} disabled={working || Boolean(recommendationMatches)}
            onClick={() => void persistChange(desktopBridge.studio.applyRecommendedProfile)}>{recommendationMatches ? 'Balanced applied' : 'Apply Balanced recommendation'}</button>
        </div>
        {simpleMode && <section className="apx-rig-simple-recommendations" aria-labelledby="rig-recommendations-heading">
          <h2 id="rig-recommendations-heading" className="font-semibold">Recommended for you</h2>
          <p className="text-sm text-muted">Recommendations use measured information. APX does not predict FPS gains or suggest system changes without evidence.</p>
          {findings.length ? <ul className="apx-rig-detail-list">{findings.map((finding, index) => <li key={`${finding.title}:${index}`}>
            <strong>{finding.title}</strong><span>{finding.supportingData} {finding.nextStep}</span>
            <details><summary>Why APX noticed this</summary><p>{finding.explanation} Potential impact: {finding.potentialImpact} · {finding.confidence} confidence.</p></details>
          </li>)}</ul> : <p className="text-sm">No system recommendation is ready from the available samples.</p>}
        </section>}
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Configuration history</h3>
            <button type="button" className={secondaryButton} disabled={working || !snapshot.configurationHistory.length}
              onClick={() => void persistChange(desktopBridge.studio.restorePreviousConfiguration)}>Restore previous configuration</button>
          </div>
          {snapshot.configurationHistory.length ? <ol className="apx-rig-detail-list">{snapshot.configurationHistory.slice(0, 5).map((change, index) => (
            <li key={`${change.at}:${index}`}><strong>{change.reason === 'recommendation' ? 'Applied recommendation' : change.reason === 'restore' ? 'Restored configuration' : 'Changed configuration'}</strong>
              <span>{describeConfiguration(change.before)} → {describeConfiguration(change.after)} · {new Date(change.at).toLocaleString()}</span>
            </li>
          ))}</ol> : <p className="text-sm text-muted">Changes to Compatibility output and Gameplay Mode appear here.</p>}
        </section>
      </>}
      {mode === 'capabilities' && <>
        <h2 className="font-semibold">Media capability checks</h2>
        <dl className="apx-rig-detail-list">
          <div><dt>Native H.264 · 1080p60 test</dt><dd>{snapshot.nativeTelemetry?.hardware === 'confirmed' ? 'Hardware encoder active'
            : snapshot.nativeEncoder?.status === 'verified' ? 'Hardware encoding verified' : snapshot.nativeEncoder?.status === 'failed' ? 'Calibration failed'
              : snapshot.nativeEncoder?.status === 'unconfirmed' ? 'Encoded footage decoded successfully · hardware unconfirmed'
                : snapshot.canCalibrate ? 'Available to test' : 'Unavailable in this build'}</dd></div>
          <div><dt>Chromium hardware video encode</dt><dd>{system.hardwareVideoEncoding ? 'Enabled by Chromium · runtime encoder unverified' : 'Unavailable'}</dd></div>
          <div><dt>Native HEVC and AV1 capture</dt><dd>Unavailable</dd></div>
          <div><dt>Hardware decoder verification</dt><dd>Unavailable</dd></div>
        </dl>
        {snapshot.nativeEncoder?.testedAt && <p className="text-sm text-muted">Last tested {new Date(snapshot.nativeEncoder.testedAt).toLocaleString()}
          {snapshot.nativeEncoder.frames != null && ` · ${snapshot.nativeEncoder.frames} submitted frames in ${((snapshot.nativeEncoder.wallMs ?? 0) / 1000).toFixed(2)} seconds`}</p>}
        <p className="text-sm text-muted">Calibration encodes generated video and checks that it plays back. It takes about five seconds of test footage and leaves your recording settings in place.</p>
        <div className="flex flex-wrap gap-2">{calibrating
          ? <><p role="status">Testing Native H.264…</p><button type="button" className={secondaryButton} onClick={() => desktopBridge.studio.cancelCalibration()}>Cancel calibration</button></>
          : <button type="button" className={primaryButton} disabled={!snapshot.canCalibrate || busy || settings.gameplayMode}
            onClick={() => void calibrate()}>Run encoder calibration</button>}</div>
      </>}
      {mode === 'startup' && <section className="grid gap-4" aria-labelledby="rig-startup-heading">
        <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="rig-startup-heading" className="font-semibold">Startup applications</h2>
          <p className="text-sm text-muted">Read-only classification first. APX can change recognized optional entries in the current user Run key only, after a native confirmation.</p></div>
          <button type="button" className={secondaryButton} disabled={startupBusy || auditBusy} onClick={() => {
            setAuditBusy(true)
            void Promise.all([desktopBridge.studio.getRigStartupEntries(), desktopBridge.studio.getRigOptimizationHistory()])
              .then(([entries, history]) => { setStartupEntries(entries); setOptimizationHistory(history) })
              .catch(cause => setError(cause instanceof Error ? cause.message : 'Startup applications could not be rescanned.'))
              .finally(() => setAuditBusy(false))
          }}><RefreshCw size={14} />Rescan</button></header>
        <label className="flex items-center gap-2"><Search size={14} aria-hidden="true" /><input className={field} value={startupQuery} onChange={event => setStartupQuery(event.target.value)} placeholder="Search startup applications" /></label>
        {auditBusy ? <p role="status">Scanning current-user startup entries…</p> : startupEntries.length ? <div className="overflow-x-auto"><table className="w-full min-w-[42rem] text-left text-sm"><thead><tr><th>Application</th><th>Publisher</th><th>Source</th><th>Status</th><th>Impact</th><th>Action</th></tr></thead><tbody>
          {startupEntries.filter(entry => `${entry.name} ${entry.publisher ?? ''} ${entry.category}`.toLowerCase().includes(startupQuery.toLowerCase())).map(entry => <tr key={entry.name}>
            <td><strong>{entry.name}</strong><small className="block text-muted">{entry.executableAvailable == null ? 'Executable availability unavailable' : entry.executableAvailable ? 'Executable found' : 'Executable unavailable'}</small></td>
            <td>{entry.publisher ?? 'Unavailable'}</td><td>{entry.location}</td><td>{entry.enabled ? 'Enabled' : 'Disabled'} · {entry.category.replaceAll('-', ' ')}</td>
            <td>Not measured</td><td><button type="button" className={secondaryButton} disabled={startupBusy || !entry.canChange || entry.protected}
              title={!entry.canChange ? 'APX protects unknown, system, security and unverified startup entries.' : undefined}
              onClick={() => void changeStartup(entry, !entry.enabled)}>{entry.enabled ? 'Disable' : 'Restore'}</button></td>
          </tr>)}</tbody></table>
          <p className="text-xs text-muted">Startup impact is not measured. System-wide Run keys, Startup folders, scheduled tasks and service startup entries are not modified by this manager.</p></div>
          : <p role="status">No current-user Run entries were detected, or this platform does not support the Windows startup manager.</p>}
        {optimizationHistory.some(entry => entry.actionId === 'windows:user-startup') && <section aria-labelledby="rig-startup-history-heading"><h3 id="rig-startup-history-heading" className="font-semibold">Startup change history</h3>
          <ul className="apx-rig-detail-list">{optimizationHistory.filter(entry => entry.actionId === 'windows:user-startup').slice().reverse().slice(0, 10).map(entry => {
            const name = typeof entry.proposed === 'object' && entry.proposed && 'name' in entry.proposed ? String(entry.proposed.name) : 'Startup application'
            return <li key={entry.id}><strong>{name} · {entry.status}</strong><span>{new Date(entry.createdAt).toLocaleString()}{entry.error ? ` · ${entry.error}` : ''}</span>
              {entry.status === 'verified' && <button type="button" className={secondaryButton} disabled={startupBusy} onClick={() => void restoreStartup(entry.id)}>Restore previous state</button>}</li>
          })}</ul></section>}
      </section>}
      {(mode==='lab'||mode==='games')&&<p className="text-sm text-muted">Target context · {system.cpuModel??'CPU unavailable'} · {percent(system.systemCpuPercent)} CPU · {gib(system.memoryAvailableBytes)} RAM free · {gpuTelemetry?.name??system.gpuAdapters?.[0]?.name??'GPU unavailable'} · {percent(gpuTelemetry?.graphicsPercent??null)} GPU · {gib(gpuTelemetry?.dedicatedUsedBytes)} / {gib(gpuTelemetry?.dedicatedCapacityBytes)} VRAM · {gpuTelemetry?.temperatureC??'—'} °C</p>}
      {mode === 'lab' && settings && <Lab profiles={settings.rigGameProfiles} globalTarget={settings.rigPerformanceTarget} globalDisplayId={settings.rigPerformanceDisplayId} displays={system.displays} detected={snapshot.gameBoost?.sessions.filter(s=>!s.endedAt).map(s=>s.profileId)} save={saveGameProfiles} focusRunId={focusRunId}/>}
      {mode==='drivers'&&<DriverIntelligence advanced={!simpleMode}/>}
      {mode==='stability'&&system&&<StabilityLab system={system} advanced={!simpleMode}/>}
      {mode==='tuning'&&system&&<HardwareTuning system={system} advanced={!simpleMode}/>}
      {mode==='center'&&settings&&<OptimizationCenter snapshot={snapshot} advanced={!simpleMode} lab={()=>openLab?.()} memory={openMemory}/>}
      {mode==='adaptive'&&settings&&<AdaptiveWorkspace snapshot={snapshot.gameBoost} profiles={settings.rigGameProfiles}
        objective={settings.rigPerformanceTarget} advanced={!simpleMode} change={async command=>{await desktopBridge.studio.engineControl(command);await refreshRef.current?.(true)}}
        review={id=>void activateGameMonitoring(id)} stop={id=>void stopGameMonitoring(id)} open={openLab} openMemory={openMemory}/>}
      {mode==='receipts'&&settings&&<ReceiptHistory links={settings.rigGuard.links} advanced={!simpleMode} openLab={openLab}/>}
      {mode==='guard'&&settings&&<GuardWorkspace colors={graphColors} sessions={snapshot.gameBoost?.sessions??[]} p={settings.rigGuard} save={rigGuard=>void save({rigGuard})} stop={id=>void stopGameMonitoring(id)} openLab={openLab}/>}
      {mode === 'memory' && <OptimizationMemory contexts={settings?.rigGuard.links.map(l=>({run:l.run,session:snapshot.gameBoost?.sessions.find(s=>s.id===l.session)}))} advanced={!simpleMode} onOpenLab={runId=>openLab?.(runId)}/>}
      {mode === 'games' && <section className="grid gap-4" aria-labelledby="rig-games-heading">
        <header><h2 id="rig-games-heading" className="font-semibold">Adaptive Performance Engine · Game library</h2>
          <p className="text-sm text-muted">Installed discovery is read-only. APX verifies installation folders and never launches games or injects into processes.</p></header>
        <div className="flex flex-wrap items-center gap-3"><button type="button" className={secondaryButton} disabled={gameScanBusy} onClick={() => void scanInstalledGames()}>{gameScanBusy ? 'Scanning launchers…' : 'Quick Scan'}</button>
          <button type="button" className={secondaryButton} disabled={gameScanBusy} onClick={() => void scanGameFolder()}>Deep Scan Folder…</button>
          {gameScanBusy&&deepScanProgress&&<><span role="status" className="text-xs text-muted">{deepScanProgress.current==='Complete'?'Finished':deepScanProgress.paused?deepScanProgress.current:`Scanned ${deepScanProgress.directories} of at most ${deepScanProgress.maximum} folders`} · {deepScanProgress.candidates} candidates</span>{!deepScanProgress.paused?<button type="button" className={secondaryButton} onClick={()=>void desktopBridge.studio.pauseRigGameDeepScan()}>Pause</button>:<button type="button" className={secondaryButton} onClick={()=>void desktopBridge.studio.resumeRigGameDeepScan()}>Resume</button>}<button type="button" className={secondaryButton} onClick={()=>void desktopBridge.studio.cancelRigGameDeepScan()}>Cancel scan</button></>}
          <span className="text-xs text-muted">Steam and Epic manifests are supported. Deep Scan only inspects the folder you select; uncertain candidates require review.</span></div>
        {gameAdapters.length > 0 && <ul className="grid gap-2 md:grid-cols-2" aria-label="Game launcher support">{gameAdapters.map(adapter=><li key={adapter.launcher} className="rounded border border-line p-2 text-sm"><strong className="capitalize">{adapter.launcher}</strong><small className="block text-muted">{adapter.support==='unavailable'?'Unsupported adapter':adapter.available?'Available':'Not detected'} · {adapter.reason}</small></li>)}</ul>}
        <p role="status" className="text-sm text-muted">{statusText(automatic)}</p>
        {automatic.games.filter(g=>!settings?.rigGameProfiles.some(p=>p.installationDirectory===g.installPath)).map(g=><p key={g.installationId}>{g.name} · Installed · No linked Rig profile</p>)}
        {!!pendingReview.length&&<button className={secondaryButton} onClick={()=>setInstalledGames(pendingReview)}>Review uncertain installations ({pendingReview.length})</button>}
        {settings&&<details className="rounded-lg border border-line p-3"><summary>Discovery settings</summary>
          {!!settings.rigGameDiscovery.ignoredGameIds.length&&<details><summary>Ignored discovery entries</summary>
          {settings.rigGameDiscovery.ignoredGameIds.map(id=><button className={secondaryButton} key={id} onClick={()=>void saveGameDiscovery({ignoredGameIds:settings.rigGameDiscovery.ignoredGameIds.filter(key=>key!==id)})}>Allow {id}</button>)}</details>}<div className="mt-3 grid gap-2 md:grid-cols-2">
          <label className="flex gap-2"><input type="checkbox" checked={settings.rigGameDiscovery.automaticQuickScan} onChange={event=>void saveGameDiscovery({automaticQuickScan:event.target.checked})}/>Automatically find installed games on this PC</label>
          <label className="flex gap-2"><input type="checkbox" checked={settings.rigGameDiscovery.startupRefresh} onChange={event=>void saveGameDiscovery({startupRefresh:event.target.checked})}/>Refresh launcher manifests at startup</label>
          <label className="flex gap-2"><input type="checkbox" checked={settings.rigGameDiscovery.liveNotifications} onChange={event=>void saveGameDiscovery({liveNotifications:event.target.checked})}/>Offer known unregistered games found in process monitoring</label>
          <label>Max directories per Deep Scan<select className={field} value={settings.rigGameDiscovery.maximumDirectories} onChange={event=>void saveGameDiscovery({maximumDirectories:Number(event.target.value)})}><option value={1000}>1,000</option><option value={3000}>3,000</option><option value={6000}>6,000</option><option value={10000}>10,000</option></select></label>
          <label>Maximum folder depth<select className={field} value={settings.rigGameDiscovery.maximumDepth} onChange={event=>void saveGameDiscovery({maximumDepth:Number(event.target.value)})}><option value={3}>3</option><option value={5}>5</option><option value={8}>8</option></select></label>
          <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={async()=>{const locations=await desktopBridge.studio.pickRigGameFolders();if(locations.length)await saveGameDiscovery({libraryLocations:[...new Set([...settings.rigGameDiscovery.libraryLocations,...locations])].slice(0,40)})}}>Add library locations…</button>
            <button type="button" className={secondaryButton} disabled={gameScanBusy||!settings.rigGameDiscovery.libraryLocations.length} onClick={()=>void scanConfiguredGameLocations()}>Scan configured locations</button>
            <button type="button" className={secondaryButton} onClick={async()=>{const folder=await desktopBridge.studio.pickRigGameFolder();if(folder)await saveGameDiscovery({excludedDirectories:[...new Set([...settings.rigGameDiscovery.excludedDirectories,folder])].slice(0,40)})}}>Exclude folder…</button></div>
          {(system.volumes??[]).filter(volume=>volume.type==='Fixed'||volume.type==='Removable').length>0&&<fieldset className="grid gap-1 text-sm"><legend>Local volumes to include</legend>{(system.volumes??[]).filter(volume=>volume.type==='Fixed'||volume.type==='Removable').map(volume=>{const root=/^[a-z]:$/i.test(volume.mount)?`${volume.mount}\\`:volume.mount;const checked=settings.rigGameDiscovery.libraryLocations.some(value=>value.toLowerCase()===root.toLowerCase());return <label key={root} className="flex gap-2"><input type="checkbox" checked={checked} onChange={event=>void saveGameDiscovery({libraryLocations:event.target.checked?[...new Set([...settings.rigGameDiscovery.libraryLocations,root])].slice(0,40):settings.rigGameDiscovery.libraryLocations.filter(value=>value.toLowerCase()!==root.toLowerCase())})}/>{volume.mount} {volume.label??''} · {volume.availableBytes?`${(volume.availableBytes/1073741824).toFixed(0)} GiB free`:''}</label>})}</fieldset>}
          <div className="grid gap-1 text-xs text-muted"><span>Custom library folders: {settings.rigGameDiscovery.libraryLocations.filter(value=>!system.volumes?.some(volume=>value.toLowerCase()===volume.mount.toLowerCase()||value.toLowerCase()===`${volume.mount.toLowerCase()}\\`)).join(' · ')||'None'}</span><span>Excluded folders: {settings.rigGameDiscovery.excludedDirectories.length?settings.rigGameDiscovery.excludedDirectories.map(folder=><button key={folder} type="button" className="mr-2 underline" onClick={()=>void saveGameDiscovery({excludedDirectories:settings.rigGameDiscovery.excludedDirectories.filter(value=>value!==folder)})}>{folder} ×</button>):'None'}</span></div>
          <div className="grid grid-cols-2 gap-1 text-sm">{(['steam','epic','ubisoft','riot','battlenet','ea','xbox','gog','rockstar','minecraft'] as const).map(launcher=><label key={launcher} className="flex gap-2"><input type="checkbox" checked={settings.rigGameDiscovery.enabledLaunchers.includes(launcher)} onChange={event=>{const next=event.target.checked?[...settings.rigGameDiscovery.enabledLaunchers,launcher]:settings.rigGameDiscovery.enabledLaunchers.filter(item=>item!==launcher);void saveGameDiscovery({enabledLaunchers:next})}}/><span className="capitalize">{launcher}</span></label>)}</div>
        </div></details>}
        {settings?.rigGameDiscovery.liveNotifications&&discoveredProcessCandidates.length>0&&<section className="grid gap-2 rounded-lg border border-accent/40 bg-surface p-3" aria-label="Unregistered running game candidates"><h3 className="font-semibold">Running games to review</h3><p className="text-xs text-muted">Candidates come from the existing process monitor's explicit game identity list. APX does not infer games from GPU use.</p>{discoveredProcessCandidates.map(process=><div key={`${process.pid}:${process.startedAt}`} className="flex flex-wrap items-center justify-between gap-2"><span>{process.name} · PID {process.pid}</span><div className="flex gap-2"><button type="button" className={secondaryButton} onClick={()=>{const name=process.name.replace(/\.exe$/i,'');setGameNameDraft(name);setGameExecutablesDraft(name);setGameExecutablePaths(process.executablePath?[{name,path:process.executablePath}]:[]);if(process.executablePath)setGameInstallationDraft(process.executablePath.replace(/[\\/][^\\/]+$/,''))}}>Add game</button><button type="button" className={secondaryButton} onClick={()=>setDismissedGameCandidates(values=>[...values,process.name.toLowerCase()])}>Dismiss</button><button type="button" className={secondaryButton} onClick={()=>void saveGameDiscovery({ignoredGameIds:[...settings.rigGameDiscovery.ignoredGameIds,process.name.toLowerCase()]})}>Ignore permanently</button></div></div>)}</section>}
        {installedGames.length > 0 && <ul className="grid gap-2 md:grid-cols-2" aria-label="Installed games">{installedGames.map(game => <li key={game.installationId} className="flex items-center justify-between gap-3 rounded border border-line p-2 text-sm">
          <span><strong>{game.name}</strong><small className="block text-muted">{game.launchers.map(link=>`${link.launcher} · ${link.id}`).join(' · ')}{game.installVerified?' · installation verified':' · metadata only'} · executable association requires review</small></span>
          <button type="button" className={secondaryButton} onClick={() => {setEditingGameId(null);setGameNameDraft(game.name);setGameInstallationDraft(game.installPath);setGameExecutablePaths(game.executableCandidates.map(item=>({path:item.path,name:item.name})));setGameExecutablesDraft(game.executableCandidates.map(item=>item.name).join('; '));setGameLauncherDraft(game.launchers)}}>Review / Add</button></li>)}</ul>}
        <div className="flex flex-wrap items-end gap-2"><label>Search games<input className={field} value={gameSearch} onChange={event=>setGameSearch(event.target.value)} placeholder="Search by title or executable"/></label>
          <label>Launcher<select className={field} value={gameLauncherFilter} onChange={event=>setGameLauncherFilter(event.target.value)}><option value="all">All launchers</option>{(['steam','epic','ubisoft','ea','battlenet','riot','xbox','gog','rockstar','minecraft','manual'] as const).map(value=><option key={value} value={value}>{value==='manual'?'Manual / unknown':value}</option>)}</select></label>
          <label>Sort<select className={field} value={gameSort} onChange={event=>setGameSort(event.target.value as 'name'|'recent')}><option value="name">Name</option><option value="recent">Recently played</option></select></label>
          <div className="flex gap-2"><button type="button" aria-pressed={gameLibraryView==='grid'} className={secondaryButton} onClick={()=>setGameLibraryView('grid')}>Grid</button><button type="button" aria-pressed={gameLibraryView==='list'} className={secondaryButton} onClick={()=>setGameLibraryView('list')}>List</button></div>
        </div>
        <form className="grid gap-3 rounded-lg border border-line bg-surface p-3 md:grid-cols-2" onSubmit={event => { event.preventDefault(); void addGameProfile() }}>
          <label>Game name<input className={field} value={gameNameDraft} onChange={event => setGameNameDraft(event.target.value)} maxLength={80} required /></label>
          <label>Executable names<input className={field} value={gameExecutablesDraft} onChange={event => setGameExecutablesDraft(event.target.value)} placeholder="game.exe; game-win64.exe" /></label>
          <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={()=>void addSelectedGameExecutables()}>Choose executable(s)…</button>
            <button type="button" className={secondaryButton} onClick={async()=>{const shortcut=await desktopBridge.studio.pickRigGameShortcut();if(shortcut)setGameExecutablePaths(current=>[...current,shortcut].slice(0,20))}}>Add shortcut…</button>
            <button type="button" className={secondaryButton} onClick={async()=>setGameInstallationDraft(await desktopBridge.studio.pickRigGameFolder()??'')}>Choose installation folder…</button>
            <button type="button" className={secondaryButton} onClick={async()=>setGameArtworkDraft(await desktopBridge.studio.pickRigGameArtwork()??undefined)}>Choose artwork…</button></div>
          <div className="rounded border border-dashed border-line p-3 text-sm" onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();void desktopBridge.studio.validateDroppedRigGameExecutables([...event.dataTransfer.files]).then(items=>setGameExecutablePaths(current=>[...current,...items].filter((item,index,all)=>all.findIndex(value=>value.path.toLowerCase()===item.path.toLowerCase())===index).slice(0,20)))}}>Drop gameplay executable files here. APX validates their paths and never runs them.</div>
          {(gameInstallationDraft||gameExecutablePaths.length>0)&&<div className="grid gap-1 text-xs text-muted">{gameInstallationDraft&&<p>Install folder: {gameInstallationDraft}</p>}{gameExecutablePaths.map((item,index)=><div key={item.path} className="flex flex-wrap items-center gap-2"><span>{index===0?'Primary':'Associated'} executable: {item.name} · {item.path}</span>{index>0&&<button type="button" className={secondaryButton} onClick={()=>setGameExecutablePaths(current=>[current[index]!,...current.filter((_,i)=>i!==index)])}>Make primary</button>}<button type="button" className={secondaryButton} onClick={()=>setGameExecutablePaths(current=>current.filter((_,i)=>i!==index))}>Remove</button></div>)}</div>}
          {gameArtworkDraft&&<img src={gameArtworkDraft} alt={`${gameNameDraft||'Game'} artwork preview`} className="h-24 w-40 rounded object-cover"/>}
          <div className="flex gap-2"><button type="submit" className={primaryButton} disabled={working}>{editingGameId?'Save game changes':'Add game profile'}</button>{editingGameId&&<button type="button" className={secondaryButton} onClick={()=>{setEditingGameId(null);setGameNameDraft('');setGameExecutablesDraft('');setGameInstallationDraft('');setGameExecutablePaths([]);setGameArtworkDraft(undefined)}}>Cancel edit</button>}</div>
        </form>
        {filteredGameProfiles.length ? <ul className={gameLibraryView==='grid'?'grid gap-3 md:grid-cols-2 xl:grid-cols-3':'grid gap-3'}>{filteredGameProfiles.map(profile => {
          const match = detectRunningRigGames([profile], snapshot.processMonitor?.processes ?? [])[0]
          return <li key={profile.id} className="rounded-lg border border-line bg-surface p-3">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3">{profile.artworkDataUrl&&<img src={profile.artworkDataUrl} alt="" className="h-14 w-20 rounded object-cover"/>}<div><strong>{profile.name}</strong>
              <p className="text-xs text-muted">{profile.executableNames.map(name => `${name}.exe`).join(', ')}</p>
              <p className="text-xs text-muted">{profile.installationDirectory??'Install folder not recorded'}</p>
              <p role="status" className="text-sm">{snapshot.processMonitor?.available ? match?.running ? 'Detected running' : 'Not running' : 'Process detection unavailable'}</p>
            </div></div><div className="flex gap-2"><button type="button" className={secondaryButton} onClick={()=>editGameProfile(profile)}>Edit</button><button type="button" className={secondaryButton} disabled={working} onClick={() => void removeProfile(profile)}>Remove</button></div></div>
            <div className="mt-3 grid gap-3 md:grid-cols-3"><label>Profile preset<select className={field} value={profile.preset} disabled={working} onChange={event => {
              const preset = event.target.value as RigGameProfile['preset']; const goal: RigGameProfile['performanceGoal'] = preset === 'competitive' ? 'competitive' : preset === 'quality' ? 'visual-quality' : preset === 'creator' ? 'content-creation' : preset === 'custom' ? 'custom' : 'balanced'
              void saveGameProfiles(settings.rigGameProfiles.map(item => item.id === profile.id ? { ...item, preset, performanceGoal: goal } : item))
            }}><option value="competitive">Competitive</option><option value="balanced">Balanced</option><option value="quality">Quality</option><option value="creator">Creator</option><option value="custom">Custom</option></select></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={profile.autoBoostApproved} disabled={working} onChange={event => void saveGameProfiles(settings.rigGameProfiles.map(item => item.id === profile.id ? { ...item, autoBoostApproved: event.currentTarget.checked } : item))} />Auto-start session monitoring</label>
              {!simpleMode&&<details><summary>Frame Guard thresholds</summary>
                {(['spike','drop','seconds'] as const).map((k,i)=><label className="block" key={k}>{['Stutter ms (15–500)','FPS drop % (5–80)','Sustained seconds (2–30)'][i]}
                <input className={field} type="number" defaultValue={(profile.guard??defaults)[k]} onBlur={e=>{
                  const guard={...defaults,...profile.guard,[k]:Number(e.target.value)}
                  if(validLimits(guard))void saveGameProfiles(settings.rigGameProfiles.map(v=>v.id===profile.id?{...v,guard}:v))
                  else e.target.value=String((profile.guard??defaults)[k])
                }}/></label>)}
                <small>Changing thresholds or FPS objective restarts the measurement window.</small></details>}
              <TargetControl target={profile.target??settings.rigPerformanceTarget} inherited={profile.target===undefined} allowInherit
                hz={resolveDisplay(system.displays,profile.displayId??settings.rigPerformanceDisplayId).display?.refreshRate}
                save={target=>void saveGameProfiles(settings.rigGameProfiles.map(v=>{
                  if(v.id!==profile.id)return v
                  if(target===undefined){const {target:_target,...rest}=v;return rest}
                  return {...v,target}
                }))}/>
              <label>Gaming display for refresh matching<select className={field} value={profile.displayId??settings.rigPerformanceDisplayId??''} disabled={working} onChange={event=>void saveGameProfiles(settings.rigGameProfiles.map(v=>{
                if(v.id!==profile.id)return v
                if(!event.target.value){const {displayId:_displayId,...rest}=v;return rest}
                return {...v,displayId:event.target.value}
              }))}><option value="">Automatic (single display only)</option>{system.displays.map(display=><option key={display.id} value={display.id}>{display.label} · {display.width}×{display.height} · {display.refreshRate||'unknown'} Hz{display.primary?' · Primary':''}</option>)}</select>
                <small className="text-muted">Game-window monitor association is unavailable here. Multi-monitor refresh targets require an explicit display choice.</small></label>
              <label>Goal preset<select className={field} value={profile.performanceGoal} disabled={working} onChange={event => {
                const performanceGoal = event.currentTarget.value as RigGameProfile['performanceGoal']
                void saveGameProfiles(settings.rigGameProfiles.map(item => item.id === profile.id ? { ...item, performanceGoal } : item))
              }}>{['competitive','balanced','casual','visual-quality','gaming-recording','content-creation','battery-efficiency','custom'].map(goal => <option key={goal}>{goal}</option>)}</select></label>
              {!simpleMode && <label><input type="checkbox" checked={profile.allowPlan !== false} disabled={working} onChange={event => void saveGameProfiles(settings.rigGameProfiles.map(item => item.id === profile.id ? { ...item, allowPlan: event.currentTarget.checked } : item))}/> Allow temporary power plan proposals</label>}
              <label><input type="checkbox" checked={!!profile.collectFrames} disabled={working} onChange={event => void saveGameProfiles(settings.rigGameProfiles.map(item => item.id === profile.id ? { ...item, collectFrames: event.currentTarget.checked } : item))}/> Measure frames with signed Intel PresentMon (only where permitted)</label>
              <p className="self-center text-xs text-muted">{snapshot.gameBoost?.grants?.includes(profile.id) ? 'One exact plan transition is authorized. Benefit is evaluated separately in the Lab. Disable auto-start or temporary plan proposals to revoke it.' : 'Monitoring alone never authorizes changes. Review and approve a proposal to save exact-action authorization.'}</p>
            </div>
            {(() => {
              const session = snapshot?.gameBoost?.sessions.slice().reverse().find(item => item.profileId === profile.id)
              const live = session && ['game-detected', 'preparing', 'awaiting-approval', 'boost-active', 'monitoring', 'degraded', 'restoring'].includes(session.state)
              return <div className="mt-3 flex flex-wrap items-center gap-2">
                <AttachEvidence module="My Rig" read={()=>({kind:'Registered profile',game:label(profile.name),at:Date.now(),lines:[label(profile.name)+' · target '+label(profile.target??settings.rigPerformanceTarget),'Game Boost last state · '+label(session?.state),'Most recent session · '+(session?.startedAt?new Date(session.startedAt).toLocaleString():'unavailable')]})}/><span className="text-xs text-muted">Session: {session?.state ?? 'idle'}{session?.startedAt ? ` · ${Math.max(0, Math.floor(((session.endedAt ?? Date.now()) - session.startedAt) / 1000))} sec` : ''}</span>
                {match?.running && session && ['game-detected','monitoring'].includes(session.state) && <button type="button" className={primaryButton} onClick={() => void activateGameMonitoring(profile.id)}>Review Game Boost</button>}
                {live && <button type="button" className={secondaryButton} onClick={() => void stopGameMonitoring(profile.id)}>Stop session</button>}
                {session&&settings.rigGuard.enabled&&(!session.endedAt||settings.rigGuard.post)&&<p className="w-full text-sm">Frame Guard · {guardMessage(session.report?.frames?.guard,session.endedAt??Date.now())} Menus and loading may affect readings.</p>}
                {session && <BoostResults session={session} advanced={!simpleMode} />}
                {!simpleMode && <details className="w-full text-xs"><summary>Restoration history</summary>{snapshot.gameBoost?.sessions.filter(s => s.profileId === profile.id && s.appliedActions.length).map(s => <p key={s.id}>{new Date(s.startedAt).toLocaleString()} · {s.report?.plan ?? 'Power plan'} · {s.restoreStatus} · {s.appliedActions.join(', ')}</p>)}</details>}
              </div>
            })()}
            <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={()=>openLab?.()}>Optimization Lab</button><button type="button" className={secondaryButton} onClick={()=>openMemory?.()}>Optimization Memory</button></div>
          </li>
        })}</ul> : <p className="text-sm text-muted">{settings?.rigGameProfiles.length?'No games match those filters.':'No games configured. Add a game to create its local profile.'}</p>}
      </section>}
      {mode === 'system-audit' && <section className="grid gap-4" aria-labelledby="rig-system-audit-heading">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="rig-system-audit-heading" className="font-semibold">System configuration audit</h2>
          <p className="text-xs text-muted">Read-only Windows configuration scan. APX will not change system settings.</p></div>
          <button type="button" className={secondaryButton} disabled={auditBusy} onClick={() => {
            setAuditBusy(true); setError('')
            void desktopBridge.studio.scanSystemConfiguration().then(setSystemAudit).catch(cause => setError(cause instanceof Error ? cause.message : 'System configuration scan failed.')).finally(() => setAuditBusy(false))
          }}><RefreshCw size={15} /> {auditBusy ? 'Scanning…' : 'Rescan'}</button>
        </div>
        {systemAudit && <><p className="text-xs text-muted">Scanned {new Date(systemAudit.scannedAt).toLocaleString()}{systemAudit.changedSections.length ? ` · Changed since prior scan: ${systemAudit.changedSections.join(', ')}` : systemAudit.previousScanAt ? ' · No tracked configuration changes detected' : ''}</p>
          <div className="grid gap-3 md:grid-cols-2">{auditFields(systemAudit).map(({ title, field: item }) => <article key={title} className="rounded-lg border border-line bg-surface p-3">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-medium">{title}</h3><span className="text-xs text-muted">{auditStatusLabel(item.status)}</span></div>
            {item.detail && <p className="mt-1 text-xs text-muted">{item.detail}</p>}
            {item.value !== null && <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-muted">{JSON.stringify(item.value, null, 2)}</pre>}
          </article>)}</div></>}
      </section>}
      {mode === 'recording' && <fieldset disabled={busy} className="grid gap-4" data-settings-target="recording-engine">
        <h2 className="font-semibold">Capture engine and output</h2>
        <label>Foundation<select className={field} value={settings.foundation ?? 'simple'} onChange={(e) => void save({ foundation: e.target.value as StudioSettings['foundation'] })}>
          <option value="simple">Simple</option><option value="custom">Custom</option><option value="advanced">Advanced</option></select></label>
        <label>Recording engine<select className={field} value={settings.recordingBackend} onChange={(e) => void save({ recordingBackend: e.target.value as StudioSettings['recordingBackend'] })}>
          <option value="auto">Automatic</option><option value="chromium">Compatibility</option><option value="native" disabled={!snapshot.canCalibrate}>Native — Experimental</option></select></label>
        {settings.recordingBackend !== 'native' ? <StudioOutputControls snapshot={snapshot} disabled={busy} onChange={(output) => void save({ output })} /> : <>
          <StudioNativeAudioControls settings={settings} disabled={busy} onChange={(patch) => void save(patch)} selectClass={field} />
          <label><input type="checkbox" checked={settings.nativeRemux} onChange={(e) => void save({ nativeRemux: e.target.checked })} /> Remux to standard MP4 after recording</label>
        </>}
        <Link className={secondaryButton} to="/settings/storage">Recording folder</Link>
      </fieldset>}
      {mode === 'replay' && <fieldset disabled={busy} className="grid gap-4">
        <h2 className="font-semibold">Rolling replay buffer</h2>
        <label data-settings-target="replay-duration">Replay duration<select className={field} value={settings.replayDurationSeconds} onChange={(e) => void save({ replayDurationSeconds: Number(e.target.value) })}>
          {STUDIO_REPLAY_DURATIONS.map((duration) => <option key={duration} value={duration}>{duration} seconds</option>)}</select></label>
        <label><input type="checkbox" checked={settings.capturePreference === 'both'} onChange={(e) => void save({ capturePreference: e.target.checked ? 'both' : 'full-session' })} /> Keep a replay buffer while recording</label>
        {budget && <p className="text-sm text-muted">Estimated encoded buffer size {Math.round(budget.replayBytes / 1e6)} MB at the configured bitrate, including audio and estimated container overhead.</p>}
        <div className="flex flex-wrap gap-2"><Link className={secondaryButton} to="/settings/keybinds">Save Replay shortcut</Link>
          <Link className={secondaryButton} to="/settings/storage">Replay storage</Link></div>
      </fieldset>}
      {mode === 'replay' && <section className="grid gap-3 border-t border-line pt-4">
        <h2 className="font-semibold">Recording highlights</h2>
        <p className="text-sm text-muted">Mark a highlight during an active full recording. Studio saves the timestamp with the recording for use in Editor.</p>
        <p className="text-xs text-muted">Default clip ranges apply when making new clips from markers. Individual edits take precedence.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {([
            ['highlightBeforeSeconds', 'Default seconds before', 0],
            ['highlightAfterSeconds', 'Default seconds after', 0.1],
          ] as const).map(([key, label, min]) => <label key={key}>{label}
            <input className={field} key={settings[key]} defaultValue={settings[key]} disabled={working} type="number" min={min} max={300} step={0.1}
              onBlur={(event) => {
                const value = event.currentTarget.valueAsNumber
                if (Number.isFinite(value) && value >= min && value <= 300 && value !== settings[key]) void save({ [key]: value })
                else event.currentTarget.value = String(settings[key])
              }} />
          </label>)}
        </div>
        <div className="flex flex-wrap gap-2"><Link className={secondaryButton} to="/settings/keybinds">Mark Highlight shortcut</Link>
          <Link className={secondaryButton} to="/settings/notifications">Highlight confirmations</Link>
          <Link className={secondaryButton} to="/settings/overlay">Confirmation sound</Link></div>
      </section>}
      {mode === 'storage' && <section className="grid gap-3" data-settings-target="recording-folder">
        <h2 className="font-semibold">Recording destination</h2>
        <p className="break-all text-sm text-muted">{snapshot.storage.directory ?? 'Studio-managed storage'}</p>
        {snapshot.storage.directory && !snapshot.storage.exists && <p role="alert">The recording folder is unavailable. Reconnect the drive or choose another folder.</p>}
        {snapshot.storage.exists && !snapshot.storage.writable && <p role="alert">This folder is read-only. Choose a writable recording folder.</p>}
        <StudioVolumeCapacity storage={snapshot.storage} bytesPerSecond={budget?.bytesPerSecond ?? null} />
        <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} disabled={busy} onClick={() => void folder()}>Choose recording folder</button>
          {snapshot.storage.exists && <button type="button" className={secondaryButton} onClick={() => void openFolder()}>Open folder</button>}</div>
        <div className="grid gap-2 border-t border-line pt-3"><h3 className="text-sm font-semibold">Optional storage benchmark</h3>
          <p className="text-xs text-muted">Writes and reads a temporary file in the selected recording folder, then removes it. The app asks before starting. Read speed may reflect Windows file caching. Don’t run during gameplay.</p>
          <div className="flex flex-wrap items-end gap-2"><label>Test file size<select className={field} value={benchmarkSize} disabled={benchmarking} onChange={event => setBenchmarkSize(Number(event.target.value) as typeof benchmarkSize)}>
            {[16, 32, 64, 128].map(size => <option key={size} value={size}>{size} MiB</option>)}</select></label>
            {!benchmarking ? <button type="button" className={secondaryButton} disabled={!snapshot.storage.exists || !snapshot.storage.writable || busy} onClick={() => void benchmarkStorage()}>Run benchmark</button>
              : <><p role="status">Testing storage…</p><button type="button" className={secondaryButton} onClick={() => desktopBridge.studio.cancelStorageBenchmark()}>Cancel</button></>}</div>
          {benchmarkResult && <p role="status" className="text-sm">{benchmarkResult.sizeBytes / 1024 ** 2} MiB · write {benchmarkResult.writeMegabytesPerSecond?.toFixed(1) ?? 'Unavailable'} MiB/s · read {benchmarkResult.readMegabytesPerSecond?.toFixed(1) ?? 'Unavailable'} MiB/s · {benchmarkResult.durationMilliseconds.toFixed(0)} ms total</p>}
        </div>
        <h3 className="mt-3 text-sm font-semibold">Connected volumes</h3>
        {system.volumes?.length ? <ul className="apx-rig-detail-list">{system.volumes.map((volume) => <li key={volume.mount}>
          <strong>{volume.mount} {volume.label}</strong><span>{volume.type} · {gib(volume.totalBytes - volume.availableBytes)} used · {gib(volume.availableBytes)} free · {gib(volume.totalBytes)} total</span></li>)}</ul>
          : <p className="text-sm text-muted">Connected volume inventory unavailable.</p>}
      </section>}
      {busy && !working && (mode === 'recording' || mode === 'replay' || mode === 'storage') && <p role="status" className="text-sm text-muted">Finish the active capture to change its settings.</p>}
    </>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}{saved && <p role="status">{saved}</p>}
  </div>
}

function describeConfiguration(configuration: StudioRigConfiguration) {
  const { output, performancePreference, gameplayMode } = configuration
  const profile = output ? `Manual ${output.height}p/${output.frameRate} · ${output.bitrateMbps} Mbps · ${output.codec}`
    : performancePreference === 'gameplay-first' ? 'Gameplay First'
      : performancePreference === 'quality-first' ? 'Creator First' : 'Balanced'
  return gameplayMode ? `${profile}, Gameplay Mode on` : profile
}

function StudioVolumeCapacity({ storage, bytesPerSecond }: { storage: StudioSnapshot['storage']; bytesPerSecond: number | null }) {
  const { totalBytes, usedBytes, availableBytes } = storage
  if (!totalBytes || usedBytes == null || availableBytes === null) return <p className="text-sm text-muted">Volume capacity is unavailable. Choose a recording folder to check its drive.</p>
  const hours = bytesPerSecond && Math.max(0, availableBytes - 1024 ** 3) / bytesPerSecond / 3600
  return <div className="grid gap-2">
    <h3 className="text-sm font-semibold">Recording volume capacity</h3>
    <div className="apx-settings-capacity" aria-hidden="true"><span style={{ width: `${usedBytes / totalBytes * 100}%` }} />
      <span style={{ width: `${availableBytes / totalBytes * 100}%` }} /></div>
    <p className="flex flex-wrap gap-x-4 text-sm"><span><strong>{gib(usedBytes)}</strong> used</span>
      <span><strong>{gib(availableBytes)}</strong> available</span><span><strong>{gib(totalBytes)}</strong> total</span></p>
    {hours !== null && <p className="text-xs text-muted">Estimated {hours.toFixed(1)} hours at the target output, allowing 1 GiB of headroom. Actual usage varies with the footage.</p>}
  </div>
}

export function RigPage() {
  const location=useLocation(),{user}=useAuth()
  const mode=user&&location.state?.hubOwner===user.id?rigTabs.find(t=>t.mode===location.state.hubRig)?.mode:undefined
  return <section className="apx-settings-content rig-container"><div className="apx-settings-page apx-rig-page">
    <RigDashboard key={mode?location.key:'rig'} initialMode={mode}/>
  </div></section>
}

function RigUsageBar({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  const measured = value != null && Number.isFinite(value)
  const bounded = measured ? Math.max(0, Math.min(100, value)) : null
  return <div className="apx-rig-usage"><div><strong>{label}</strong><span className={bounded==null?'':'rig-percent'} style={bounded==null?undefined:{'--rig-value':Math.round(bounded)} as React.CSSProperties}>{bounded == null ? 'Unavailable' : `${bounded.toFixed(0)}%`}</span></div>
    {bounded!=null&&<progress max={100} value={bounded} aria-label={`${label} utilization`} />}
    <small>{detail}</small>
  </div>
}

function RigStatusCard({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <article className="apx-rig-status-card"><span>{title}</span><strong>{value}</strong><small>{detail}</small></article>
}

function RigTelemetryGraphs({ samples, metrics, combined, compact = false, expanded = false, colors: customColors = {}, showGrid = true, showTooltips = true, temperatureUnit = 'celsius' }: {
  samples: NonNullable<StudioRigSnapshot['resourceHistory']>
  metrics: RigGraphMetric[]
  combined: boolean
  compact?: boolean
  expanded?: boolean
  colors?: Partial<Record<RigGraphMetric, string>>
  showGrid?: boolean
  showTooltips?: boolean
  temperatureUnit?: 'celsius' | 'fahrenheit'
}) {
  const availableMetrics = metrics
  const colors: Record<RigGraphMetric, string> = { cpu: customColors.cpu ?? 'var(--apx-accent)', memory: customColors.memory ?? '#7ea7ff',
    gpu: customColors.gpu ?? '#ef4444', vram: customColors.vram ?? '#a78bfa', encoder: customColors.encoder ?? '#f59e0b',
    temperature: customColors.temperature ?? '#fb7185', disk: customColors.disk ?? '#38bdf8', network: customColors.network ?? '#34d399' }
  const labels: Record<RigGraphMetric, string> = { cpu: 'System CPU', memory: 'System memory used', gpu: 'GPU utilization', vram: 'Dedicated VRAM', encoder: 'GPU encoder',
    temperature: `GPU temperature (${temperatureUnit === 'fahrenheit' ? '°F' : '°C'})`, disk: 'Disk throughput', network: 'Network throughput' }
  const validMetrics = availableMetrics.filter(metric => summarizeRigMetric(samples, metric).current != null)
  const graphHeight = expanded ? 210 : compact ? 96 : 144
  const chart = (selected: RigGraphMetric[]) => <svg role="img" aria-label={selected.map(metric => `${labels[metric]} history`).join(' and ')}
    viewBox={`0 0 600 ${graphHeight}`} preserveAspectRatio="none" className="apx-rig-graph-svg" style={{ height: graphHeight }}>
    {showGrid && [0, 25, 50, 75, 100].map(value => <g key={value}><path d={`M0 ${graphHeight - value * graphHeight / 100} H600`} className="apx-rig-graph-grid" />
      <text x="2" y={graphHeight - value * graphHeight / 100 - 3} className="apx-rig-graph-axis">{value}</text></g>)}
    {selected.map(metric => <path key={metric} d={rigMetricPath(samples, metric, 600, graphHeight)} fill="none" stroke={colors[metric]} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />)}
  </svg>
  if (!availableMetrics.length) return <p className="text-sm text-muted">Choose a supported graph in Edit dashboard.</p>
  return <div className={`apx-rig-graphs ${compact ? 'is-compact' : ''} ${expanded ? 'is-expanded' : ''}`}>
    {combined ? <section className="apx-rig-graph-card"><div className="apx-rig-graph-legend">{availableMetrics.map(metric => <span key={metric}>
      <i style={{ background: colors[metric] }} />{labels[metric]}</span>)}</div>
      {validMetrics.length ? <>{chart(validMetrics)}<div className="apx-rig-graph-stats">{validMetrics.map(metric => {
        const summary = summarizeRigMetric(samples, metric)
        return <small key={metric}>{labels[metric]} · current {formatRigGraphValue(metric, summary.current, temperatureUnit)} · min {formatRigGraphValue(metric, summary.minimum, temperatureUnit)} · max {formatRigGraphValue(metric, summary.maximum, temperatureUnit)} · avg {formatRigGraphValue(metric, summary.average, temperatureUnit)}</small>
      })}</div></> : <p className="apx-rig-graph-empty">Waiting for valid telemetry samples.</p>}</section>
      : availableMetrics.map(metric => {
        const summary = summarizeRigMetric(samples, metric)
        return <section className="apx-rig-graph-card" key={metric} title={showTooltips ? `${labels[metric]} from the active Windows or vendor provider` : undefined}>
          <div className="apx-rig-graph-heading"><strong>{labels[metric]}</strong><span>{formatRigGraphValue(metric, summary.current, temperatureUnit)}</span></div>
          {summary.current == null ? <p className="apx-rig-graph-empty">Waiting for a valid reading. Missing samples are shown as gaps.</p> : chart([metric])}
          <small>{summary.current == null ? 'No valid samples in this time window.' : `Min ${formatRigGraphValue(metric, summary.minimum, temperatureUnit)} · Max ${formatRigGraphValue(metric, summary.maximum, temperatureUnit)} · Avg ${formatRigGraphValue(metric, summary.average, temperatureUnit)}`}</small>
        </section>
      })}
  </div>
}

const rigTabs = [
  { mode: 'rig', title: 'Overview', icon: LayoutDashboard }, { mode: 'hardware', title: 'Hardware', icon: Cpu },
  { mode: 'performance', title: 'Performance', icon: Activity }, { mode: 'processes', title: 'Processes', icon: ListChecks },
  { mode: 'thermals', title: 'Thermals', icon: Thermometer }, { mode: 'displays', title: 'Displays', icon: Monitor },
  { mode: 'storage', title: 'Storage', icon: HardDrive }, { mode: 'diagnostics', title: 'Diagnostics', icon: Workflow },
  { mode: 'capabilities', title: 'Capabilities', icon: ShieldCheck }, { mode: 'configuration', title: 'Configuration', icon: ListChecks },
  { mode: 'system-audit', title: 'System audit', icon: ClipboardList }, { mode: 'startup', title: 'Startup apps', icon: Gauge },
  { mode: 'games', title: 'Games', icon: Activity },
  { mode: 'lab', title: 'Optimization Lab', icon: Gauge },
  { mode: 'resources', title: 'Resource Monitor', icon: Activity },
  { mode: 'drivers', title: 'Driver Intelligence', icon: ShieldCheck },
  { mode: 'stability', title: 'Stability Lab', icon: Activity },
  { mode: 'tuning', title: 'Hardware Tuning', icon: Gauge },
  { mode: 'center', title: 'Optimization Center', icon: Gauge },
  { mode: 'adaptive', title: 'Adaptive Performance', icon: Gauge },
  { mode: 'receipts', title: 'Performance Receipts', icon: ClipboardList },
  { mode: 'guard', title: 'Frame Guard', icon: Activity },
  { mode: 'memory', title: 'Optimization Memory', icon: ClipboardList },
] as const

export function RigDashboard({ initialMode = 'rig' }: { initialMode?: typeof rigTabs[number]['mode'] }) {
  const [mode, setMode] = useState(initialMode)
  const [labRunId,setLabRunId]=useState<string|undefined>()
  const [interfaceMode, setInterfaceMode] = useState<RigInterfaceMode>('simple')
  const [advancedLayout, setAdvancedLayout] = useState<RigAdvancedLayout>('dashboard')
  const [graphHistorySeconds, setGraphHistorySeconds] = useState<RigGraphHistorySeconds>(60)
  const [visibleGraphs, setVisibleGraphs] = useState<RigGraphMetric[]>(['cpu', 'memory'])
  const [rigPreferences, setRigPreferences] = useState<RigDashboardPreferences>(() => normalizeRigDashboardPreferences(DEFAULT_STUDIO_SETTINGS))
  const persistedPreferences = useRef<RigDashboardPreferences>(normalizeRigDashboardPreferences(DEFAULT_STUDIO_SETTINGS))
  const [editDashboard, setEditDashboard] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [availableDisplays,setAvailableDisplays]=useState<StudioSnapshot['system']['displays']>([])
  const [settingsDraft, setSettingsDraft] = useState<RigDashboardPreferences>(normalizeRigDashboardPreferences(DEFAULT_STUDIO_SETTINGS))
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)
  const [savingPreference, setSavingPreference] = useState(false)
  const [preferenceMessage, setPreferenceMessage] = useState('')

  useEffect(() => {
    let live = true
    void desktopBridge.studio.getRig().then(snapshot => {
      const {settings,system}=snapshot
      if (!live) return
      setInterfaceMode(initialMode!=='rig'?'advanced':settings.rigInterfaceMode)
      setAdvancedLayout(settings.rigAdvancedLayout)
      setGraphHistorySeconds(settings.rigGraphHistorySeconds)
      setVisibleGraphs(settings.rigVisibleGraphs)
      const normalized = normalizeRigDashboardPreferences(settings)
      setRigPreferences(normalized)
      persistedPreferences.current = normalized
      setAvailableDisplays(system.displays)
      onReading(snapshot)
    }).catch(() => {
      if (live) setPreferenceMessage('Rig display preferences could not be loaded; using defaults.')
    }).finally(() => { if (live) setPreferencesLoaded(true) })
    return () => { live = false }
  }, [])

  async function persistPreference(patch: Partial<RigDashboardPreferences>): Promise<boolean> {
    setSavingPreference(true)
    setPreferenceMessage('')
    try {
      const settings = await desktopBridge.studio.updateSettings(patch)
      if(patch.rigInterfaceMode!==undefined)setInterfaceMode(settings.rigInterfaceMode)
      setAdvancedLayout(settings.rigAdvancedLayout)
      setGraphHistorySeconds(settings.rigGraphHistorySeconds)
      setVisibleGraphs(settings.rigVisibleGraphs)
      const normalized = normalizeRigDashboardPreferences(settings)
      setRigPreferences(normalized)
      persistedPreferences.current = normalized
      setPreferenceMessage('Saved on this device.')
      return true
    } catch (cause) {
      setInterfaceMode(persistedPreferences.current.rigInterfaceMode)
      setAdvancedLayout(persistedPreferences.current.rigAdvancedLayout)
      setGraphHistorySeconds(persistedPreferences.current.rigGraphHistorySeconds)
      setVisibleGraphs(persistedPreferences.current.rigVisibleGraphs)
      setRigPreferences(persistedPreferences.current)
      setPreferenceMessage(cause instanceof Error ? cause.message : 'Rig display preference could not be saved.')
      return false
    } finally { setSavingPreference(false) }
  }

  const simpleSections = [
    { mode: 'rig' as const, title: 'Overview', icon: LayoutDashboard },
    { mode: 'configuration' as const, title: 'Optimize', icon: Gauge },
    { mode: 'hardware' as const, title: 'My hardware', icon: Cpu },
    { mode: 'games' as const, title: 'Games', icon: Activity },
    { mode: 'lab' as const, title: 'Optimization Lab', icon: Gauge },
    { mode: 'resources' as const, title: 'Resource Monitor', icon: Activity },
    { mode: 'drivers' as const, title: 'Driver Intelligence', icon: ShieldCheck },
    { mode: 'stability' as const, title: 'Stability Lab', icon: Activity },
    { mode: 'tuning' as const, title: 'Hardware Tuning', icon: Gauge },
    { mode: 'center' as const, title: 'Optimization Center', icon: Gauge },
    { mode: 'adaptive' as const, title: 'Adaptive Performance', icon: Gauge },
    { mode: 'receipts' as const, title: 'Performance Receipts', icon: ClipboardList },
    { mode: 'memory' as const, title: 'Optimization Memory', icon: ClipboardList },
  ]
  const groups:[string,Mode[]][]=[
    ['Overview',['rig','games']],
    ['Performance',['performance','guard','resources','processes','receipts']],
    ['Optimization',['configuration','center','lab','adaptive','memory','startup']],
    ['Hardware',['hardware','drivers','tuning','thermals','displays','storage']],
    ['Diagnostics',['stability','diagnostics','system-audit','capabilities']]
  ]
  const policy=useResourcePolicy()
  const [machine,identify]=useState('')
  const [status,report]=useState({at:0,items:[] as string[]})
  const [visible,show]=useState(!document.hidden)
  useEffect(()=>{
    const sync=()=>show(!document.hidden)
    document.addEventListener('visibilitychange',sync)
    return ()=>document.removeEventListener('visibilitychange',sync)
  },[])
  useEffect(()=>{
    if(!status.at)return
    const timer=setTimeout(()=>report(old=>old.at===status.at?{at:0,items:[]}:old),Math.max(0,status.at+12000-Date.now()))
    return ()=>clearTimeout(timer)
  },[status.at])
  const onReport=useCallback((at:number,items:string[])=>report({at,items}),[])
  const onReading=useCallback((s:StudioRigSnapshot)=>{
    identify([s.system.cpuModel,s.system.gpuAdapters?.[0]?.name,gib(s.system.memoryTotalBytes)+' RAM'].filter(Boolean).join(' · '))
    onReport(s.resourceHistory?.at(-1)?.at??0,s.workloads)
  },[onReport])
  const isSimple = interfaceMode === 'simple'
  const activeMode: Mode = isSimple && !simpleSections.some(section => section.mode === mode) ? 'rig' : mode
  const panelMode: Mode = !isSimple && activeMode === 'rig' && advancedLayout === 'live-graphs' ? 'performance' : activeMode
  const graphPresentation: RigGraphPresentation = isSimple?'none':panelMode==='performance'?'full':
    activeMode==='rig'&&advancedLayout==='hybrid'?'combined':'none'
  const orderedVisibleGraphs = rigPreferences.rigGraphOrder.filter(metric => visibleGraphs.includes(metric))

  const motion=visible&&policy.animations&&policy.profile!=='Gaming Priority'
  const monitoring=!visible?'View hidden':status.at?'Monitoring':'Awaiting sample'
  return <div className="rig-studio" data-motion={motion}>
    <header className="rig-head"><Gauge aria-hidden size={23}/><div><h1>My Rig</h1><p>{machine||'Hardware inventory'}</p></div>
      <span data-live={visible&&!!status.at}>{monitoring}</span></header>
    <div className="apx-rig-toolbar">
      <div className="apx-rig-mode-select" role="group" aria-label="My Rig interface mode">
        {(['simple', 'advanced'] as const).map(value => <button key={value} type="button" className={interfaceMode === value ? 'is-active' : ''}
          aria-pressed={interfaceMode === value} disabled={!preferencesLoaded || savingPreference} onClick={() => {
            setInterfaceMode(value)
            if (value==='simple' && !simpleSections.some(section => section.mode === mode)) setMode('rig')
            void persistPreference({ rigInterfaceMode: value })
          }}>{value === 'simple' ? 'Simple' : 'Advanced'}</button>)}
      </div>
      {!isSimple && <div className="apx-rig-layout-select" role="group" aria-label="Advanced dashboard layout">
        {([
          ['dashboard', 'Dashboard'], ['live-graphs', 'Live graphs'], ['hybrid', 'Hybrid'],
        ] as const).map(([value, label]) => <button key={value} type="button" className={advancedLayout === value ? 'is-active' : ''}
          aria-pressed={advancedLayout === value} disabled={!preferencesLoaded || savingPreference} onClick={() => {
            setAdvancedLayout(value)
            void persistPreference({ rigAdvancedLayout: value })
          }}>{label}</button>)}
      </div>}
      <button type="button" className={secondaryButton} aria-label="Rig settings" onClick={() => { setSettingsDraft(rigPreferences); setSettingsOpen(true) }}><Settings2 size={16} /> Settings</button>
    </div>
    <RigGuide/>
    {!isSimple && <div className="apx-rig-customize-bar">
      <span>{advancedLayout === 'dashboard' ? 'Hardware and status cards' : advancedLayout === 'live-graphs' ? 'Live measured telemetry' : 'Hardware with selected live graphs'}</span>
      <button type="button" className={secondaryButton} aria-expanded={editDashboard} onClick={() => setEditDashboard(value => !value)}>{editDashboard ? 'Done editing' : 'Edit dashboard'}</button>
      {editDashboard && <div className="apx-rig-customize-controls">
        <label>Graph history<select className={field} value={graphHistorySeconds} disabled={savingPreference} onChange={event => {
          const value = Number(event.target.value) as RigGraphHistorySeconds
          setGraphHistorySeconds(value); void persistPreference({ rigGraphHistorySeconds: value })
        }}><option value={30}>30 seconds</option><option value={60}>60 seconds</option><option value={300}>5 minutes</option><option value={900}>15 minutes</option></select></label>
        {RIG_GRAPH_METRICS.map(metric => <label key={metric} className="flex items-center gap-2"><input type="checkbox" checked={visibleGraphs.includes(metric)} disabled={savingPreference} onChange={event => {
          const next = event.currentTarget.checked ? [...visibleGraphs, metric] : visibleGraphs.filter(item => item !== metric)
          setVisibleGraphs(next); void persistPreference({ rigVisibleGraphs: next })
        }} />{rigGraphLabel(metric)} graph</label>)}
        <div className="apx-rig-graph-order" aria-label="Graph order">{rigPreferences.rigGraphOrder.map((metric, index, order) => <div key={metric}>
          <span>{rigGraphLabel(metric)}</span>
          <button type="button" className={secondaryButton} disabled={savingPreference || index === 0} aria-label={`Move ${metric} graph up`} onClick={() => {
            const next = [...order]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; void persistPreference({ rigGraphOrder: next })
          }}>↑</button>
          <button type="button" className={secondaryButton} disabled={savingPreference || index === order.length - 1} aria-label={`Move ${metric} graph down`} onClick={() => {
            const next = [...order]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; void persistPreference({ rigGraphOrder: next })
          }}>↓</button>
        </div>)}</div>
        <button type="button" className={secondaryButton} disabled={savingPreference} onClick={() => {
          const defaults = normalizeRigDashboardPreferences(DEFAULT_STUDIO_SETTINGS)
          setAdvancedLayout(defaults.rigAdvancedLayout); setGraphHistorySeconds(defaults.rigGraphHistorySeconds); setVisibleGraphs(defaults.rigVisibleGraphs)
          void persistPreference({ rigAdvancedLayout: defaults.rigAdvancedLayout, rigGraphHistorySeconds: defaults.rigGraphHistorySeconds,
            rigVisibleGraphs: defaults.rigVisibleGraphs, rigDashboardOrder: defaults.rigDashboardOrder, rigCardSizes: defaults.rigCardSizes, rigGraphOrder: defaults.rigGraphOrder })
        }}>Restore default dashboard</button>
      </div>}
    </div>}
    {settingsOpen && <RigSettingsDialog draft={settingsDraft} setDraft={setSettingsDraft} displays={availableDisplays} saving={savingPreference} onCancel={() => { setSettingsDraft(persistedPreferences.current); setSettingsOpen(false) }}
      onApply={async close => { const saved = await persistPreference(settingsDraft); if (saved && close) setSettingsOpen(false); return saved }} />}
    {preferenceMessage && <p className="apx-rig-preference-status" role="status">{preferenceMessage}</p>}
    <div className={`apx-rig-workspace ${isSimple ? 'is-simple' : 'is-advanced'}`}>
      <nav className={`apx-rig-nav ${isSimple ? 'is-simple' : 'is-advanced'}`} aria-label={isSimple ? 'My Rig simple sections' : 'My Rig advanced sections'}>
        {groups.map(([title,ids])=>{
          const tabs=(isSimple?simpleSections:rigTabs).filter(t=>ids.includes(t.mode))
          return tabs.length>0&&<div className="apx-rig-nav-group" key={title}><h2>{title}</h2>
            {tabs.map(({mode:id,title:name,icon:Icon})=><button type="button" key={id} className={activeMode===id?'is-active':''}
              aria-pressed={activeMode===id} onClick={()=>setMode(id)}><Icon size={15} aria-hidden/>{name}</button>)}</div>
        })}
      </nav>
      <div key={panelMode} className="apx-rig-panel-shell">
        {panelMode==='resources'?<ResourceMonitor onReport={onReport}/>:<RigPanel onReading={onReading} key={panelMode} mode={panelMode} simpleMode={isSimple} graphPresentation={graphPresentation}
          graphHistorySeconds={graphHistorySeconds} graphUpdateSeconds={rigPreferences.rigGraphUpdateSeconds} visibleGraphs={orderedVisibleGraphs}
          graphColors={rigPreferences.rigGraphColors} showGrid={rigPreferences.rigShowGrid} showTooltips={rigPreferences.rigShowTooltips}
          temperatureUnit={rigPreferences.rigTemperatureUnit} backgroundMonitoring={rigPreferences.rigBackgroundMonitoring} editDashboard={editDashboard && !isSimple && activeMode === 'rig'}
          dashboardOrder={rigPreferences.rigDashboardOrder} cardSizes={rigPreferences.rigCardSizes}
          onDashboardOrderChange={order => void persistPreference({ rigDashboardOrder: order })}
          onCardSizesChange={sizes => void persistPreference({ rigCardSizes: sizes })}
          openLab={runId=>{setLabRunId(runId);setMode('lab')}} openMemory={()=>setMode('memory')} focusRunId={labRunId} />}
      </div>
    </div>
    <footer className="rig-foot"><span>{monitoring} · {policy.profile}</span>
      <span>{panelMode==='resources'?'Protected':'Workloads · voice, recording and replay protected'} · {status.at?status.items.join(' · ')||'None reported':'Awaiting data'}</span></footer>
  </div>
}

function RigSettingsDialog({ draft, setDraft, displays, saving, onCancel, onApply }: {
  draft: RigDashboardPreferences
  setDraft: (next: RigDashboardPreferences) => void
  displays:StudioSnapshot['system']['displays']
  saving: boolean
  onCancel: () => void
  onApply: (close: boolean) => Promise<boolean>
}) {
  const dialog=useRef<HTMLElement>(null)
  useEffect(()=>{
    const opener=document.activeElement
    dialog.current?.querySelector('button')?.focus()
    return ()=>{if(opener instanceof HTMLElement)opener.focus()}
  },[])
  const change = <K extends keyof RigDashboardPreferences>(key: K, value: RigDashboardPreferences[K]) => setDraft({ ...draft, [key]: value })
  return <div className="apx-rig-settings-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onCancel() }}>
    <section ref={dialog} onKeyDown={event=>{
      if(event.key==='Escape'){event.preventDefault();if(!saving)onCancel();return}
      if(event.key!=='Tab')return
      const controls=event.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled')
      const first=controls[0],last=controls[controls.length-1]
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
      if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
    }} className="apx-rig-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="rig-settings-title">
      <header><div><h2 id="rig-settings-title">My Rig settings</h2><p>Display and monitoring preferences are saved on this device.</p><Link to="/library">Launch profiles · choose a game and open Game Hub Settings</Link></div><button type="button" className={secondaryButton} onClick={onCancel} aria-label="Close settings">×</button></header>
      <div className="apx-rig-settings-fields">
        <label>Default interface<select className={field} value={draft.rigInterfaceMode} onChange={event => change('rigInterfaceMode', event.target.value as RigInterfaceMode)}><option value="simple">Simple</option><option value="advanced">Advanced</option></select></label>
        <label>Default Advanced layout<select className={field} value={draft.rigAdvancedLayout} onChange={event => change('rigAdvancedLayout', event.target.value as RigAdvancedLayout)}><option value="dashboard">Dashboard</option><option value="live-graphs">Live graphs</option><option value="hybrid">Hybrid</option></select></label>
        <label>Dashboard density<select className={field} value={draft.rigDashboardDensity} onChange={event => change('rigDashboardDensity', event.target.value as RigDashboardPreferences['rigDashboardDensity'])}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
        <label>Graph history<select className={field} value={draft.rigGraphHistorySeconds} onChange={event => change('rigGraphHistorySeconds', Number(event.target.value) as RigGraphHistorySeconds)}><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={300}>5 minutes</option><option value={900}>15 minutes</option></select></label>
        <label>Graph refresh<select className={field} value={draft.rigGraphUpdateSeconds} onChange={event => change('rigGraphUpdateSeconds', Number(event.target.value) as 1 | 2 | 5)}><option value={1}>1 second</option><option value={2}>2 seconds</option><option value={5}>5 seconds</option></select></label>
        <div><TargetControl target={draft.rigPerformanceTarget} save={target => { if(target!==undefined) change('rigPerformanceTarget',target) }}/></div>
        <label>Display used for refresh matching<select className={field} value={draft.rigPerformanceDisplayId??''} onChange={event => change('rigPerformanceDisplayId',event.target.value||null)}><option value="">Automatic only when one display is connected</option>{displays.map(display=><option key={display.id} value={display.id}>{display.label} · {display.width}×{display.height} · {display.refreshRate||'unknown'} Hz{display.primary?' · Primary':''}</option>)}</select>
          <small className="text-muted">On multiple displays, no monitor is assumed. Select the monitor used by your game for refresh-based objectives.</small></label>
        <label className="apx-rig-check"><input type="checkbox" checked={draft.rigAutoEvidenceCollection} onChange={event=>change('rigAutoEvidenceCollection',event.currentTarget.checked)}/>Automatically save eligible Optimization Lab evidence locally</label>
        <label>Temperature units<select className={field} value={draft.rigTemperatureUnit} onChange={event => change('rigTemperatureUnit', event.target.value as RigDashboardPreferences['rigTemperatureUnit'])}><option value="celsius">Celsius</option><option value="fahrenheit">Fahrenheit</option></select></label>
        {RIG_GRAPH_METRICS.map(metric => <label key={metric} className="apx-rig-check"><input type="checkbox" checked={draft.rigVisibleGraphs.includes(metric)} onChange={event => change('rigVisibleGraphs', event.currentTarget.checked ? [...draft.rigVisibleGraphs, metric] : draft.rigVisibleGraphs.filter(item => item !== metric))} />Show {rigGraphLabel(metric)} graph</label>)}
        {RIG_GRAPH_METRICS.map(metric => <label key={`${metric}-color`}>{rigGraphLabel(metric)} graph color<input type="color" value={draft.rigGraphColors[metric] ?? '#dc143c'} onChange={event => change('rigGraphColors', { ...draft.rigGraphColors, [metric]: event.target.value })} /></label>)}
        <label className="apx-rig-check"><input type="checkbox" checked={draft.rigShowGrid} onChange={event => change('rigShowGrid', event.currentTarget.checked)} />Show graph grid</label>
        <label className="apx-rig-check"><input type="checkbox" checked={draft.rigShowTooltips} onChange={event => change('rigShowTooltips', event.currentTarget.checked)} />Show help tooltips</label>
        <label className="apx-rig-check"><input type="checkbox" checked={draft.rigBackgroundMonitoring} onChange={event => change('rigBackgroundMonitoring', event.currentTarget.checked)} />Allow background Rig dashboard refresh</label>
      </div>
      <footer><button type="button" className={secondaryButton} disabled={saving} onClick={() => setDraft(normalizeRigDashboardPreferences(DEFAULT_STUDIO_SETTINGS))}>Restore defaults</button>
        <span /><button type="button" className={secondaryButton} disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className={secondaryButton} disabled={saving} onClick={() => void onApply(false)}>Apply</button>
        <button type="button" className={primaryButton} disabled={saving} onClick={() => void onApply(true)}>OK</button></footer>
    </section>
  </div>
}

function BoostResults({ session, advanced }: { session: import('../rig/gameBoost.ts').RigGameSession; advanced: boolean }) {
  const report = session.report
  const frames = report?.frames
  const cost = report?.overhead
  const observations = report?.observations
  const fmt = (value?: number | null) => value == null ? '—' : value.toFixed(1)
  return <div className="grid w-full gap-2 text-sm">
    <h3 className="font-semibold">{session.endedAt ? 'Performance receipt' : 'Frame Guard · Live session'}</h3>
    <p role="status" aria-live="polite"><strong>{report?.objectiveEvaluation?.message??(report?.provider?.match(/unavailable|off|access denied/i)?'Performance monitoring unavailable.':'Collecting performance data.')}</strong>
      {report?.objective&&<> · {typeof report.objective.target==='number'?`${report.objective.target} FPS`:report.objective.target} objective · {report.objective.displayName?`${report.objective.displayName} ${report.objective.refreshRate} Hz`:report.objective.displayResolution==='selection-required'?'Select a gaming display for refresh matching':'Display unavailable'}</>}</p>
    {report?.measurement&&<p className="text-xs text-muted">Measurement quality {report.measurement.quality} · {report.measurement.coveragePercent.toFixed(1)}% observed coverage · {report.measurement.invalidSamples} invalid samples · {report.measurement.interruptions} interruptions · {report.measurement.sampleSufficiency} sample size · statistical confidence {report.measurement.statisticalConfidence}</p>}
    <strong>{report?.plan ? 'Verified adjustment · ' + report.plan : 'No verified adjustment'} · Restoration {session.restoreStatus}</strong>
    <p>{session.endedAt ? `Session duration ${Math.max(0, Math.round((session.endedAt - session.startedAt) / 1000))} seconds.` : observations?.eligible
      ? 'Current evidence clears the pressure guard for an eligible reversible action; approval and configuration checks still apply.'
      : 'Automatic actions are held unless fresh telemetry, power source, profile authorization, and session checks all pass.'}</p>
    <p>{report?.message ?? 'Monitoring only'}</p>
    {report?.comparison&&<details><summary>Performance receipt · prior matched Lab trials</summary>
      <p>Baseline → optimized. Historical comparisons cannot establish this session’s gain. External collectors excluded from Electron totals.</p>
      {report.comparison.map(row=><p key={row.label}>{row.label} · {row.base?.toFixed(2)??'—'} → {row.test?.toFixed(2)??'—'}</p>)}</details>}
    {frames?.target&&<p>Within {fmt(frames.target.budget)} ms · {fmt(frames.target.percent)}% of capture ({fmt(frames.target.metSeconds)} s) · {frames.target.episodes} misses lasting ≥3 s · longest {fmt(frames.target.longestSeconds)} s · SD {fmt(frames.deviation)} ms</p>}
    <p>{report?.provider ?? 'No frame data'}{frames && <> · {!session.endedAt && <>Recent {fmt(frames.current)} FPS · </>}Average {fmt(frames.average)} FPS · 1% low {fmt(frames.low1)} · 0.1% low {fmt(frames.low01)}</>}</p>
    {advanced && <>
      {frames?.rolling&&<details><summary>Performance objective details · 30-second rolling window</summary>
        <p>{report?.objectiveEvaluation?.criteria.join(' · ')||'No objective-specific criteria.'}</p>
        <p>Valid rolling time {fmt(frames.rolling.seconds)} s · rolling target achievement {fmt(frames.rolling.target?.percent)}% · rolling 1% low {fmt(frames.rolling.low1)} FPS · P99 {fmt(frames.rolling.p99)} ms · frame-time standard deviation {fmt(frames.rolling.deviation)} ms · stutters/min {fmt(frames.rolling.stuttersPerMinute)}</p>
        <p>Statistical confidence in optimization benefit: not assessed by live target tracking. Lab paired trials report their uncertainty separately.</p>
      </details>}
      {frames?.guard&&<details><summary>Frame Guard · {frames.guard.total} events · rolling baseline {fmt(frames.guard.baseline)} FPS {frames.guard.degraded?'· sustained drop':''}</summary>
        <p>Up to 40 events. Nearby readings are correlations within 2.5 s. They do not establish cause or measure input latency.</p>
        {frames.guard.events.map(({at,kind,ms,baseline,sample:s},i)=><div key={i} className="border-b border-line py-2">
          {new Date(at).toLocaleTimeString()} · {kind} · {fmt(ms)} ms · reference {fmt(baseline)} FPS
          {s?<p>CPU {fmt(s.cpuPercent)}% · GPU {fmt(s.gpuPercent)}% · RAM {gib(s.memoryUsedBytes)} · VRAM {gib(s.vramUsedBytes)} · disk {fmt(s.diskActivePercent)}% · GPU {fmt(s.gpuTemperatureC)} °C / {fmt(s.gpuPowerWatts)} W</p>:<p>No nearby telemetry</p>}
        </div>)}</details>}
      <p>Frame Guard · Confirmed driver-reported limits: {observations?.confirmed.join(', ') || 'None reported'}<br/>Suspected pressure: {observations?.suspected.join(', ') || 'Insufficient evidence'}</p>
      {cost && <p>APX process averages · {fmt(cost.cpu)}% CPU · {fmt(cost.memory / 1048576)} MiB working set · {cost.samples} samples, excluding external collectors</p>}
      <div className="grid gap-3 md:grid-cols-2">
        <BoostGraph name="CPU %" values={report?.hardware?.map(s => s.cpu) ?? []}/>
        <BoostGraph name="GPU %" values={report?.hardware?.map(s => s.gpu) ?? []}/>
        {frames && <><BoostGraph name="FPS per present" values={frames.history.map(ms => 1000/ms)}/>
          <BoostGraph name="Frame time (ms)" values={frames.history}/></>}
      </div>
      {frames && <p>{frames.count} presents · Last ≤6,000 frames for lows and percentiles · P50 / P95 / P99 {fmt(frames.p50)} / {fmt(frames.p95)} / {fmt(frames.p99)} ms · {frames.stutters} frames over 50 ms {frames.events.length ? '· Recent frame numbers ' + frames.events.join(', ') : ''}</p>}
    </>}
  </div>
}

function BoostGraph({name, values}: {name: string; values: (number | null)[]}) {
  const peak = Math.max(1, ...values.map(v => v ?? 0))
  return <figure className="rounded border border-line p-2"><figcaption>{name} · {values.some(v => v != null) ? '0–' + peak.toFixed(1) : 'Unavailable'}</figcaption>
    <svg viewBox="0 0 300 56" className="w-full text-cyan-400" aria-label={name}>
      <path fill="none" stroke="currentColor" strokeWidth="1.5" d={values.map((value,i) => value == null ? '' :
        (values[i-1] == null ? 'M' : 'L') + i * 300 / Math.max(1,values.length-1) + ' ' + (55-value/peak*54)).join(' ')}/>
    </svg>
  </figure>
}
