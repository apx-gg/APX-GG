import { StudioCaptureComposition } from '../src/studio/studioCaptureComposition.ts'
import type { CaptureLayer } from '../src/studio/studioScenes.ts'

declare global { interface Window { __STUDIO_OUTPUT_RESULT?: Record<string, unknown> } }

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const sourceVideo = (canvas: HTMLCanvasElement) => {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = canvas.captureStream(30)
  document.body.append(video)
  return video
}

function channelMatches(actual: number, expected: number, tolerance = 34) { return Math.abs(actual - expected) <= tolerance }

async function run() {
  const primary = document.createElement('canvas')
  primary.width = 1920
  primary.height = 1080
  const primaryContext = primary.getContext('2d')!
  primaryContext.fillStyle = 'rgb(24, 72, 192)'
  primaryContext.fillRect(0, 0, primary.width, primary.height)
  const primaryPulse = window.setInterval(() => { primaryContext.fillRect(0, 0, 1, 1) }, 33)
  const primaryStream = primary.captureStream(30)
  const primaryVideo = document.createElement('video')
  primaryVideo.muted = true
  primaryVideo.playsInline = true
  primaryVideo.srcObject = primaryStream
  await primaryVideo.play()

  const camera = document.createElement('canvas')
  camera.width = 400
  camera.height = 300
  const cameraContext = camera.getContext('2d')!
  cameraContext.fillStyle = '#ff0000'
  cameraContext.fillRect(0, 0, 200, 300)
  cameraContext.fillStyle = '#00ff00'
  cameraContext.fillRect(200, 0, 200, 300)
  const cameraVideo = sourceVideo(camera)
  await cameraVideo.play()

  const base: CaptureLayer = { id: 'synthetic-game', kind: 'video', crop: 0, grayscale: false, visible: true, locked: false, x: 50, y: 50, scale: 100 }
  const layers: CaptureLayer[] = [
    base,
    { id: 'green-overlay', kind: 'color', color: '#00ff00', visible: true, locked: false, x: 50, y: 50, scale: 100, width: 480, height: 270, opacity: 50 },
    { id: 'red-overlay', kind: 'color', color: '#ff0000', visible: true, locked: false, x: 50, y: 50, scale: 100, width: 480, height: 270, opacity: 50 },
    { id: 'rotated-marker', kind: 'color', color: '#ff00ff', visible: true, locked: false, x: 25, y: 25, scale: 100, width: 200, height: 100, rotation: 90 },
    { id: 'cropped-mirrored-camera', kind: 'camera', deviceId: 'synthetic-camera', cameraRole: 'webcam', visible: true, locked: false,
      x: 75, y: 75, scale: 100, width: 400, height: 300, naturalWidth: 400, naturalHeight: 300,
      edges: { left: 25, top: 0, right: 0, bottom: 0 }, flipX: true },
    { id: 'synthetic-title', kind: 'text', text: 'APX', visible: true, locked: false, x: 50, y: 10, scale: 100 },
  ]
  const composition = new StudioCaptureComposition(primaryStream, layers, (id) => id === 'synthetic-camera' ? cameraVideo : undefined)
  composition.configure({ width: 1280, height: 720 }, 30)
  composition.setActive(true)

  const mimeType = ['video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw new Error('This Chromium build has no supported WebM encoder for the synthetic output check.')
  const recorder = new MediaRecorder(composition.stream, { mimeType, videoBitsPerSecond: 4_000_000 })
  const chunks: Blob[] = []
  recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data) })
  const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }))
  recorder.start(200)
  await wait(800)
  recorder.pause()
  await wait(250)
  recorder.resume()
  await wait(900)
  recorder.stop()
  await stopped
  const measuredTelemetry = composition.telemetry()
  clearInterval(primaryPulse)
  composition.setActive(false)
  const blob = new Blob(chunks, { type: recorder.mimeType || mimeType })
  if (!blob.size) throw new Error('The synthetic MediaRecorder output is empty.')

  const outputVideo = document.createElement('video')
  outputVideo.muted = true
  outputVideo.playsInline = true
  outputVideo.src = URL.createObjectURL(blob)
  document.body.append(outputVideo)
  await new Promise<void>((resolve, reject) => {
    outputVideo.addEventListener('loadedmetadata', () => resolve(), { once: true })
    outputVideo.addEventListener('error', () => reject(new Error('The recorded synthetic container could not be decoded.')), { once: true })
  })
  await outputVideo.play()
  await new Promise<void>((resolve, reject) => {
    const deadline = performance.now() + 5000
    const frame = () => {
      if (outputVideo.readyState >= 2 && outputVideo.currentTime >= .35) return resolve()
      if (performance.now() > deadline) return reject(new Error('The recorded output did not decode representative frames.'))
      outputVideo.requestVideoFrameCallback(frame)
    }
    outputVideo.requestVideoFrameCallback(frame)
  })

  const decoded = document.createElement('canvas')
  decoded.width = outputVideo.videoWidth
  decoded.height = outputVideo.videoHeight
  const context = decoded.getContext('2d', { willReadFrequently: true })!
  context.drawImage(outputVideo, 0, 0)
  const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3)
  const background = pixel(10, 10)
  const compositedOrderAndOpacity = pixel(Math.round(outputVideo.videoWidth / 2), Math.round(outputVideo.videoHeight / 2))
  const rotatedRegion = pixel(Math.round(outputVideo.videoWidth * .25), Math.round(outputVideo.videoHeight * .333))
  const mirroredCameraGreen = pixel(Math.round(outputVideo.videoWidth * 1300 / 1920), Math.round(outputVideo.videoHeight * 810 / 1080))
  const mirroredCameraRed = pixel(Math.round(outputVideo.videoWidth * 1500 / 1920), Math.round(outputVideo.videoHeight * 810 / 1080))
  const outsideCamera = pixel(Math.round(outputVideo.videoWidth * 1650 / 1920), Math.round(outputVideo.videoHeight * 810 / 1080))
  const titlePixels = context.getImageData(Math.round(outputVideo.videoWidth * .4), Math.round(outputVideo.videoHeight * .04),
    Math.round(outputVideo.videoWidth * .2), Math.round(outputVideo.videoHeight * .14)).data
  let brightTitlePixels = 0
  for (let index = 0; index < titlePixels.length; index += 4) if (titlePixels[index] > 205 && titlePixels[index + 1] > 205 && titlePixels[index + 2] > 205) brightTitlePixels++

  const checks = {
    decodedResolution: outputVideo.videoWidth === 1280 && outputVideo.videoHeight === 720,
    backgroundVisible: background[2] > background[0] * 2 && background[2] > 100,
    layerOrderAndOpacity: channelMatches(compositedOrderAndOpacity[0], 134) && channelMatches(compositedOrderAndOpacity[1], 82) && channelMatches(compositedOrderAndOpacity[2], 48),
    rotation: rotatedRegion[0] > 140 && rotatedRegion[2] > 140,
    cropAndMirror: mirroredCameraGreen[1] > mirroredCameraGreen[0] * 1.5 && mirroredCameraRed[0] > mirroredCameraRed[1] * 1.5,
    sourcePositionAndDimensions: outsideCamera[2] > outsideCamera[0] * 2,
    sceneText: brightTitlePixels > 20,
    measuredCompatibilityTelemetry: measuredTelemetry.compositionFps !== null && measuredTelemetry.captureFps !== null &&
      measuredTelemetry.compositionRenderCostMs !== null && measuredTelemetry.compositionRenderCostMs >= 0,
    validRecording: blob.size > 20_000 && outputVideo.videoWidth > 0,
  }
  composition.close()
  primaryStream.getTracks().forEach((track) => track.stop())
  cameraVideo.srcObject && (cameraVideo.srcObject as MediaStream).getTracks().forEach((track) => track.stop())
  URL.revokeObjectURL(outputVideo.src)
  const result = { ok: Object.values(checks).every(Boolean), mimeType: recorder.mimeType || mimeType, bytes: blob.size,
    decodedResolution: `${outputVideo.videoWidth}x${outputVideo.videoHeight}`, sampledFrameTime: outputVideo.currentTime,
    measuredTelemetry, samples: { background, compositedOrderAndOpacity, rotatedRegion, mirroredCameraGreen, mirroredCameraRed, outsideCamera, brightTitlePixels }, checks }
  window.__STUDIO_OUTPUT_RESULT = result
  document.querySelector('#result')!.textContent = JSON.stringify(result, null, 2)
}

void run().catch((error: unknown) => {
  const result = { ok: false, error: error instanceof Error ? error.stack || error.message : String(error) }
  window.__STUDIO_OUTPUT_RESULT = result
  document.querySelector('#result')!.textContent = JSON.stringify(result, null, 2)
})
