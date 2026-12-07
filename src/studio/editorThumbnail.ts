import { editorMediaUrl, releaseEditorMediaUrl } from './editorStore.ts'
import type { EditorMedia } from './editorTypes.ts'

function thumbnailFromFrame(source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error('No image frame was available.')
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Studio could not create a thumbnail.')
  const scale = Math.max(canvas.width / width, canvas.height / height)
  const scaledWidth = width * scale
  const scaledHeight = height * scale
  context.fillStyle = '#050506'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, (canvas.width - scaledWidth) / 2, (canvas.height - scaledHeight) / 2, scaledWidth, scaledHeight)
  return canvas.toDataURL('image/jpeg', .82)
}

export async function imageProjectThumbnail(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a supported image file.')
  const url = editorMediaUrl(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return thumbnailFromFrame(image, image.naturalWidth, image.naturalHeight)
  } finally {
    releaseEditorMediaUrl(url)
  }
}

export function videoProjectThumbnail(source: EditorMedia, start: number, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted()
    const url = editorMediaUrl(source)
    const video = document.createElement('video')
    function cleanup() {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null
      video.removeAttribute('src')
      video.load()
      if (typeof source !== 'string') releaseEditorMediaUrl(url)
    }
    function cancel() {
      cleanup()
      reject(new Error('Studio could not read a thumbnail frame.'))
    }
    function capture() {
      if (video.seeking || video.readyState < 2) return
      try { resolve(thumbnailFromFrame(video, video.videoWidth, video.videoHeight)) }
      catch (error) { reject(error) }
      finally { cleanup() }
    }
    const timeout = window.setTimeout(cancel, 15_000)
    signal.addEventListener('abort', cancel, { once: true })
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.preload = 'auto'
    video.onloadedmetadata = () => {
      const offset = Number.isFinite(video.duration) ? Math.min(.5, video.duration / 4) : .1
      const target = Math.max(0, start) + offset
      video.currentTime = Number.isFinite(video.duration) ? Math.min(target, video.duration * .999) : target
    }
    video.onloadeddata = video.onseeked = capture
    video.onerror = cancel
    video.src = url
  })
}
