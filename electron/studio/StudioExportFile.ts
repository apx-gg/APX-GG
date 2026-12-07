import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { access, link, lstat, open, realpath, rename, stat, statfs, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { finalizeRecordedWebm } from './StudioWebmIndex.ts'

const run = promisify(execFile)
const moveWithoutOverwrite = Buffer.from(
  "$ErrorActionPreference='Stop'; [IO.File]::Move($env:APX_EXPORT_TEMPORARY_PATH,$env:APX_EXPORT_DESTINATION_PATH)",
  'utf16le',
).toString('base64')

export async function publishNewFile(temporary: string, destination: string) {
  try {
    await link(temporary, destination)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (process.platform !== 'win32' || !['EISDIR', 'ENOTSUP', 'EPERM', 'EACCES', 'EINVAL'].includes(code ?? '')) throw error
    // The completed temporary file is in the same directory. Windows File.Move
    // publishes it without the replacement flag on filesystems without links.
    try {
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', moveWithoutOverwrite], {
        windowsHide: true,
        env: { ...process.env, APX_EXPORT_TEMPORARY_PATH: temporary, APX_EXPORT_DESTINATION_PATH: destination },
      })
    } catch (moveError) {
      if (await lstat(destination).then(() => true, () => false)) throw Object.assign(new Error('Destination already exists.'), { code: 'EEXIST' })
      throw moveError
    }
  }
}

export async function planStudioExport(folder: string, filename: string, estimatedBytes: number, increment: boolean, verifyReplacement?: (destination: string) => Promise<void>) {
  if (!path.isAbsolute(folder)) throw new Error('Choose an export folder.')
  if (!filename || filename.length > 255 || /[\\/:*?"<>|\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(filename)) {
    throw new Error('Choose a valid filename.')
  }
  if (!Number.isSafeInteger(estimatedBytes) || estimatedBytes < 0) throw new Error('Invalid export size estimate.')
  const directory = await realpath(folder)
  if (!(await stat(directory)).isDirectory()) throw new Error('Choose an export folder.')
  await access(directory, constants.W_OK)
  const disk = await statfs(directory)
  if (disk.bavail * disk.bsize < estimatedBytes) throw new Error('The destination lacks space for the estimated export size.')
  const { name, ext } = path.parse(filename)
  let destination = path.join(directory, filename)
  for (let index = 2; ; index += 1) {
    const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!existing) return destination
    if (verifyReplacement) { await verifyReplacement(destination); return destination }
    if (!increment || index > 10_000) throw new Error('That filename is taken. Keep both or choose another filename.')
    destination = path.join(directory, `${name} (${index})${ext}`)
  }
}

export async function createStudioExportFile(destination: string, format: 'mp4' | 'webm', verifyReplacement?: () => Promise<void>) {
  if (path.extname(destination).toLowerCase() !== `.${format}`) {
    throw new Error(`Choose a filename ending in .${format}.`)
  }
  const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (verifyReplacement) await verifyReplacement()
  else if (existing) throw new Error('That file already exists. Choose a different filename.')

  const id = randomUUID()
  const temporary = path.join(path.dirname(destination), `.apx-export-${id}.partial`)
  let file: Awaited<ReturnType<typeof open>> | null = await open(temporary, 'wx+')
  let size = 0
  let state: 'writing' | 'sealed' | 'closed' = 'writing'
  let pending: Promise<unknown> = Promise.resolve()

  function enqueue<T>(operation: () => Promise<T>) {
    const result = pending.then(operation)
    pending = result.catch(() => undefined)
    return result
  }

  async function discard() {
    if (file) await file.close()
    file = null
    state = 'closed'
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
  }

  return {
    id,
    temporary,
    async write(bytes: Uint8Array) {
      return enqueue(async () => {
        if (state !== 'writing' || !file) throw new Error('This export is no longer writable.')
        let offset = 0
        try {
          while (offset < bytes.byteLength) {
            const { bytesWritten } = await file.write(bytes, offset, bytes.byteLength - offset, size)
            if (!bytesWritten) throw new Error('The export destination stopped accepting data.')
            offset += bytesWritten
            size += bytesWritten
          }
        } catch (error) {
          await discard().catch(() => undefined)
          throw error
        }
      })
    },
    async renderToFile(render: (target: string) => Promise<void>) {
      return enqueue(async () => {
        if (state !== 'writing' || !file || size) throw new Error('The native render requires an empty temporary file.')
        await file.close()
        file = null
        await render(temporary)
        file = await open(temporary, 'r+')
        size = (await file.stat()).size
      })
    },
    async finalizeMp4(remux: (source: string, target: string) => Promise<void>) {
      return enqueue(async () => {
        if (format !== 'mp4' || state !== 'writing' || !file || !size) throw new Error('No recorded MP4 is ready to finalize.')
        const rewritten = `${temporary}.mux`
        const reservation = await open(rewritten, 'wx')
        try {
          await reservation.close()
          await file.close()
          file = null
          await remux(temporary, rewritten)
          await rename(rewritten, temporary)
          file = await open(temporary, 'r+')
          size = (await file.stat()).size
        } finally {
          await unlink(rewritten).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') console.warn('Could not remove Studio remux temporary file', error)
          })
        }
      })
    },
    async seal(indexWebm = false) {
      return enqueue(async () => {
        if (state !== 'writing' || !file || !size) throw new Error('The encoder returned an empty or incomplete video.')
        if (format === 'webm' && indexWebm) await finalizeRecordedWebm(file, size)
        await file.sync()
        const stat = await file.stat()
        await file.close()
        file = null
        state = 'sealed'
        return { path: temporary, size: stat.size, modified: stat.mtimeMs, mimeType: `video/${format}` }
      })
    },
    async publish() {
      return enqueue(async () => {
        if (state !== 'sealed') throw new Error('The export has not been finalized.')
        try {
          // Linking publishes the complete file atomically and fails if the name already exists.
          if (verifyReplacement) {
            await verifyReplacement()
            await rename(temporary, destination)
          } else await publishNewFile(temporary, destination)
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (code === 'EEXIST') throw new Error('That file already exists. Studio kept it intact.')
          if (!code) throw error
          throw new Error(`The export could not be safely saved (${code}). Choose another local folder.`)
        }
        await discard().catch((error) => console.warn('Could not remove Studio export temporary file', error))
      })
    },
    abort: () => enqueue(discard),
  }
}
