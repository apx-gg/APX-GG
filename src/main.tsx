import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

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
