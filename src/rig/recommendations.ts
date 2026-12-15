import type { AuditField, SystemConfigurationSnapshot } from './systemAudit.ts'
import type { RigPerformanceGoal } from '../studio/types.ts'

export type { RigPerformanceGoal } from '../studio/types.ts'
export type RigRecommendation = {
  id: string
  title: string
  condition: string
  evidence: string[]
  currentConfiguration: string
  proposedConfiguration: string
  expectedBenefit: string
  disadvantages: string[]
  confidence: 'low' | 'medium' | 'high'
  requiredPermissions: string
  restartRequired: boolean | null
  reversible: boolean
  verificationMethod: string
  status: 'review' | 'informational'
  action?: { actionId: string; value: string }
}

export type RigRecommendationContext = {
  goal: RigPerformanceGoal
  system: SystemConfigurationSnapshot | null
  cpuPercent: number | null
  cpuSamples?: readonly (number | null)[]
  memoryAvailableBytes: number | null
  memoryTotalBytes: number | null
  gpuPercent: number | null
  gpuName: string | null
  dedicatedGpuMemoryUsedBytes: number | null
  dedicatedGpuMemoryCapacityBytes: number | null
  diskActivePercent: number | null
  batteryPower: boolean | null
}

function measured<T>(field: AuditField<T> | undefined): T | null {
  return field?.status === 'available' ? field.value : null
}

function boundedPercent(value: number | null): number | null {
  return value != null && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null
}

function isSustainedHigh(samples: readonly (number | null)[] | undefined, threshold: number) {
  const recent = (samples ?? []).slice(-30).filter((value): value is number => value != null && Number.isFinite(value))
  return recent.length >= 20 && recent.filter(value => value >= threshold).length >= 18
}

function make(input: Omit<RigRecommendation, 'status'>): RigRecommendation {
  return { ...input, status: input.confidence === 'low' ? 'informational' : 'review' }
}

