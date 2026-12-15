import { randomFillSync, randomUUID } from 'node:crypto'
import { open, lstat, rm, statfs } from 'node:fs/promises'
import path from 'node:path'
import { benchmarkMegabytesPerSecond, validateRigStorageBenchmark } from '../../src/rig/storageBenchmark.ts'

export type RigStorageBenchmarkResult = { sizeBytes: number; writeMegabytesPerSecond: number | null; readMegabytesPerSecond: number | null; durationMilliseconds: number }

export async function runRigStorageBenchmark(directory: string, sizeBytes: number, captureBusy: boolean, signal: AbortSignal): Promise<RigStorageBenchmarkResult> {
  const absolute = path.resolve(directory)
  const info = await lstat(absolute)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('The selected recording folder is unavailable.')
  const filesystem = await statfs(absolute)
  const freeBytes = filesystem.bavail * filesystem.bsize
  const validation = validateRigStorageBenchmark(freeBytes, sizeBytes, captureBusy)
  if (validation) throw new Error(validation)
  const filePath = path.join(absolute, `.apx-rig-benchmark-${randomUUID()}.tmp`)
  const blockBytes = 1024 * 1024
  let handle: Awaited<ReturnType<typeof open>> | undefined
  let created = false
  const started = performance.now()
  try {
    signal.throwIfAborted()
    handle = await open(filePath, 'wx+')
    created = true
    const writeStarted = performance.now()
    for (let position = 0; position < sizeBytes;) {
      signal.throwIfAborted()
      const length = Math.min(blockBytes, sizeBytes - position)
      const buffer = Buffer.allocUnsafe(length)
      randomFillSync(buffer)
      let offset = 0
      while (offset < length) {
        const written = await handle.write(buffer, offset, length - offset, position + offset)
        if (!written.bytesWritten) throw new Error('The storage device stopped accepting data.')
        offset += written.bytesWritten
      }
      position += length
    }
    await handle.sync()
    const writeElapsed = performance.now() - writeStarted
    signal.throwIfAborted()
    const readStarted = performance.now()
    const readBuffer = Buffer.allocUnsafe(blockBytes)
    for (let position = 0; position < sizeBytes;) {
      signal.throwIfAborted()
      const length = Math.min(readBuffer.length, sizeBytes - position)
      const result = await handle.read(readBuffer, 0, length, position)
      if (result.bytesRead !== length) throw new Error('The storage benchmark file could not be read completely.')
      position += result.bytesRead
    }
    const readElapsed = performance.now() - readStarted
    return { sizeBytes, writeMegabytesPerSecond: benchmarkMegabytesPerSecond(sizeBytes, writeElapsed),
      readMegabytesPerSecond: benchmarkMegabytesPerSecond(sizeBytes, readElapsed), durationMilliseconds: performance.now() - started }
  } finally {
    await handle?.close().catch(() => undefined)
    if (created) await rm(filePath, { force: true }).catch(() => undefined)
  }
}
