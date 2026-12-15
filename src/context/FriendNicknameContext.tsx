import {optionalWork} from '../resourcePolicy.ts'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from './AuthContext.tsx'
import { loadDirectConversationNicknames } from '../services/directMessages.ts'

type FriendNicknameContextValue = {
  getDisplayName: (playerId: string, fallback: string) => string
  getNickname: (playerId: string) => string | null
  setNickname: (playerId: string, nickname: string | null) => void
}

const FriendNicknameContext = createContext<FriendNicknameContextValue | null>(null)

export function FriendNicknameProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [nicknames, setNicknames] = useState<Record<string, string>>({})
  const nicknamesRef = useRef(nicknames)
  nicknamesRef.current = nicknames

  const getNickname = useCallback((playerId: string) => nicknamesRef.current[playerId] ?? null, [])
  const getDisplayName = useCallback((playerId: string, fallback: string) => getNickname(playerId) ?? fallback, [getNickname])
  const setNickname = useCallback((playerId: string, nickname: string | null) => {
    const normalized = nickname?.trim() || null
    setNicknames((current) => {
      const next = { ...current }
      if (normalized) next[playerId] = normalized
      else delete next[playerId]
      nicknamesRef.current = next
      return next
    })
  }, [])

  useEffect(() => {
    let active = true
    const userId = user?.id
    nicknamesRef.current = {}
    setNicknames({})
    if (!userId) return

    async function refresh() {
      try {
        const next = await loadDirectConversationNicknames(userId!)
        if (!active) return
        nicknamesRef.current = next
        setNicknames(next)
      } catch {
        // Nicknames are an optional display preference; names fall back to APX profiles.
      }
    }
    void refresh()
    const timer = window.setInterval(() => {
      if (optionalWork()) void refresh()
    }, 30_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [user?.id])

  const value = useMemo(() => ({ getDisplayName, getNickname, setNickname }), [getDisplayName, getNickname, setNickname])
  return <FriendNicknameContext.Provider value={value}>{children}</FriendNicknameContext.Provider>
}

export function useFriendNicknames(): FriendNicknameContextValue {
  const context = useContext(FriendNicknameContext)
  if (!context) throw new Error('useFriendNicknames must be used inside FriendNicknameProvider')
  return context
}
