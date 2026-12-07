import { execFileSync } from 'node:child_process'
import path from 'node:path'

export function buildWindowStyle() {
  if (process.platform !== 'win32') return
  const compiler = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  execFileSync(compiler, [
    '/nologo', '/target:winexe', '/optimize+',
    `/out:${path.resolve('electron-dist', 'StyleMainWindow.exe')}`,
    path.resolve('windows', 'StyleMainWindow.cs'),
  ], { stdio: 'inherit', windowsHide: true })
}
