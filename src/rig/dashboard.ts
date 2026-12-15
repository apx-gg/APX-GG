import {guardDefaults,validGuard} from './frameGuard.ts'
import type { RigResourceSample } from './telemetry.ts'
import { validTarget, type Target } from './targets.ts'
import { DEFAULT_STUDIO_SETTINGS, type RigAdvancedLayout, type RigCardSize, type RigDashboardDensity, type RigGraphHistorySeconds, type RigGraphMetric, type RigGraphUpdateSeconds, type RigInterfaceMode, type RigPerformanceGoal, type RigTemperatureUnit, type StudioSettings } from '../studio/types.ts'

export type RigDashboardPreferences = Pick<StudioSettings, 'rigInterfaceMode' | 'rigAdvancedLayout' | 'rigGraphHistorySeconds' | 'rigVisibleGraphs' | 'rigGraphUpdateSeconds' | 'rigGraphOrder' | 'rigGraphColors' | 'rigDashboardDensity' | 'rigDashboardOrder' | 'rigCardSizes' | 'rigTemperatureUnit' | 'rigShowGrid' | 'rigShowTooltips' | 'rigBackgroundMonitoring' | 'rigGuard' | 'rigPerformanceTarget' | 'rigPerformanceDisplayId' | 'rigAutoEvidenceCollection' | 'rigPerformanceGoal' | 'rigDismissedRecommendations' | 'rigIntentionalRecommendations'>
const interfaceModes = new Set<RigInterfaceMode>(['simple', 'advanced'])
const advancedLayouts = new Set<RigAdvancedLayout>(['dashboard', 'live-graphs', 'hybrid'])
const historyDurations = new Set<RigGraphHistorySeconds>([30, 60, 300, 900])
export const RIG_GRAPH_METRICS: RigGraphMetric[] = ['cpu', 'memory', 'gpu', 'vram', 'encoder', 'temperature', 'disk', 'network']
const graphMetrics = new Set<RigGraphMetric>(RIG_GRAPH_METRICS)
const graphDefaults: Record<RigGraphMetric, string> = {
  cpu: '#dc143c', memory: '#7ea7ff', gpu: '#ef4444', vram: '#a78bfa', encoder: '#f59e0b',
  temperature: '#fb7185', disk: '#38bdf8', network: '#34d399',
}
const graphIntervals = new Set<RigGraphUpdateSeconds>([1, 2, 5])
const performanceGoals = new Set<RigPerformanceGoal>(['competitive', 'casual', 'balanced', 'visual-quality', 'gaming-recording', 'content-creation', 'battery-efficiency', 'custom'])
const dashboardCards = new Set(['processor', 'graphics', 'memory', 'storage', 'studio', 'configuration', 'thermals'])
const hexColor = /^#[0-9a-f]{6}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function normalizeRigDashboardPreferences(value: unknown): RigDashboardPreferences {
  const input = isRecord(value) ? value : {}
  const visible = input.rigVisibleGraphs
  const graphOrder = input.rigGraphOrder
  const dashboardOrder = input.rigDashboardOrder
  const colors = isRecord(input.rigGraphColors) ? input.rigGraphColors : {}
  const sizes = isRecord(input.rigCardSizes) ? input.rigCardSizes : {}
  const defaultOrder = [...DEFAULT_STUDIO_SETTINGS.rigDashboardOrder]
  const validDashboardOrder = Array.isArray(dashboardOrder) ? [...new Set(dashboardOrder.filter((id): id is string => typeof id === 'string' && dashboardCards.has(id)))].slice(0, dashboardCards.size) : []
  return {
    rigInterfaceMode: interfaceModes.has(input.rigInterfaceMode as RigInterfaceMode) ? input.rigInterfaceMode as RigInterfaceMode : DEFAULT_STUDIO_SETTINGS.rigInterfaceMode,
    rigAdvancedLayout: advancedLayouts.has(input.rigAdvancedLayout as RigAdvancedLayout) ? input.rigAdvancedLayout as RigAdvancedLayout : DEFAULT_STUDIO_SETTINGS.rigAdvancedLayout,
    rigGraphHistorySeconds: historyDurations.has(Number(input.rigGraphHistorySeconds) as RigGraphHistorySeconds)
      ? Number(input.rigGraphHistorySeconds) as RigGraphHistorySeconds : DEFAULT_STUDIO_SETTINGS.rigGraphHistorySeconds,
    rigVisibleGraphs: Array.isArray(visible) ? [...new Set(visible.filter((metric): metric is RigGraphMetric => typeof metric === 'string' && graphMetrics.has(metric as RigGraphMetric)))].slice(0, graphMetrics.size)
      : [...DEFAULT_STUDIO_SETTINGS.rigVisibleGraphs],
    rigGraphUpdateSeconds: graphIntervals.has(Number(input.rigGraphUpdateSeconds) as RigGraphUpdateSeconds) ? Number(input.rigGraphUpdateSeconds) as RigGraphUpdateSeconds : 1,
    rigGraphOrder: [...(Array.isArray(graphOrder) ? [...new Set(graphOrder.filter((metric): metric is RigGraphMetric => typeof metric === 'string' && graphMetrics.has(metric as RigGraphMetric)))].slice(0, graphMetrics.size) : []),
      ...RIG_GRAPH_METRICS.filter(metric => !Array.isArray(graphOrder) || !graphOrder.includes(metric))],
    rigGraphColors: Object.fromEntries(RIG_GRAPH_METRICS.map(metric => [metric, typeof colors[metric] === 'string' && hexColor.test(colors[metric] as string) ? colors[metric] : graphDefaults[metric]])) as Record<RigGraphMetric, string>,
    rigDashboardDensity: input.rigDashboardDensity === 'compact' || input.rigDashboardDensity === 'comfortable' ? input.rigDashboardDensity as RigDashboardDensity : 'comfortable',
    rigDashboardOrder: [...validDashboardOrder, ...defaultOrder.filter(id => !validDashboardOrder.includes(id))],
    rigCardSizes: Object.fromEntries(Object.entries(sizes).filter(([id, size]) => dashboardCards.has(id) && (size === 'small' || size === 'wide'))) as Record<string, RigCardSize>,
    rigTemperatureUnit: input.rigTemperatureUnit === 'fahrenheit' ? 'fahrenheit' : 'celsius',
    rigShowGrid: input.rigShowGrid !== false,
    rigShowTooltips: input.rigShowTooltips !== false,
    rigBackgroundMonitoring: input.rigBackgroundMonitoring === true,
    rigGuard: validGuard(input.rigGuard)?input.rigGuard:guardDefaults,
    rigPerformanceTarget: validTarget(input.rigPerformanceTarget) ? input.rigPerformanceTarget : DEFAULT_STUDIO_SETTINGS.rigPerformanceTarget,
    rigPerformanceDisplayId: typeof input.rigPerformanceDisplayId === 'string' && input.rigPerformanceDisplayId.length <= 200 ? input.rigPerformanceDisplayId : null,
    rigAutoEvidenceCollection: input.rigAutoEvidenceCollection !== false,
    rigPerformanceGoal: performanceGoals.has(input.rigPerformanceGoal as RigPerformanceGoal) ? input.rigPerformanceGoal as RigPerformanceGoal : 'balanced',
    rigDismissedRecommendations: Array.isArray(input.rigDismissedRecommendations) ? [...new Set(input.rigDismissedRecommendations.filter((id): id is string => typeof id === 'string' && id.length <= 120))].slice(0, 200) : [],
    rigIntentionalRecommendations: Array.isArray(input.rigIntentionalRecommendations) ? [...new Set(input.rigIntentionalRecommendations.filter((id): id is string => typeof id === 'string' && id.length <= 120))].slice(0, 200) : [],
  }
}

