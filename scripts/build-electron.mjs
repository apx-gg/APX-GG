import { build } from 'esbuild'
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { buildWindowStyle } from './build-window-style.mjs'

await mkdir('electron-dist', { recursive: true })
buildWindowStyle()

for (const [entryPoint, outfile] of [
  ['electron/main.ts', 'electron-dist/main.cjs'],
  ['electron/preload.ts', 'electron-dist/preload.cjs'],
  ['electron/overlay-preload.ts', 'electron-dist/overlay-preload.cjs'],
]) {
  await build({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    sourcemap: false,
  })
}

await copyFile('src/assets/apx-mark.png', 'electron-dist/apx-mark.png')
await rm('electron-dist/dist', { recursive: true, force: true })
await cp('dist', 'electron-dist/dist', { recursive: true })

const { desktopVersion } = JSON.parse(await readFile('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(desktopVersion ?? '')) {
  throw new Error('package.json must define a valid desktopVersion before packaging.')
}
await writeFile('electron-dist/package.json', `${JSON.stringify({
  name: 'apx-desktop',
  productName: 'APX',
  version: desktopVersion,
  description: 'APX — Built by gamers, for gamers.',
  author: 'APX',
  apxUpdateChannel: process.env.APX_SIGNING_MODE === 'production' && /^\d+\.\d+\.\d+$/.test(desktopVersion)
    ? 'stable' : 'disabled',
  main: 'main.cjs',
  private: true,
}, null, 2)}\n`)
