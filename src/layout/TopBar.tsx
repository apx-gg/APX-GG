import { Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { GameSwitcher } from '../components/GameSwitcher.tsx'
import { NotificationMenu } from '../components/NotificationMenu.tsx'
import { ProfileMenu } from '../components/ProfileMenu.tsx'
import { SearchField } from '../components/SearchField.tsx'
import { useAppState } from '../context/AppState.tsx'
import { focusRing } from '../styles/ui.ts'
import { UpdateCenter } from '../components/UpdateCenter.tsx'

type MenuName = 'search' | 'notifications' | 'profile' | null

export function TopBar({ immersive = false, navigationDocked = false }: { immersive?: boolean; navigationDocked?: boolean }) {
  const { sidebarOpen, setSidebarOpen } = useAppState()
  const [menu, setMenu] = useState<MenuName>(null)
  const [query, setQuery] = useState('')
  const [updateVisible, setUpdateVisible] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setMenu(null)
  }, [location.pathname, location.search])

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!headerRef.current?.contains(event.target as Node)) setMenu(null)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(null)
        if (immersive && headerRef.current?.contains(document.activeElement)) previousFocus.current?.focus()
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setMenu('search')
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [immersive])

  function toggle(next: Exclude<MenuName, null>) {
    setMenu((current) => (current === next ? null : next))
  }

  return (
    <header
      ref={headerRef}
      hidden={immersive && menu !== 'search' && !updateVisible}
      className={immersive ? 'apx-global-search apx-app-glass' : `apx-tour-topbar apx-app-glass apx-shell-header flex shrink-0 items-center gap-2 border-b border-line px-3 sm:gap-3 sm:px-5 ${menu ? 'z-50' : ''}`}
    >
      {!immersive && !navigationDocked ? <button
        type="button"
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink lg:hidden ${focusRing}`}
        aria-label="Open navigation"
        aria-controls="apx-primary-sidebar"
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen(true)}
      >
        <Menu size={18} />
      </button> : null}
      <SearchField
        query={query}
        onQuery={setQuery}
        open={menu === 'search'}
        onOpen={() => setMenu('search')}
        inputRef={inputRef}
      />
      <UpdateCenter onVisibilityChange={setUpdateVisible} />
      {!immersive ? <>
        <GameSwitcher />
        <NotificationMenu open={menu === 'notifications'} onToggle={() => toggle('notifications')} />
        <ProfileMenu open={menu === 'profile'} onToggle={() => toggle('profile')} />
      </> : null}
    </header>
  )
}
