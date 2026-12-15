import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function writeRecoverableJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flush: true })
  await copyFile(file, `${file}.bak`).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error })
  await rename(temporary, file)
}

export async function readRecoverableJson(file: string): Promise<unknown | null> {
  try { return JSON.parse(await readFile(file, 'utf8')) as unknown }
  catch (error) {
    const failure = error as NodeJS.ErrnoException
    if (failure.code === 'ENOENT') return null
    if (!(error instanceof SyntaxError)) throw error
  }
  try {
    const contents = await readFile(`${file}.bak`, 'utf8')
    const value: unknown = JSON.parse(contents)
    const restored = `${file}.restore.tmp`
    await writeFile(restored, contents, { encoding: 'utf8', mode: 0o600, flush: true })
    await rename(restored, file)
    return value
  } catch (error) {
    const failure = error as NodeJS.ErrnoException
    if (failure.code && failure.code !== 'ENOENT') throw error
    await rename(file, `${file}.corrupt-${Date.now()}`).catch(() => undefined)
    return null
  }
}
