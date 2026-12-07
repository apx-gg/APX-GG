import type { CaptureLayer } from './studioScenes.ts'

export class StudioCaptureComposition {
  readonly stream: MediaStream
  private canvas = document.createElement('canvas')
  private video = document.createElement('video')
  private context: CanvasRenderingContext2D
  private track: CanvasCaptureMediaStreamTrack
  private timer: number | null = null
  private frameRate = 60
  private rendering = false
  layers: readonly CaptureLayer[]
  voiceLabels?: () => string[]

  constructor(source: MediaStream, layers: readonly CaptureLayer[]) {
    this.layers = layers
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
    this.canvas.width = settings.width ?? 1920
    this.canvas.height = settings.height ?? 1080
    this.frameRate = frameRate
  }

  setActive(active: boolean) {
    if (this.rendering === active) return
    this.rendering = active
    if (active) {
      void this.video.play().catch(() => undefined)
      this.draw()
    } else {
      if (this.timer !== null) window.clearTimeout(this.timer)
      this.timer = null
      this.video.pause()
    }
  }

  private draw() {
    if (!this.rendering) return
    const { width, height } = this.canvas
    const ctx = this.context
    ctx.fillStyle = '#050506'
    ctx.fillRect(0, 0, width, height)
    for (const layer of this.layers) {
      if (!layer.visible) continue
      const x = width * layer.x / 100
      const y = height * layer.y / 100
      if (layer.kind === 'video' && this.video.readyState >= 2) {
        const cropped = layer.crop / 100
        const sourceWidth = this.video.videoWidth * (1 - 2 * cropped)
        const sourceHeight = this.video.videoHeight * (1 - 2 * cropped)
        const zoom = Math.min(width / sourceWidth, height / sourceHeight) * layer.scale / 100
        ctx.filter = layer.grayscale ? 'grayscale(1)' : 'none'
        ctx.drawImage(this.video, this.video.videoWidth * cropped, this.video.videoHeight * cropped, sourceWidth, sourceHeight,
          x - sourceWidth * zoom / 2, y - sourceHeight * zoom / 2, sourceWidth * zoom, sourceHeight * zoom)
        ctx.filter = 'none'
      } else if (layer.kind === 'text') {
        const size = Math.max(12, height * .052 * layer.scale / 100)
        ctx.font = `600 ${size}px system-ui`
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.shadowColor = '#000'
        ctx.shadowBlur = 6
        ctx.fillText(layer.text, x, y, width * .94)
        ctx.shadowBlur = 0
      }
    }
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
    this.timer = window.setTimeout(() => this.draw(), 1000 / this.frameRate)
  }

  close() {
    this.setActive(false)
    this.track.stop()
    this.video.srcObject = null
  }
}
