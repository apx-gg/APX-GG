import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Accessibility, Bell, ChevronRight, Clapperboard, Cpu, Download, HardDrive, Keyboard, Monitor, PanelsTopLeft, Palette, Search, Settings2, Shield, Sparkles, UserRound, Zap } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { APXPreferencesSettings } from '../components/APXPreferencesSettings.tsx'
import { OverlaySettingsPanel } from '../components/OverlaySettingsPanel.tsx'
import { WorkspaceNavigationSettings } from '../components/WorkspaceNavigationSettings.tsx'
import { Avatar } from '../components/Avatar.tsx'
import { useAppState } from '../context/AppState.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { readAPXMaterial, setAPXMaterial, type APXMaterial } from '../lib/preferences.ts'
import { desktopBridge } from '../platform/desktop.ts'
import { field, secondaryButton } from '../styles/ui.ts'
import { SecuritySettingsPage } from './auth/SecuritySettingsPage.tsx'
const ResourceMonitor=lazy(()=>import('../rig/ResourceMonitor.tsx').then(m=>({default:m.ResourceMonitor})))
const RigDashboard=lazy(()=>import('./RigPage.tsx').then(m=>({default:m.RigDashboard})))
const RigPanel=lazy(()=>import('./RigPage.tsx').then(m=>({default:m.RigPanel})))
import { findSettingFields, findSettings, settingsEntries, settingsGroups } from './settingsCatalog.ts'
import { readEditorShortcuts, saveEditorShortcut, type EditorShortcut } from '../studio/editorShortcuts.ts'
import { UpdateSettings } from '../components/UpdateCenter.tsx'

const preferenceKey = 'apx-settings-category'
const categories = {
  account: [UserRound, 'Manage your profile and review your account details.'],
  security: [Shield, 'Manage your password and two-factor authentication.'],
  privacy: [Shield, 'Control whether other people see you online.'],
  appearance: [Palette, 'Adjust the theme, colors, backgrounds, and surfaces across APX.'],
  navigation: [PanelsTopLeft, 'Choose how the main workspace navigation appears.'],
  notifications: [Bell, 'Choose which alerts can interrupt you while gaming or recording.'],
  accessibility: [Accessibility, 'Adjust motion, text size, contrast, and interface density.'],
  rig: [Cpu, 'Review this device’s hardware and its recommended capture settings.'],
  resources: [Cpu,'Review APX activity and manage optional background work.'],
  performance: [Zap, 'Review live system resources and hardware measurements.'],
  overlay: [Monitor, 'Set up the in-game overlay, voice activity, and recording feedback.'],
  keybinds: [Keyboard, 'Manage global desktop shortcuts and Studio Editor keys.'],
  recording: [Clapperboard, 'Select a capture engine and configure your recording output.'],
  replay: [Sparkles, 'Configure the rolling buffer and find your highlight controls.'],
  storage: [HardDrive, 'Choose the recording folder and check its available capacity.'],
  desktop: [Settings2, 'Find desktop diagnostics and revisit the APX introduction.'],
  updates: [Download, 'Check for signed APX releases and choose how updates are downloaded.'],
} as const

