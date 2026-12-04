export type SupportedClipMime = 'video/mp4' | 'video/webm'

export type ClipContainer = {
  mimeType: SupportedClipMime
  extension: 'mp4' | 'webm'
}

function readAscii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.slice(start, end))
}

/** Detect the supported video container from bytes rather than trusting its filename. */
export function identifyClipContainer(fileName: string, declaredMime: string, header: Uint8Array): ClipContainer {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  const isMp4 = header.length >= 12 && readAscii(header, 4, 8) === 'ftyp'
  const isWebm = header.length >= 4 && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3

  if (isMp4) {
    const brand = readAscii(header, 8, 12)
    if (brand === 'qt  ' || declaredMime === 'video/quicktime' || extension === 'mov') {
      throw new Error('MOV files need video conversion. APX Clips currently accepts MP4 and WebM.')
    }
    if (extension !== 'mp4' || (declaredMime && declaredMime !== 'video/mp4' && declaredMime !== 'application/octet-stream')) {
      throw new Error('This video’s file type does not match its MP4 content.')
    }
    return { mimeType: 'video/mp4', extension: 'mp4' }
  }

  if (isWebm) {
    if (extension !== 'webm' || (declaredMime && declaredMime !== 'video/webm' && declaredMime !== 'application/octet-stream')) {
      throw new Error('This video’s file type does not match its WebM content.')
    }
    return { mimeType: 'video/webm', extension: 'webm' }
  }

  throw new Error('This video is not a supported MP4 or WebM file.')
}

export async function identifyClipFile(file: File): Promise<ClipContainer> {
  const header = new Uint8Array(await file.slice(0, 32).arrayBuffer())
  return identifyClipContainer(file.name, file.type, header)
}

export async function readClipDurationMs(file: File): Promise<number | null> {
  const source = URL.createObjectURL(file)
  try {
    return await new Promise<number | null>((resolve) => {
      const video = document.createElement('video')
      let settled = false
      const timer = window.setTimeout(() => finish(null), 10_000)
      const cleanup = () => {
        window.clearTimeout(timer)
        video.removeAttribute('src')
        video.load()
        URL.revokeObjectURL(source)
      }
      const finish = (durationMs: number | null) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(durationMs)
      }
      video.preload = 'metadata'
      video.onloadedmetadata = () => {
        const durationMs = Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 1000)
          : null
        finish(durationMs)
      }
      video.onerror = () => finish(null)
      video.src = source
    })
  } catch {
    URL.revokeObjectURL(source)
    return null
  }
}
