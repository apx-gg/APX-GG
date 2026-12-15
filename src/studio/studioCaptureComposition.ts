import { compositionHeight, compositionWidth, layerCrop, layerSize, type CaptureLayer } from './studioScenes.ts'
import { localEditorMediaUrl } from './editorStore.ts'
import { visibleSceneLayers } from './studioSceneResources.ts'

export class StudioCaptureComposition {
  readonly stream: MediaStream
  private canvas = document.createElement('canvas')
  private video = document.createElement('video')
  private context: CanvasRenderingContext2D
  private track: CanvasCaptureMediaStreamTrack
  private timer: number | null = null
  private frameRate = 60
  private rendering = false
  private captureFrameCallback: number | null = null
  private captureFrameTimes: number[] = []
  private compositionFrameTimes: number[] = []
  private compositionRenderCosts: number[] = []
  private captureFrameDrops = 0
  private lastPresentedFrames: number | null = null
  private images = new Map<string, HTMLImageElement>()
  private mediaVideos = new Map<string, HTMLVideoElement>()
  private camera: (id: string) => HTMLVideoElement | undefined
  private capture: (id: string) => HTMLVideoElement | undefined
  layers: readonly CaptureLayer[]
  voiceLabels?: () => string[]

  constructor(source: MediaStream, layers: readonly CaptureLayer[], camera: (id: string) => HTMLVideoElement | undefined, capture: (id: string) => HTMLVideoElement | undefined = () => undefined) {
    this.layers = layers
    this.camera = camera
    this.capture = capture
    const context = this.canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Studio could not open the scene compositor.')
    this.context = context
    this.configure(source.getVideoTracks()[0]?.getSettings() ?? {}, 60)
    this.stream = this.canvas.captureStream(0)
    this.track = this.stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    this.video.muted = true
    this.video.playsInline = true
    this.video.srcObject = new MediaStream(source.getVideoTracks())
  }

  configure(settings: MediaTrackSettings, frameRate: number) {
    const height = Math.min(settings.width ?? compositionWidth, settings.height ?? compositionHeight)
    this.canvas.height = Math.max(2, Math.floor(height / 2) * 2)
    this.canvas.width = Math.max(2, Math.floor(this.canvas.height * compositionWidth / compositionHeight / 2) * 2)
    this.frameRate = frameRate
  }

  setActive(active: boolean) {
    if (this.rendering === active) return
    this.rendering = active
    if (active) {
      void this.video.play().catch(() => undefined)
      this.observeCaptureFrames()
      for (const media of this.mediaVideos.values()) void media.play().catch(() => undefined)
      for (const layer of this.layers) if (layer.kind === 'capture') void this.capture(layer.captureId)?.play().catch(() => undefined)
      this.draw()
    } else {
      if (this.timer !== null) window.clearTimeout(this.timer)
      this.timer = null
      this.video.pause()
      if (this.captureFrameCallback !== null && this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.captureFrameCallback)
      this.captureFrameCallback = null
      for (const media of this.mediaVideos.values()) media.pause()
      for (const layer of this.layers) if (layer.kind === 'capture') this.capture(layer.captureId)?.pause()
    }
  }