/** Returns conservative, advisory recommendations from measurements and a read-only Windows audit. */
export function buildRigRecommendations(context: RigRecommendationContext): RigRecommendation[] {
  const results: RigRecommendation[] = []
  const audit = context.system
  const activePlan = measured(audit?.activePowerPlan)
  const plans = measured(audit?.availablePowerPlans)
  const gpu = boundedPercent(context.gpuPercent)
  const currentCpu = boundedPercent(context.cpuPercent)
  const memoryPercent = context.memoryAvailableBytes != null && context.memoryTotalBytes != null && context.memoryTotalBytes > 0
    ? Math.min(100, Math.max(0, context.memoryAvailableBytes / context.memoryTotalBytes * 100)) : null

  if (context.goal === 'competitive' || context.goal === 'gaming-recording' || context.goal === 'content-creation') {
    if (activePlan && plans?.length) {
      const performancePlan = plans.find(plan => /high performance|ultimate performance|maximum performance/i.test(plan.name))
      if (performancePlan && performancePlan.guid !== activePlan.guid) results.push(make({
          id: `power-plan:${performancePlan.guid}`, title: 'Review an available performance power plan',
          condition: `The active plan is “${activePlan.name}”, and Windows reports “${performancePlan.name}” as available.`,
          evidence: [`Active plan: ${activePlan.name} (${activePlan.guid}).`, `Available plan: ${performancePlan.name} (${performancePlan.guid}).`,
            ...(context.batteryPower == null ? ['Power source was unavailable during this scan.'] : [`Power source: ${context.batteryPower ? 'battery' : 'AC'}.`])],
          currentConfiguration: activePlan.name, proposedConfiguration: performancePlan.name,
          expectedBenefit: 'May change Windows power-management behavior under load. APX has no benchmark evidence that it will improve this game on this hardware.',
          disadvantages: ['May increase power use, heat, fan noise, or reduce battery life.', 'Game performance can stay the same or worsen.'],
          confidence: context.batteryPower == null ? 'low' : 'medium', requiredPermissions: 'Windows may request permission when the user applies the plan.',
          restartRequired: false, reversible: true, verificationMethod: 'Re-read the active Windows power plan, then compare repeated equivalent game benchmarks.',
          action: { actionId: 'windows:power-plan', value: performancePlan.guid }
      }))
    }
  }

  if (memoryPercent != null && memoryPercent < 10 && isSustainedHigh(context.cpuSamples, 95)) {
    results.push(make({ id: 'resource:memory-cpu-pressure', title: 'Review active workloads during sustained resource pressure',
      condition: 'Recent samples show high CPU use while available physical memory is low.',
      evidence: [`Available memory: ${memoryPercent.toFixed(1)}% of installed memory.`, 'At least 18 of the latest 30 valid CPU samples were at or above 95%.'],
      currentConfiguration: 'System workloads are active; APX has not identified a responsible process.',
      proposedConfiguration: 'Inspect the read-only process list and close only applications you recognize and do not need.',
      expectedBenefit: 'Could reduce resource contention if an optional workload is contributing.',
      disadvantages: ['Closing applications can lose unsaved work or interrupt communication.', 'Concurrent measurements do not identify the cause.'],
      confidence: 'medium', requiredPermissions: 'No elevation; closing applications is a user action outside APX.', restartRequired: false,
      reversible: false, verificationMethod: 'Observe CPU and memory telemetry before and after a controlled workload change.' }))
  }

  if (currentCpu != null && currentCpu >= 95 && !isSustainedHigh(context.cpuSamples, 90)) results.push(make({
    id: 'resource:cpu-sample', title: 'Repeat a high CPU observation before changing settings',
    condition: 'The latest CPU reading is high, but the recent history does not establish a sustained pattern.',
    evidence: [`Latest measured system CPU: ${currentCpu.toFixed(1)}%.`, 'Recent samples do not meet APX’s sustained-load threshold.'],
    currentConfiguration: 'System CPU activity is elevated in the latest sample.',
    proposedConfiguration: 'Continue observing the workload and inspect the process list if the condition persists.',
    expectedBenefit: 'A longer observation can distinguish a brief spike from sustained contention.',
    disadvantages: ['A short-lived spike may be normal for the active workload.', 'The sample does not identify a responsible process.'],
    confidence: 'low', requiredPermissions: 'None; advice only.', restartRequired: false, reversible: true,
    verificationMethod: 'Review several additional telemetry samples during the same workload.'
  }))

  if (context.diskActivePercent != null && Number.isFinite(context.diskActivePercent) && context.diskActivePercent >= 95) results.push(make({
    id: 'resource:disk-activity', title: 'Review storage activity during the workload',
    condition: 'A measured physical-drive activity sample is near saturation.',
    evidence: [`Highest reported physical-disk active time: ${Math.min(100, Math.max(0, context.diskActivePercent)).toFixed(1)}%.`],
    currentConfiguration: 'Disk active time is high in the latest sample; APX cannot identify which process caused it.',
    proposedConfiguration: 'Repeat the observation and inspect the read-only process list before changing any workload.',
    expectedBenefit: 'A sustained pattern may reveal storage contention worth investigating.',
    disadvantages: ['A single active-time sample is not proof of a storage bottleneck.', 'Disk activity may be expected during loading or updates.'],
    confidence: 'low', requiredPermissions: 'None; advice only.', restartRequired: false, reversible: true,
    verificationMethod: 'Compare repeated disk counters and frame-time data during the same game scene.'
  }))

  if (context.goal === 'battery-efficiency' && context.batteryPower === true && activePlan && plans?.length) {
    const balanced = plans.find(plan => /balanced|recommended/i.test(plan.name) && plan.guid !== activePlan.guid)
    if (balanced) results.push(make({ id: `power-plan:${balanced.guid}`, title: 'Review the balanced power plan while on battery',
      condition: `The device is on battery and the active plan is “${activePlan.name}”.`,
      evidence: ['Power source: battery.', `Active plan: ${activePlan.name}.`, `Available option: ${balanced.name}.`],
      currentConfiguration: activePlan.name, proposedConfiguration: balanced.name,
      expectedBenefit: 'May reduce power consumption compared with some performance-oriented plans; APX has not measured this device’s battery-life difference.',
      disadvantages: ['Peak performance may be lower for some workloads.', 'Windows power modes and power plans are separate controls.'],
      confidence: 'low', requiredPermissions: 'Windows may request permission when the user applies the plan.', restartRequired: false,
      reversible: true, verificationMethod: 'Verify the active plan and compare battery discharge rate across similar workloads.',
      action: { actionId: 'windows:power-plan', value: balanced.guid } }))
  }

  if (gpu != null && gpu >= 95 && context.goal !== 'visual-quality' && context.goal !== 'casual') {
    results.push(make({ id: 'resource:gpu-saturation', title: 'Review graphics settings if GPU load remains saturated',
      condition: 'A recent GPU sample is near full utilization.', evidence: [`GPU utilization: ${gpu.toFixed(1)}%${context.gpuName ? ` on ${context.gpuName}` : ''}.`],
      currentConfiguration: 'The graphics adapter is heavily utilized in this sample.',
      proposedConfiguration: 'Check repeated gameplay measurements and consider an in-game graphics or frame-rate target adjustment.',
      expectedBenefit: 'A user-chosen adjustment may improve frame-time consistency or create GPU headroom.',
      disadvantages: ['Lower settings can reduce visual quality.', 'A single sample cannot establish a sustained GPU limitation or predict an FPS change.'],
      confidence: 'low', requiredPermissions: 'None; advice only.', restartRequired: null, reversible: true,
      verificationMethod: 'Compare repeated frame-time and FPS measurements under matching game settings.' }))
  }

  if (context.dedicatedGpuMemoryUsedBytes != null && context.dedicatedGpuMemoryCapacityBytes != null && context.dedicatedGpuMemoryCapacityBytes > 0) {
    const usedPercent = context.dedicatedGpuMemoryUsedBytes / context.dedicatedGpuMemoryCapacityBytes * 100
    if (usedPercent >= 95) results.push(make({ id: 'resource:vram-pressure', title: 'Review texture memory use',
      condition: 'Dedicated GPU memory is near its reported capacity.',
      evidence: [`Dedicated GPU memory: ${(context.dedicatedGpuMemoryUsedBytes / 1024 ** 3).toFixed(2)} / ${(context.dedicatedGpuMemoryCapacityBytes / 1024 ** 3).toFixed(2)} GiB (${usedPercent.toFixed(1)}%).`],
      currentConfiguration: 'Reported dedicated GPU memory use is high; paging or frame-time impact has not been confirmed.',
      proposedConfiguration: 'Check in-game texture settings and repeat the measurement in the same scene.',
      expectedBenefit: 'Lower texture memory use may reduce pressure when the game exceeds available dedicated memory.',
      disadvantages: ['Textures may look less detailed.', 'High allocation alone does not prove that the game is paging or stuttering.'],
      confidence: 'low', requiredPermissions: 'None; advice only.', restartRequired: null, reversible: true,
      verificationMethod: 'Compare VRAM, frame-time history and visual quality under equivalent gameplay.' }))
  }

  if (audit?.gameMode.status !== 'available' || measured(audit.gameMode) == null) {
    if (context.goal === 'competitive' || context.goal === 'balanced') results.push(make({
      id: 'configuration:game-mode-unavailable', title: 'Windows Game Mode status is unavailable',
      condition: 'The current audit cannot verify Windows Game Mode state.', evidence: [audit?.gameMode.detail ?? 'No Windows configuration audit was supplied.'],
      currentConfiguration: 'Unknown', proposedConfiguration: 'Review Game Mode in Windows Settings if desired.',
      expectedBenefit: 'No APX performance benefit is established for this system.', disadvantages: ['Changing Windows preferences may alter system behavior.'],
      confidence: 'low', requiredPermissions: 'None to review; APX makes no change.', restartRequired: null,
      reversible: true, verificationMethod: 'Check Windows Settings > Gaming > Game Mode.'
    }))
  }

  return results
}
