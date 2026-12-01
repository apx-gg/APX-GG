import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('apxDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('desktop:get-info') as Promise<{ version: string; platform: string }>,
}))

export type ApxDesktopBridge = {
  getInfo: () => Promise<{ version: string; platform: string }>
}

declare global {
  interface Window {
    apxDesktop?: ApxDesktopBridge
  }
}
