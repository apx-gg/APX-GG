export type Target = number | 'refresh' | 'uncapped' | 'consistency' | 'efficiency' | 'balanced'
export type FpsTarget = number | 'refresh' | 'uncapped'
export const presets = [60, 120, 144, 165, 240, 360]
export const targetObjectives: Target[] = [...presets, 'refresh', 'uncapped', 'consistency', 'efficiency', 'balanced']
export function validTarget(v: unknown): v is Target {
  return v === 'refresh' || v === 'uncapped' || v === 'consistency' || v === 'efficiency' || v === 'balanced'
    || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000)
}
export function resolveTarget(t: Target | undefined, hz?: number) {
  const fps = t === 'refresh' ? hz : typeof t === 'number' ? t : null
  return typeof fps === 'number' && fps > 0 && Number.isFinite(fps) ? fps : null
}
export function resolveDisplay(displays: readonly { id: string; label?:string; refreshRate: number; primary?: boolean }[], selectedId?: string | null) {
  if (selectedId) {
    const display = displays.find(item => item.id === selectedId)
    return display ? { display, source: 'manual' as const } : { display: null, source: 'unavailable' as const }
  }
  if (displays.length === 1) return { display: displays[0]!, source: 'single-display' as const }
  return { display: null, source: displays.length ? 'selection-required' as const : 'unavailable' as const }
}
export function effectiveTarget(override: Target | undefined, global: Target) { return override ?? global }