export function SettingsWorkspace() {
  const { category } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const target = searchParams.get('field')
  const [query, setQuery] = useState('')
  const [compactOpen, setCompactOpen] = useState(false)
  const viewport = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const positions = useRef(new Map<string, number>())
  const active = settingsEntries.find((entry) => entry.id === (category ?? localStorage.getItem(preferenceKey))) ?? settingsEntries[0]
  const [ActiveIcon, description] = categories[active.id]
  const matching = new Set(findSettings(query).map((entry) => entry.id))
  const fields = findSettingFields(query, desktopBridge.isAvailable)
  useEffect(() => {
    localStorage.setItem(preferenceKey, active.id)
    const node = viewport.current
    if (node) node.scrollTop = positions.current.get(active.id) ?? 0
    return () => { if (node) positions.current.set(active.id, node.scrollTop) }
  }, [active.id])

  useEffect(() => {
    const pane = viewport.current
    if (!target || !pane) return
    let release: ReturnType<typeof setTimeout> | undefined
    let highlighted: HTMLElement | undefined
    function focusField() {
      const field = Array.from(pane!.querySelectorAll<HTMLElement>('[data-settings-target]')).find((element) => element.dataset.settingsTarget === target)
      if (!field) return false
      highlighted = field
      field.dataset.settingsHighlight = 'true'
      field.scrollIntoView({ block: 'center', inline: 'nearest' })
      field.querySelector<HTMLElement>('select, input, button, a[href]')?.focus({ preventScroll: true })
      release = setTimeout(() => { delete field.dataset.settingsHighlight }, 2200)
      return true
    }
    const observer = new MutationObserver(() => { if (focusField()) observer.disconnect() })
    if (!focusField()) observer.observe(pane, { childList: true, subtree: true })
    return () => { observer.disconnect(); clearTimeout(release); if (highlighted) delete highlighted.dataset.settingsHighlight }
  }, [active.id, target])

  function select(id: string, fieldId?: string) {
    setCompactOpen(false)
    setQuery('')
    navigate(`/settings/${id}${fieldId ? `?field=${fieldId}` : ''}`)
    if (!fieldId) requestAnimationFrame(() => heading.current?.focus())
  }

  return <div className="apx-settings-shell">
    <button className="apx-settings-menu-toggle" type="button" aria-controls="settings-nav" aria-expanded={compactOpen}
      onClick={() => setCompactOpen((current) => !current)}><Settings2 size={16} /> Settings categories</button>
    <nav id="settings-nav" aria-label="Settings categories" className={`apx-settings-nav ${compactOpen ? 'is-open' : ''}`}>
      <div className="apx-settings-nav-heading"><Settings2 size={19} aria-hidden="true" /><span>Settings</span></div>
      <div className="apx-settings-search"><Search size={16} aria-hidden="true" /><input placeholder="Search settings" aria-label="Search settings" value={query}
        onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && query) {
            event.preventDefault()
            event.currentTarget.closest('nav')?.querySelector<HTMLElement>('[data-settings-result], a')?.focus()
          }
          if (event.key === 'Enter' && query && (fields.length || matching.size)) {
            event.preventDefault()
            if (fields.length) select(fields[0].category, fields[0].id)
            else select([...matching][0])
          }
        }} /></div>
      {!matching.size && !fields.length && <p className="p-3 text-sm text-muted">No settings match “{query}”.</p>}
      {!!fields.length && <section><h2>Matching controls</h2>{fields.map((entry) => <Link key={entry.id} data-settings-result
        to={`/settings/${entry.category}?field=${entry.id}`} onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          select(entry.category, entry.id)
        }}>
        <Search size={13} aria-hidden="true" /><span>{entry.title}<small>{settingsEntries.find(({ id }) => id === entry.category)?.title} · {entry.description}</small></span>
        <ChevronRight size={13} className="apx-settings-chevron" aria-hidden="true" />
      </Link>)}</section>}
      {settingsGroups.map((group) => {
        const entries = group.entries.filter((entry) => matching.has(entry.id))
        return entries.length ? <section key={group.title}><h2>{group.title}</h2>{entries.map((entry) => {
          const [Icon] = categories[entry.id]
          return <Link
          key={entry.id} aria-current={entry.id === active.id ? 'page' : undefined} to={`/settings/${entry.id}`}
          onClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); select(entry.id) } }}>
          <Icon size={16} aria-hidden="true" /><span>{entry.title}</span><ChevronRight className="apx-settings-chevron" size={13} aria-hidden="true" />
        </Link>})}</section> : null
      })}
    </nav>
    <section className="apx-settings-content" ref={viewport}>
      <div className={`apx-settings-page ${active.id === 'rig' || active.id === 'performance' ? 'is-rig' : ''}`}>
        <header className="apx-settings-header">
          <span className="apx-settings-category-icon"><ActiveIcon size={24} aria-hidden="true" /></span>
          <div><h1 ref={heading} tabIndex={-1}>{active.title}</h1><p>{description}</p></div>
        </header>
        <div key={active.id} className="apx-settings-category"><SettingsContent category={active.id} /></div>
      </div>
    </section>
  </div>
}

