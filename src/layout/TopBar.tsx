import { Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { GameSwitcher } from '../components/GameSwitcher.tsx'
import { NotificationMenu } from '../components/NotificationMenu.tsx'
import { ProfileMenu } from '../components/ProfileMenu.tsx'
import { SearchField } from '../components/SearchField.tsx'
import { useAppState } from '../context/AppState.tsx'
import { focusRing } from '../styles/ui.ts'

type MenuName = 'search' | 'games' | 'notifications' | 'profile' | null

export function TopBar() {
  const { setSidebarOpen } = useAppState()
  const [menu, setMenu] = useState<MenuName>(null)
  const [query, setQuery] = useState('')
  const headerRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const location = useLocation()

  useEffect(() => {
    setMenu(null)
  }, [location.pathname, location.search])

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!headerRef.current?.contains(event.target as Node)) setMenu(null)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(null)
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        inputRef.current?.focus()
        setMenu('search')
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  function toggle(next: Exclude<MenuName, null>) {
    setMenu((current) => (current === next ? null : next))
  }

  return (
    <header
      ref={headerRef}
      className="flex h-16 shrink-0 items-center gap-2 border-b border-line bg-background px-3 sm:gap-3 sm:px-5"
    >
      <button
        type="button"
        className={`grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink lg:hidden ${focusRing}`}
        aria-label="Open navigation"
        onClick={() => setSidebarOpen(true)}
      >
        <Menu size={18} />
      </button>
      <SearchField
        query={query}
        onQuery={setQuery}
        open={menu === 'search'}
        onOpen={() => setMenu('search')}
        inputRef={inputRef}
      />
      <GameSwitcher open={menu === 'games'} onToggle={() => toggle('games')} />
      <NotificationMenu open={menu === 'notifications'} onToggle={() => toggle('notifications')} />
      <ProfileMenu open={menu === 'profile'} onToggle={() => toggle('profile')} />
    </header>
  )
}