export type PerformanceStatus = 'collecting' | 'meeting' | 'occasional' | 'below' | 'insufficient' | 'unavailable'
export type ObjectiveEvaluation = {
  status: PerformanceStatus
  message: string
  budgetMs: number | null
  achievementPercent: number | null
  fpsPerWatt: number | null
  variabilityMs: number | null
  criteria: string[]
}
export function evaluateObjective(input: {
  target: Target
  frames?: { count: number; current: number | null; average: number; low1: number | null; low01: number | null; p50?:number; p99: number; deviation: number; stutters: number; target?: { budget: number; percent: number }; rolling?: {target?:{budget:number;percent:number;validSeconds:number}|null;p50?:number|null;p99:number|null;deviation:number|null;low1?:number|null;stuttersPerMinute?:number;count:number;seconds:number}; coveragePercent?: number; expectedDurationSeconds?:number; quality?: string } | null
  gpuPowerWatts?: readonly (number | null | undefined)[]
  baselineFpsPerWatt?: number | null
  baselineGraphics?: string | null
  currentGraphics?: string | null
  baselineAverageFps?:number|null
  baselineP99Ms?:number|null
  performanceGoal?:string
  monitoringAvailable?: boolean
  measurementComplete?:boolean
}): ObjectiveEvaluation {
  const { target, frames } = input
  const resolvedFps = typeof target === 'number' ? target : null
  const budgetMs = resolvedFps ? 1000 / resolvedFps : target==='refresh'?frames?.target?.budget??null:null
  const coverage = frames?.coveragePercent
  const enough = !!frames && (frames.rolling?.count ?? frames.count) >= 100 && (coverage == null || coverage >= 60)
  const powerValues = (input.gpuPowerWatts ?? []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
  const avgPower = powerValues.length >= 5 ? powerValues.reduce((a, b) => a + b, 0) / powerValues.length : null
  const fpsPerWatt = frames && avgPower ? frames.average / avgPower : null
  const criteria: string[] = []
  let status: PerformanceStatus = 'insufficient'
  let message = 'Insufficient measurement data.'
  if (input.monitoringAvailable === false) return { status: 'unavailable', message: 'Performance monitoring unavailable.', budgetMs, achievementPercent: null, fpsPerWatt, variabilityMs: frames?.deviation ?? null, criteria }
  if (!enough) {
    const insufficient=input.measurementComplete===true||(coverage!=null&&coverage<60&&(frames?.expectedDurationSeconds??0)>=30)
    return { status: insufficient?'insufficient':'collecting', message: insufficient?'Insufficient measurement data.':'Collecting performance data.', budgetMs, achievementPercent: frames?.target?.percent ?? null, fpsPerWatt, variabilityMs: frames?.deviation ?? null, criteria }
  }
  if (target === 'efficiency') {
    criteria.push('Average FPS divided by measured average GPU power; requires at least five positive watt samples.')
    if (fpsPerWatt == null) return { status: 'insufficient', message: 'Insufficient power telemetry to evaluate efficiency.', budgetMs: null, achievementPercent: null, fpsPerWatt: null, variabilityMs: frames.deviation, criteria }
    if (input.baselineFpsPerWatt == null || input.baselineFpsPerWatt <= 0) return { status: 'insufficient', message: `${fpsPerWatt.toFixed(2)} FPS/W measured; a comparable baseline is required.`, budgetMs: null, achievementPercent: null, fpsPerWatt, variabilityMs: frames.deviation, criteria }
    const delta = 100 * (fpsPerWatt / input.baselineFpsPerWatt - 1)
    status = delta >= 2 ? 'meeting' : delta > -3 ? 'occasional' : 'below'
    message = `${fpsPerWatt.toFixed(2)} FPS/W, ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% versus matched baseline.`
    return { status, message, budgetMs: null, achievementPercent: null, fpsPerWatt, variabilityMs: frames.deviation, criteria }
  }
  if (target === 'consistency') {
    criteria.push('Meeting: 1% low >= 75% of average FPS, frame-time deviation <= 10% of median, P99 <= 1.5x median, and <= 2 stutters/minute.')
    const recentLow=frames.rolling?.low1??frames.low1
    const lowPass = recentLow != null && recentLow >= (frames.current??frames.average) * .75
    const p99=frames.rolling?.p99??frames.p99, p50=frames.rolling?.p50??frames.p50??p99
    const tailPass = p99 <= p50 * 1.5
    const variability=frames.rolling?.deviation??frames.deviation
    const variabilityPass=variability<=p50*.1
    const stutterRate = frames.rolling?.stuttersPerMinute??frames.stutters / Math.max(frames.count / Math.max(frames.average, 1), 1 / 60) * 60
    const met = lowPass && tailPass && variabilityPass && stutterRate <= 2
    status = met ? 'meeting' : lowPass || tailPass || variabilityPass ? 'occasional' : 'below'
    message = met ? 'Frame pacing meets the consistency objective.' : 'Frame pacing is outside the consistency objective.'
    return { status, message, budgetMs: null, achievementPercent: null, fpsPerWatt, variabilityMs: frames.deviation, criteria }
  }
  if (target === 'balanced') {
    const floors:Record<string,number>={competitive:.98,casual:.90,balanced:.97,'visual-quality':.95,'gaming-recording':.95,'content-creation':.95,'battery-efficiency':.90,custom:.95}
    const floor=floors[input.performanceGoal??'balanced']??.95
    criteria.push(`Selected ${input.performanceGoal??'balanced'} preference: keep recorded graphics conditions unchanged, average FPS >= ${(floor*100).toFixed(0)}% of baseline, and P99 frame time <= 105% of baseline. Visual quality itself is not inferred from FPS.`)
    const qualitySame = input.baselineGraphics != null && input.currentGraphics != null && input.baselineGraphics === input.currentGraphics
    if(!qualitySame||input.baselineAverageFps==null||input.baselineAverageFps<=0){
      return {status:'insufficient',message:'A comparable baseline with recorded graphics settings is required; visual quality is not inferred from FPS.',budgetMs:null,achievementPercent:null,fpsPerWatt,variabilityMs:frames.deviation,criteria}
    }
    const relative=frames.average/input.baselineAverageFps
    const p99Stable=input.baselineP99Ms!=null&&input.baselineP99Ms>0&&frames.p99<=input.baselineP99Ms*1.05
    status=relative>=floor&&p99Stable?'meeting':relative>=.90?'occasional':'below'
    message=`Graphics conditions match baseline; average FPS is ${(relative*100).toFixed(1)}% of baseline.`
    return { status, message, budgetMs:null, achievementPercent:100*relative, fpsPerWatt, variabilityMs:frames.deviation, criteria }
  }
  if (target === 'uncapped') {
    return { status: 'insufficient', message: 'Observing uncapped throughput. No fixed threshold for success.', budgetMs: null, achievementPercent: null, fpsPerWatt, variabilityMs: frames.deviation, criteria: ['Observe measured throughput; APX does not change game or driver limits.'] }
  }
  if (!budgetMs) return { status: 'insufficient', message: 'Select a measurable FPS objective to score target achievement.', budgetMs: null, achievementPercent: null, fpsPerWatt, variabilityMs: frames.deviation, criteria }
  const achievement = frames.rolling?.target?.percent ?? frames.target?.percent ?? null
  status = achievement == null ? 'insufficient' : achievement >= 90 ? 'meeting' : achievement >= 70 ? 'occasional' : 'below'
  message = status === 'meeting' ? 'Meeting your target.' : status === 'occasional' ? 'Occasionally falling below target.' : status === 'below' ? 'Consistently below target.' : 'Insufficient measurement data.'
  return { status, message, budgetMs, achievementPercent: achievement, fpsPerWatt, variabilityMs: frames.deviation,
    criteria: ['Time weighted share of valid presentation intervals at or below the frame-time budget; missing intervals are excluded.'] }
}

export class PerformanceStatusTracker {
  private candidate?: PerformanceStatus
  private candidateSince = 0
  private current: PerformanceStatus = 'collecting'
  update(next: PerformanceStatus, now = Date.now()) {
    if (next === this.current) { this.candidate = undefined; return this.current }
    if (next !== this.candidate) { this.candidate = next; this.candidateSince = now; return this.current }
    if (now - this.candidateSince >= 5000) { this.current = next; this.candidate = undefined }
    return this.current
  }
}

export class TargetTracker {
  private budget: number
  private met = 0
  private missed = 0
  private longest = 0
  private spent = 0
  private episodes = 0
  constructor(fps: number) { this.budget = 1000 / fps }
  interrupt(){this.missed=0}
  add(ms: number) {
    if (!(Number.isFinite(ms) && ms > 0)) return
    this.spent += ms
    if (ms <= this.budget) { this.met += ms; this.missed = 0 }
    else {
      if (this.missed < 3000 && this.missed + ms >= 3000) this.episodes++
      this.missed += ms
      this.longest = Math.max(this.missed, this.longest)
    }
  }
  summary() { return { budget: this.budget, metSeconds: this.met / 1000, percent: this.spent ? 100 * this.met / this.spent : 0,
    episodes: this.episodes, longestSeconds: this.longest / 1000 } }
}