function SettingsContent({ category }: { category: string }) {
  const { notificationSoundEnabled, setNotificationSoundEnabled, notificationsEnabled, setNotificationsEnabled } = useAppState()
  const [material, setMaterial] = useState(readAPXMaterial)
  const [version, setVersion] = useState('')
  if (category === 'account') return <AccountSettings />
  if (category === 'security') return <SecuritySettingsPage />
  if (category === 'navigation') return <WorkspaceNavigationSettings />
  if (category === 'overlay') return <OverlaySettingsPanel section={category} />
  if (category === 'keybinds') return <><OverlaySettingsPanel section={category} /><EditorKeybinds /></>
  if (category === 'notifications') return <>
    <div className="apx-settings-panel"><label><input type="checkbox" checked={notificationsEnabled} onChange={(e) => setNotificationsEnabled(e.target.checked)} /> Social notification interruptions</label>
      <label><input type="checkbox" checked={notificationSoundEnabled} onChange={(e) => setNotificationSoundEnabled(e.target.checked)} /> Notification sound</label></div>
    <OverlaySettingsPanel section="notifications" />
  </>
  if (category === 'appearance' || category === 'accessibility' || category === 'privacy') return <>
    {category === 'appearance' && <div className="apx-settings-panel mb-4" data-settings-target="material"><label>Material<select className={field} value={material} onChange={(event) => {
      const next = event.target.value as APXMaterial
      setAPXMaterial(next); setMaterial(next)
    }}><option value="glass">Glass</option><option value="standard">Standard</option><option value="performance">Performance</option></select></label></div>}
    <APXPreferencesSettings section={category} material={material} resetMaterial={() => { setAPXMaterial('standard'); setMaterial('standard') }} />
  </>
  if(category==='resources')return <Suspense fallback="Loading monitor…"><ResourceMonitor/></Suspense>
  if (category === 'rig' || category === 'performance') return <Suspense fallback="Loading Rig…"><RigDashboard initialMode={category} /></Suspense>
  if (category === 'updates') return <UpdateSettings />
  if (category === 'recording' || category === 'replay' || category === 'storage') return <Suspense fallback="Loading Rig…"><RigPanel mode={category} /></Suspense>
  return <div className="apx-settings-panel"><Link to="/onboarding?replay=1">Replay APX introduction</Link>
    {desktopBridge.isAvailable && <button type="button" onClick={() => void desktopBridge.getInfo().then((info) => setVersion(`APX ${info.version} · ${info.platform}`)).catch(() => setVersion('Diagnostics unavailable.'))}>Show desktop version</button>}
    {version && <p role="status">{version}</p>}</div>
}

function AccountSettings() {
  const { user, profile } = useAuth()
  const [showEmail, setShowEmail] = useState(false)
  const name = profile?.display_name || profile?.username
  const email = user?.email

  if (!user) return <div className="apx-settings-panel"><p>Sign in to manage your APX profile.</p></div>

  return <div className="apx-settings-panel apx-settings-account">
    <div className="apx-settings-account-banner">
      {profile?.banner_url && <img src={profile.banner_url} alt="" />}
    </div>
    <div className="apx-settings-account-identity">
      <Avatar size="lg" initials={name?.slice(0, 2).toUpperCase() ?? 'AP'} avatarUrl={profile?.avatar_url} />
      <div className="min-w-0"><h2>{name ?? 'Your APX account'}</h2>{profile?.username && <p>@{profile.username}</p>}</div>
      {profile && <Link to="/profile" className={secondaryButton}>Edit profile</Link>}
    </div>
    <section className="apx-settings-account-details">
      <h3>Personal information</h3>
      <dl>
        <div><dt>Display name</dt><dd>{profile?.display_name || 'Unavailable'}</dd></div>
        <div><dt>Username</dt><dd>{profile?.username || 'Unavailable'}</dd></div>
        {email && <div data-settings-target="email"><dt>Email address <small>{user.email_confirmed_at ? 'Verified' : 'Verification pending'}</small></dt>
          <dd><span>{showEmail ? email : `${email.slice(0, 1)}••••@${email.split('@').at(-1)}`}</span>
            <button type="button" className={secondaryButton} aria-pressed={showEmail} onClick={() => setShowEmail(!showEmail)}>{showEmail ? 'Hide' : 'Show'}</button></dd>
        </div>}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Link to="/settings/security" className={secondaryButton}>Account security</Link>
        <Link to="/settings/privacy" className={secondaryButton}>Privacy preferences</Link>
      </div>
    </section>
  </div>
}

function EditorKeybinds() {
  const [keys, setKeys] = useState(readEditorShortcuts)
  const [capture, setCapture] = useState<EditorShortcut | null>(null)
  const [status, setStatus] = useState('')
  return <div className="apx-settings-panel mt-4"><h2>Studio Editor shortcuts</h2>
    {(['marker', 'snapping'] as const).map((action) => <div className="flex items-center justify-between" key={action}>
      <span>{action === 'marker' ? 'Add sequence marker' : 'Toggle snapping'}</span>
      <button type="button" className={field} aria-pressed={capture === action} onClick={() => setCapture(action)} onBlur={() => setCapture(null)}
        onKeyDown={(event) => {
          if (capture !== action) return
          if (event.key === 'Tab') { setCapture(null); return }
          event.preventDefault(); event.stopPropagation()
          if (event.key === 'Escape') { setCapture(null); return }
          if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !/^[a-z]$/i.test(event.key)) return
          try { setKeys(saveEditorShortcut(action, event.key.toLowerCase())); setStatus('Editor shortcut saved.') }
          catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Could not save the Editor shortcut.') }
          setCapture(null)
        }}>{capture === action ? 'Press a letter' : keys[action].toUpperCase()}</button>
    </div>)}
    {status && <p role="status">{status}</p>}
  </div>
}