export function validateRigDashboardPreferencePatch(input: Record<string, unknown>): Partial<RigDashboardPreferences> {
  const patch: Partial<RigDashboardPreferences> = {}
  if ('rigInterfaceMode' in input) {
    if (!interfaceModes.has(input.rigInterfaceMode as RigInterfaceMode)) throw new TypeError('Invalid My Rig interface mode.')
    patch.rigInterfaceMode = input.rigInterfaceMode as RigInterfaceMode
  }
  if ('rigAdvancedLayout' in input) {
    if (!advancedLayouts.has(input.rigAdvancedLayout as RigAdvancedLayout)) throw new TypeError('Invalid My Rig layout.')
    patch.rigAdvancedLayout = input.rigAdvancedLayout as RigAdvancedLayout
  }
  if ('rigGraphHistorySeconds' in input) {
    if (!historyDurations.has(Number(input.rigGraphHistorySeconds) as RigGraphHistorySeconds)) throw new TypeError('Invalid My Rig graph history duration.')
    patch.rigGraphHistorySeconds = Number(input.rigGraphHistorySeconds) as RigGraphHistorySeconds
  }
  if ('rigVisibleGraphs' in input) {
    const metrics = input.rigVisibleGraphs
    if (!Array.isArray(metrics) || metrics.length > graphMetrics.size || metrics.some(metric => typeof metric !== 'string' || !graphMetrics.has(metric as RigGraphMetric)) || new Set(metrics).size !== metrics.length) {
      throw new TypeError('Invalid My Rig graph visibility settings.')
    }
    patch.rigVisibleGraphs = [...metrics] as RigGraphMetric[]
  }
  if ('rigGraphUpdateSeconds' in input) {
    if (!graphIntervals.has(Number(input.rigGraphUpdateSeconds) as RigGraphUpdateSeconds)) throw new TypeError('Invalid My Rig graph update frequency.')
    patch.rigGraphUpdateSeconds = Number(input.rigGraphUpdateSeconds) as RigGraphUpdateSeconds
  }
  if ('rigGraphOrder' in input) {
    const order = input.rigGraphOrder
    if (!Array.isArray(order) || order.length > graphMetrics.size || order.some(metric => typeof metric !== 'string' || !graphMetrics.has(metric as RigGraphMetric)) || new Set(order).size !== order.length) throw new TypeError('Invalid My Rig graph order.')
    patch.rigGraphOrder = [...order as RigGraphMetric[], ...RIG_GRAPH_METRICS.filter(metric => !(order as string[]).includes(metric))]
  }
  if ('rigGraphColors' in input) {
    const colors = input.rigGraphColors
    if (!isRecord(colors) || Object.keys(colors).some(metric => !graphMetrics.has(metric as RigGraphMetric)) || Object.values(colors).some(color => typeof color !== 'string' || !hexColor.test(color))) throw new TypeError('Invalid My Rig graph colors.')
    patch.rigGraphColors = colors as Partial<Record<RigGraphMetric, string>>
  }
  if ('rigDashboardDensity' in input) {
    if (input.rigDashboardDensity !== 'compact' && input.rigDashboardDensity !== 'comfortable') throw new TypeError('Invalid My Rig dashboard density.')
    patch.rigDashboardDensity = input.rigDashboardDensity as RigDashboardDensity
  }
  if ('rigDashboardOrder' in input) {
    const order = input.rigDashboardOrder
    if (!Array.isArray(order) || order.length > dashboardCards.size || order.some(id => typeof id !== 'string' || !dashboardCards.has(id)) || new Set(order).size !== order.length) throw new TypeError('Invalid My Rig dashboard order.')
    patch.rigDashboardOrder = [...order, ...[...dashboardCards].filter(id => !(order as string[]).includes(id))]
  }
  if ('rigCardSizes' in input) {
    const sizes = input.rigCardSizes
    if (!isRecord(sizes) || Object.entries(sizes).some(([id, size]) => !dashboardCards.has(id) || (size !== 'small' && size !== 'wide'))) throw new TypeError('Invalid My Rig card sizes.')
    patch.rigCardSizes = sizes as Record<string, RigCardSize>
  }
  if ('rigTemperatureUnit' in input) {
    if (input.rigTemperatureUnit !== 'celsius' && input.rigTemperatureUnit !== 'fahrenheit') throw new TypeError('Invalid My Rig temperature unit.')
    patch.rigTemperatureUnit = input.rigTemperatureUnit as RigTemperatureUnit
  }
  for (const key of ['rigShowGrid', 'rigShowTooltips', 'rigBackgroundMonitoring'] as const) {
    if (key in input) { if (typeof input[key] !== 'boolean') throw new TypeError(`Invalid My Rig setting: ${key}.`); patch[key] = input[key] }
  }
  if ('rigGuard' in input) {
    if(!validGuard(input.rigGuard))throw new TypeError('Invalid Frame Guard preferences.')
    patch.rigGuard=input.rigGuard
  }
  if ('rigPerformanceTarget' in input) {
    if (!validTarget(input.rigPerformanceTarget)) throw new TypeError('Invalid global performance target.')
    patch.rigPerformanceTarget = input.rigPerformanceTarget as Target
  }
  if ('rigPerformanceDisplayId' in input) {
    if (input.rigPerformanceDisplayId !== null && (typeof input.rigPerformanceDisplayId !== 'string' || input.rigPerformanceDisplayId.length > 200)) throw new TypeError('Invalid selected performance display.')
    patch.rigPerformanceDisplayId = input.rigPerformanceDisplayId as string | null
  }
  if ('rigAutoEvidenceCollection' in input) {if(typeof input.rigAutoEvidenceCollection!=='boolean')throw new TypeError('Invalid automatic evidence collection preference.');patch.rigAutoEvidenceCollection=input.rigAutoEvidenceCollection}
  if ('rigPerformanceGoal' in input) {
    if (!performanceGoals.has(input.rigPerformanceGoal as RigPerformanceGoal)) throw new TypeError('Invalid My Rig performance goal.')
    patch.rigPerformanceGoal = input.rigPerformanceGoal as RigPerformanceGoal
  }
  for (const key of ['rigDismissedRecommendations', 'rigIntentionalRecommendations'] as const) {
    if (key in input) {
      const value = input[key]
      if (!Array.isArray(value) || value.length > 200 || value.some(id => typeof id !== 'string' || id.length > 120) || new Set(value).size !== value.length) throw new TypeError(`Invalid My Rig preference: ${key}.`)
      patch[key] = [...value]
    }
  }
  return patch
}
export type RigMetricSummary = { current: number | null; minimum: number | null; maximum: number | null; average: number | null }