  private draw() {
    if (!this.rendering) return
    const startedAt = performance.now()
    const { width, height } = this.canvas
    const ctx = this.context
    ctx.fillStyle = '#050506'
    ctx.fillRect(0, 0, width, height)
    ctx.save()
    ctx.scale(width / compositionWidth, height / compositionHeight)
    for (const layer of visibleSceneLayers(this.layers)) {
      const size = layerSize(layer, layer.kind === 'video' ? this.video.videoWidth : undefined, layer.kind === 'video' ? this.video.videoHeight : undefined)
      ctx.save()
      ctx.translate(compositionWidth * layer.x / 100, compositionHeight * layer.y / 100)
      ctx.rotate((layer.rotation ?? 0) * Math.PI / 180)
      ctx.globalAlpha = (layer.opacity ?? 100) / 100
      ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
      if (layer.kind === 'text') {
        const { left, top, right, bottom } = layerCrop(layer)
        ctx.beginPath()
        ctx.rect(size.width * (left / 100 - .5), size.height * (top / 100 - .5),
          size.width * (100 - left - right) / 100, size.height * (100 - top - bottom) / 100)
        ctx.clip()
        ctx.font = `600 ${Math.max(1, size.height * .72)}px system-ui`
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.shadowColor = '#000'
        ctx.shadowBlur = 6
        ctx.fillText(layer.text, 0, 0, size.width)
      } else if (layer.kind === 'color') {
        ctx.fillStyle = layer.color
        ctx.fillRect(-size.width / 2, -size.height / 2, size.width, size.height)
      } else {
        const assetId = layer.kind === 'image' ? layer.assetId : layer.kind === 'slideshow'
          ? layer.assetIds.length ? layer.assetIds[Math.floor(Date.now() / Math.max(1, layer.intervalSeconds) / 1000) % layer.assetIds.length] : '' : undefined
        const media = layer.kind === 'video' ? this.video : layer.kind === 'camera' ? this.camera(layer.deviceId)
          : layer.kind === 'capture' ? this.capture(layer.captureId)
          : layer.kind === 'media' ? this.mediaVideo(layer.assetId) : assetId ? this.image(assetId) : undefined
        const sourceWidth = media instanceof HTMLVideoElement ? media.videoWidth : media?.naturalWidth ?? 0
        const sourceHeight = media instanceof HTMLVideoElement ? media.videoHeight : media?.naturalHeight ?? 0
        if (media && sourceWidth && sourceHeight && (!(media instanceof HTMLVideoElement) || media.readyState >= 2)) {
          const { left, top, right, bottom } = layerCrop(layer)
          const horizontal = (100 - left - right) / 100
          const vertical = (100 - top - bottom) / 100
          const { brightness = 100, contrast = 100, saturation = 100 } = layer.filters ?? {}
          if (layer.grayscale || brightness !== 100 || contrast !== 100 || saturation !== 100) {
            ctx.filter = `grayscale(${layer.grayscale ? 1 : 0}) brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`
          }
          ctx.drawImage(media, sourceWidth * left / 100, sourceHeight * top / 100, sourceWidth * horizontal, sourceHeight * vertical,
            size.width * (left / 100 - .5), size.height * (top / 100 - .5), size.width * horizontal, size.height * vertical)
        }
      }
      ctx.restore()
    }
    ctx.restore()
    const labels = this.voiceLabels?.() ?? []
    if (labels.length) {
      const size = Math.max(16, height * .022)
      ctx.font = `600 ${size}px system-ui`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      labels.forEach((label, index) => {
        const x = size
        const y = size + index * size * 1.7
        const labelWidth = Math.min(ctx.measureText(label).width, width * .4)
        ctx.fillStyle = 'rgba(15, 15, 17, .9)'
        ctx.fillRect(x, y, labelWidth + size * 2, size * 1.5)
        ctx.fillStyle = '#36d399'
        ctx.beginPath()
        ctx.arc(x + size * .65, y + size * .75, size * .16, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#f6f6f7'
        ctx.fillText(label, x + size * 1.2, y + size * .75, width * .4)
      })
    }
    this.track.requestFrame()
    const completedAt = performance.now()
    this.compositionFrameTimes.push(completedAt)
    this.compositionRenderCosts.push(completedAt - startedAt)
    this.pruneMeasurements(completedAt)
    this.timer = window.setTimeout(() => this.draw(), 1000 / this.frameRate)
  }

  private observeCaptureFrames() {
    if (!this.rendering || !this.video.requestVideoFrameCallback) return
    this.captureFrameCallback = this.video.requestVideoFrameCallback((_time, metadata) => {
      if (!this.rendering) return
      const now = performance.now()
      this.captureFrameTimes.push(now)
      if (this.lastPresentedFrames !== null && metadata.presentedFrames > this.lastPresentedFrames + 1) {
        this.captureFrameDrops += metadata.presentedFrames - this.lastPresentedFrames - 1
      }
      this.lastPresentedFrames = metadata.presentedFrames
      this.pruneMeasurements(now)
      this.observeCaptureFrames()
    })
  }

  private pruneMeasurements(now: number) {
    const cutoff = now - 1500
    this.captureFrameTimes = this.captureFrameTimes.filter((time) => time >= cutoff)
    this.compositionFrameTimes = this.compositionFrameTimes.filter((time) => time >= cutoff)
    this.compositionRenderCosts = this.compositionRenderCosts.filter((_, index) => (this.compositionFrameTimes[index] ?? 0) >= cutoff)
  }

  private measuredFps(times: number[]) {
    if (times.length < 2) return null
    const elapsed = times.at(-1)! - times[0]
    return elapsed > 0 ? Math.round((times.length - 1) * 1000 / elapsed * 10) / 10 : null
  }

  telemetry() {
    return {
      captureFps: this.measuredFps(this.captureFrameTimes),
      compositionFps: this.measuredFps(this.compositionFrameTimes),
      captureFrameDrops: this.captureFrameDrops,
      compositionRenderCostMs: this.compositionRenderCosts.length
        ? Math.round(this.compositionRenderCosts.reduce((total, value) => total + value, 0) / this.compositionRenderCosts.length * 100) / 100 : null,
    }
  }

  close() {
    this.setActive(false)
    this.track.stop()
    this.video.srcObject = null
    this.captureFrameTimes = []
    this.compositionFrameTimes = []
    this.compositionRenderCosts = []
    for (const layer of this.layers) if (layer.kind === 'capture') this.capture(layer.captureId)?.pause()
    for (const media of this.mediaVideos.values()) { media.pause(); media.removeAttribute('src'); media.load() }
    this.mediaVideos.clear()
    this.images.clear()
  }

  async prepareImages() {
    const assets = visibleSceneLayers(this.layers).flatMap((layer) => layer.kind === 'image' ? [layer.assetId]
      : layer.kind === 'slideshow' ? layer.assetIds : [])
    await Promise.all(assets.map(async (id) => {
      const image = this.image(id)
      try { if (!image.complete) await image.decode() }
      catch { throw new Error('Studio could not read a scene image. Hide or replace it before recording.') }
    }))
    await Promise.all(visibleSceneLayers(this.layers).filter((layer): layer is Extract<CaptureLayer, { kind: 'media' }> => layer.kind === 'media').map((layer) => new Promise<void>((resolve, reject) => {
      const video = this.mediaVideo(layer.assetId)
      if (video.readyState >= 2) return resolve()
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      video.addEventListener('error', () => reject(new Error(`Studio could not read ${layer.name || 'a scene video'}. Hide or replace it before recording.`)), { once: true })
    })))
  }

  private image(id: string) {
    let image = this.images.get(id)
    if (!image) {
      image = new Image()
      image.src = localEditorMediaUrl(id)
      this.images.set(id, image)
    }
    return image
  }

  private mediaVideo(id: string) {
    let video = this.mediaVideos.get(id)
    if (!video) {
      video = document.createElement('video')
      video.src = localEditorMediaUrl(id)
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.preload = 'auto'
      this.mediaVideos.set(id, video)
      if (this.rendering) void video.play().catch(() => undefined)
    }
    return video
  }
}
