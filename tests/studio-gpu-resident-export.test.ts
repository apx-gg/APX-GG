import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editedOfflineArguments } from '../electron/studio/StudioOfflineRender.ts'
import type { OfflineExportPlan } from '../src/studio/offlineExportPlan.ts'

test('CUDA composition keeps unmodified frames resident and transfers only effect spans', () => {
  const plan: OfflineExportPlan = {
    width: 1920, height: 1080, frameRate: 60, bitrate: 32_000_000,
    segments: [
      { assetId: 'first', startFrame: 0, frames: 120, overlapFrames: 0, sourceWidth: 1920, sourceHeight: 1080, fadeIn: 30 },
      { assetId: 'second', startFrame: 100, frames: 120, overlapFrames: 60, sourceWidth: 1920, sourceHeight: 1080, fadeOut: 30 },
    ],
    audio: [], titles: [],
  }
  const args = editedOfflineArguments(plan, ['a.mp4', 'b.mp4'], [], [], 'output.mp4', 'h264_nvenc', [],
    { cudaDecode: true, gpuResident: true })
  const graph = args[args.indexOf('-filter_complex') + 1]
  assert.ok(graph.includes('[inplain0]trim=start_frame=30:end_frame=60,settb=1/60,setpts=N[plain0]'))
  assert.ok(graph.includes('hwdownload,format=nv12,format=yuv420p,fade=t=in:s=0:n=30'))
  assert.ok(graph.includes('blend@apx1=all_mode=normal:all_opacity=0:shortest=1,format=nv12,hwupload[mix1]'))
  assert.ok(graph.includes('[fadein0][plain0][mix1][plain1][fadeout1]concat=n=5'))
  assert.equal(args.includes('-pix_fmt'), false)
})