export function selectRigGraphSamples(samples: readonly RigResourceSample[], durationSeconds: number, now = Date.now(), resetAt = 0) {
  const duration = Math.max(1, Math.min(900, Math.floor(durationSeconds)))
  const start = Math.max(now - duration * 1000, resetAt)
  return samples.filter(sample => Number.isFinite(sample.at) && sample.at >= start && sample.at <= now)
}

export function rigMetricValue(sample: RigResourceSample, metric: RigGraphMetric): number | null {
  if (metric === 'cpu') return sample.cpuPercent != null && Number.isFinite(sample.cpuPercent)
    ? Math.min(100, Math.max(0, sample.cpuPercent)) : null
  if (metric === 'memory') return sample.memoryUsedBytes == null || sample.memoryTotalBytes == null || sample.memoryTotalBytes <= 0 ? null
    : Math.min(100, Math.max(0, sample.memoryUsedBytes / sample.memoryTotalBytes * 100))
  if (metric === 'gpu') return sample.gpuPercent ?? null
  if (metric === 'vram') return sample.vramUsedBytes == null || sample.vramTotalBytes == null || sample.vramTotalBytes <= 0 ? null
    : Math.min(100, Math.max(0, sample.vramUsedBytes / sample.vramTotalBytes * 100))
  if (metric === 'encoder') return sample.encoderPercent ?? null
  if (metric === 'temperature') return sample.gpuTemperatureC ?? null
  if (metric === 'disk') return sample.diskReadBytesPerSecond == null && sample.diskWriteBytesPerSecond == null ? null
    : (sample.diskReadBytesPerSecond ?? 0) + (sample.diskWriteBytesPerSecond ?? 0)
  return sample.networkReceiveBytesPerSecond == null && sample.networkSendBytesPerSecond == null ? null
    : (sample.networkReceiveBytesPerSecond ?? 0) + (sample.networkSendBytesPerSecond ?? 0)
}

