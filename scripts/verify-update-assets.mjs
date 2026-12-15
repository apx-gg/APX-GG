import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function parseUpdateFeed(text) {
  const root = {}
  const files = []
  let file = null
  let inFiles = false
  for (const line of text.split(/\r?\n/)) {
    if (/^files:\s*$/.test(line)) { inFiles = true; continue }
    if (/^[A-Za-z][A-Za-z0-9]*:/.test(line)) inFiles = false
    if (inFiles && /^\s+- url:/.test(line)) {
      if (file) files.push(file)
      file = { url: scalar(line.replace(/^\s+- url:\s*/, '')) }
      continue
    }
    if (inFiles && file && /^\s{4}(sha512|size):/.test(line)) {
      const match = line.match(/^\s{4}(sha512|size):\s*(.+)$/)
      if (match) file[match[1]] = match[1] === 'size' ? Number(match[2]) : scalar(match[2])
      continue
    }
    if (!inFiles) {
      const match = line.match(/^([A-Za-z][A-Za-z0-9]*):\s*(.+)$/)
      if (match) root[match[1]] = scalar(match[2])
    }
  }
  if (file) files.push(file)
  return { ...root, files }
}

function scalar(value) {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) return trimmed.slice(1, -1)
  return trimmed
}

export async function verifyUpdateAssets(version, directory) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Update release version must be a stable semantic version.')
  const installerName = `APX-${version}-win-x64-engine.exe`
  const installerPath = path.join(directory, installerName)
  const feedPath = path.join(directory, 'latest.yml')
  const blockmapPath = `${installerPath}.blockmap`
  const [installer, feedText, feedStat, blockmapStat] = await Promise.all([
    readFile(installerPath), readFile(feedPath, 'utf8'), stat(feedPath), stat(blockmapPath),
  ])
  if (!installer.length || !feedStat.isFile() || !blockmapStat.isFile() || blockmapStat.size === 0) throw new Error('The signed updater installer, feed, or block map is missing.')
  const feed = parseUpdateFeed(feedText)
  const files = feed.files
  const listed = files.find((entry) => entry && entry.url === installerName)
  const sha512 = createHash('sha512').update(installer).digest('base64')
  if (feed.version !== version || feed.path !== installerName || feed.sha512 !== sha512 || !listed
    || listed.sha512 !== sha512 || listed.size !== installer.length) {
    throw new Error('The update feed does not match the stable version and installer bytes.')
  }
  return { version, installerName, size: installer.length, sha512 }
}

export { parseUpdateFeed }

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const version = process.argv[2]
  const directory = process.argv[3] ?? 'release'
  const result = await verifyUpdateAssets(version, directory)
  console.info(`Verified stable update feed v${result.version}: ${result.installerName} (${result.size} bytes).`)
}
