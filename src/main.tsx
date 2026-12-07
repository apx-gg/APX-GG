import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { ApxDesktopBridge } from '../electron/preload'
import './index.css'
import { readAPXMaterial } from './lib/preferences.ts'

document.documentElement.dataset.apxMaterial = readAPXMaterial()

const setCaptionTheme = (window as Window & { apxDesktop?: ApxDesktopBridge }).apxDesktop?.setCaptionTheme
if (setCaptionTheme) {
  const root = document.documentElement
  const systemLight = window.matchMedia('(prefers-color-scheme: light)')
  let previous: 'light' | 'dark' | undefined
  const syncCaption = () => {
    const preference = root.dataset.apxTheme
    const theme = preference === 'light' || (preference === 'system' && systemLight.matches) ? 'light' : 'dark'
    if (theme === previous) return
    previous = theme
    setCaptionTheme(theme)
  }
  new MutationObserver(syncCaption).observe(root, { attributes: true, attributeFilter: ['data-apx-theme'] })
  systemLight.addEventListener('change', syncCaption)
  syncCaption()
}

const path = window.location.pathname.replace(/\/+$/, '') || '/'
const publicPath = path === '/' || path === '/download'
const applicationPath = path === '/app' || path.startsWith('/app/')

if (!publicPath && !applicationPath) {
  const legacyAppPath = `/app${path}`
  window.history.replaceState(
    window.history.state,
    '',
    `${legacyAppPath}${window.location.search}${window.location.hash}`,
  )
}

const root = createRoot(document.getElementById('root')!)
if (publicPath) {
  void import('./public/PublicSite.tsx').then(({ PublicSite }) => {
    root.render(
      <StrictMode>
        <PublicSite initialPage={path === '/download' ? 'download' : 'landing'} />
      </StrictMode>,
    )
  })
} else {
  void import('./platform/desktop.ts').then(({ desktopBridge }) => {
    desktopBridge.overlay.onAction((action) => {
      if (action === 'save-replay' && ['recording', 'buffering', 'paused'].includes(desktopBridge.studio.getRecordingState())) {
        void desktopBridge.studio.saveReplay().catch((error: Error) => desktopBridge.overlay.studioEvent({
          key: 'compatibility-replay-error', category: 'replay', severity: 'important', title: 'Replay could not be saved', detail: error.message,
        }))
      }
      if (action === 'mark-highlight' && desktopBridge.studio.getRecordingState() === 'recording') {
        void desktopBridge.studio.markHighlight().catch((error: Error) => desktopBridge.overlay.studioEvent({
          key: 'compatibility-highlight-error', category: 'highlight', severity: 'important', title: 'Highlight was not saved', detail: error.message,
        }))
      }
    })
  })
  void import('./App.tsx').then(({ default: App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
}
