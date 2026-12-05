import { mkdir, readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'

const mode = process.argv[2]
if (mode !== 'development' && mode !== 'production') throw new Error('Expected development or production installer mode.')
const version = process.env.APX_DESKTOP_VERSION
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) throw new Error('APX_DESKTOP_VERSION must be a valid version.')

const publisher = process.env.APX_EXPECTED_PUBLISHER?.trim()
if (mode === 'production' && (!publisher || /^(?:replace|placeholder|<)/i.test(publisher))) {
  throw new Error('Production installer branding requires the expected publisher from the signing certificate.')
}
const publisherLine = mode === 'production'
  ? `Verified publisher: ${publisher}`
  : 'Development installer · unsigned'
if (/\r|\n/.test(publisherLine)) throw new Error('Publisher subject must be a single line.')
const nsisPublisherLine = publisherLine.replace(/"/g, '$\\"')

await mkdir('build', { recursive: true })
const template = await readFile('scripts/windows-installer.nsh.in', 'utf8')
await writeFile('build/windows-installer.generated.nsh', template.replace('@APX_PUBLISHER_LINE@', nsisPublisherLine))

const result = await import('node:child_process').then(({ spawnSync }) => spawnSync(
  process.execPath,
  ['scripts/build-windows-installer-art.mjs'],
  { cwd: process.cwd(), stdio: 'inherit' },
))
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
