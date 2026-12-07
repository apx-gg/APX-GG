import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { ApxDesktopBridge } from '../electron/preload'
import './index.css'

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
  void import('./App.tsx').then(({ default: App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
}