export function summarizeRigMetric(samples: readonly RigResourceSample[], metric: RigGraphMetric): RigMetricSummary {
  const values = samples.map(sample => rigMetricValue(sample, metric)).filter((value): value is number => value != null)
  if (!values.length) return { current: null, minimum: null, maximum: null, average: null }
  return { current: values.at(-1)!, minimum: Math.min(...values), maximum: Math.max(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length }
}

export function rigMetricPath(samples: readonly RigResourceSample[], metric: RigGraphMetric, width = 300, height = 100) {
  const safeWidth = Math.max(1, width)
  const safeHeight = Math.max(1, height)
  const values = samples.map(sample => rigMetricValue(sample, metric))
  const observedMax = Math.max(0, ...values.filter((value): value is number => value != null))
  const ceiling = metric === 'temperature' ? 120 : ['disk', 'network'].includes(metric) ? Math.max(observedMax, 1) : 100
  let path = ''
  let drawing = false
  samples.forEach((_, index) => {
    const value = values[index]
    if (value == null) { drawing = false; return }
    const x = samples.length <= 1 ? safeWidth : index * safeWidth / (samples.length - 1)
    const y = safeHeight - Math.min(ceiling, Math.max(0, value)) * safeHeight / ceiling
    path += `${drawing ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `
    drawing = true
  })
  return path.trim()
}
