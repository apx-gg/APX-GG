import {optionalWork} from '../resourcePolicy.ts'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from './AuthContext.tsx'
import { supabase } from '../lib/supabase.ts'
import { desktopBridge } from '../platform/desktop.ts'
import {
  effectivePresence,
  effectivePresenceActivity,
  loadPresencePreference,
  loadPresenceVisibleUserIds,
  savePresencePreference,
  type ManualPresenceStatus,
  type PresencePreference,
  type PresenceSession,
  type VisiblePresenceStatus,
} from '../services/presence.ts'

const AWAY_AFTER_MS = 30 * 60_000
const HEARTBEAT_MS = 60_000
const PEOPLE_REFRESH_MS = 60_000
const MIN_TRACK_GAP_MS = 15_000

type PresenceState = Record<string, VisiblePresenceStatus>

type PresenceContextValue = {
  preference: PresencePreference | null
  loading: boolean
  error: string | null
  getPresence: (userId: string) => VisiblePresenceStatus
  getPresenceActivity: (userId: string) => string | null
  ownStatus: VisiblePresenceStatus
  ownActivityLabel: string | null
  setStatus: (status: ManualPresenceStatus) => Promise<void>
  setAppearOffline: (enabled: boolean) => Promise<void>
}

const PresenceContext = createContext<PresenceContextValue | null>(null)

function readSessions(channel: RealtimeChannel): PresenceSession[] {
  const raw = channel.presenceState<PresenceSession>()
  return Object.values(raw).flat().filter((item) =>
    ['online', 'away', 'looking_for_match', 'in_lobby', 'in_match'].includes(item.status)
      && Number.isFinite(Date.parse(item.last_activity_at))
      && Number.isFinite(Date.parse(item.last_heartbeat_at)),
  )
}

export function PresenceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id
  const [preference, setPreference] = useState<PresencePreference | null>(null)
  const [presence, setPresence] = useState<PresenceState>({})
  const [presenceActivities, setPresenceActivities] = useState<Record<string, string | null>>({})
  const [ownStatus, setOwnStatus] = useState<VisiblePresenceStatus>('online')
  const [ownActivityLabel, setOwnActivityLabel] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const preferenceRef = useRef<PresencePreference | null>(null)
  const lastActivityAt = useRef(0)
  const lastTrackedAt = useRef(0)
  const ownChannelRef = useRef<RealtimeChannel | null>(null)
  const ownSubscribed = useRef(false)
  const awayTimer = useRef<number | null>(null)

  const getPresence = useCallback((targetUserId: string): VisiblePresenceStatus => {
    if (targetUserId === userId) return ownStatus
    return presence[targetUserId] ?? 'offline'
  }, [ownStatus, presence, userId])

  const getPresenceActivity = useCallback((targetUserId: string): string | null => {
    if (targetUserId === userId) return ownActivityLabel
    return presenceActivities[targetUserId] ?? null
  }, [ownActivityLabel, presenceActivities, userId])

  const setPreferenceValue = useCallback((next: PresencePreference) => {
    preferenceRef.current = next
    setPreference(next)
  }, [])

  const trackOwnPresence = useCallback(async (force = false) => {
    const channel = ownChannelRef.current
    const currentPreference = preferenceRef.current
    if (!channel || !ownSubscribed.current || !currentPreference) return

    const now = Date.now()
    const idleFor = now - lastActivityAt.current
    const status: VisiblePresenceStatus = currentPreference.status === 'away' || idleFor >= AWAY_AFTER_MS
      ? 'away'
      : currentPreference.status
    setOwnStatus(status)
    const isAppFocused = document.visibilityState === 'visible' && document.hasFocus()
    const activityLabel = status === 'online' && isAppFocused ? 'Surfing APX' : null
    setOwnActivityLabel(activityLabel)

    if (currentPreference.appear_offline) {
      await channel.untrack()
      return
    }
    if (!force && now - lastTrackedAt.current < MIN_TRACK_GAP_MS) return
    lastTrackedAt.current = now
    const payload: PresenceSession = {
      status: currentPreference.status,
      last_activity_at: new Date(lastActivityAt.current).toISOString(),
      last_heartbeat_at: new Date(now).toISOString(),
      activity_label: activityLabel,
      game_id: null,
      game_state: null,
    }
    await channel.track(payload)
  }, [])

  const updatePreference = useCallback(async (next: Pick<PresencePreference, 'status' | 'appear_offline'>) => {
    if (!userId) return
    setError(null)
    try {
      await savePresencePreference(userId, next)
      setPreferenceValue({
        user_id: userId,
        ...next,
        updated_at: new Date().toISOString(),
      })
      await trackOwnPresence(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your presence preference.')
      throw cause
    }
  }, [setPreferenceValue, trackOwnPresence, userId])

  const setStatus = useCallback((status: ManualPresenceStatus) => updatePreference({
    status,
    appear_offline: preferenceRef.current?.appear_offline ?? false,
  }), [updatePreference])

  const setAppearOffline = useCallback((enabled: boolean) => updatePreference({
    status: preferenceRef.current?.status ?? 'online',
    appear_offline: enabled,
  }), [updatePreference])

  useEffect(() => {
    setLoading(Boolean(userId))
    setError(null)
    if (!userId || !supabase) {
      setPreference(null)
      setPresence({})
      setPresenceActivities({})
      setOwnStatus('offline')
      setOwnActivityLabel(null)
      setLoading(false)
      return
    }

    let active = true
    lastActivityAt.current = Date.now()
    const channels: RealtimeChannel[] = []
    const friendChannels = new Map<string, RealtimeChannel>()
    const sessionId = crypto.randomUUID()
    let peopleRefreshTimer: number | undefined
    let heartbeatTimer: number | undefined
    let lastPointerActivityAt = 0

    function updateOwnAggregate() {
      if (!ownChannelRef.current) return
      const currentPreference = preferenceRef.current
      if (currentPreference?.appear_offline) {
        const idleFor = Date.now() - lastActivityAt.current
        const status = currentPreference.status === 'away' || idleFor >= AWAY_AFTER_MS ? 'away' : currentPreference.status
        setOwnStatus(status)
        setOwnActivityLabel(status === 'online' && document.visibilityState === 'visible' && document.hasFocus()
          ? 'Surfing APX'
          : null)
      } else {
        const sessions = readSessions(ownChannelRef.current)
        setOwnStatus(effectivePresence(sessions))
        setOwnActivityLabel(effectivePresenceActivity(sessions))
      }
    }

    function setFriendAggregate(friendId: string, channel: RealtimeChannel) {
      const sessions = readSessions(channel)
      setPresence((current) => ({ ...current, [friendId]: effectivePresence(sessions) }))
      setPresenceActivities((current) => ({ ...current, [friendId]: effectivePresenceActivity(sessions) }))
    }

    function subscribeToFriend(friendId: string) {
      if (friendId === userId || friendChannels.has(friendId) || !supabase) return
      const channel = supabase
        .channel(`apx-presence:${friendId}`, { config: { private: true, presence: { enabled: true } } })
        .on('presence', { event: 'sync' }, () => setFriendAggregate(friendId, channel))
        .on('presence', { event: 'join' }, () => setFriendAggregate(friendId, channel))
        .on('presence', { event: 'leave' }, () => setFriendAggregate(friendId, channel))
      friendChannels.set(friendId, channel)
      channels.push(channel)
      channel.subscribe((state) => {
        if (state === 'SUBSCRIBED') setFriendAggregate(friendId, channel)
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          setPresence((current) => ({ ...current, [friendId]: 'offline' }))
        }
      })
    }

    function syncFriendChannels(ids: string[]) {
      const next = new Set(ids)
      for (const [id, channel] of friendChannels) {
        if (!next.has(id)) {
          friendChannels.delete(id)
          setPresence((current) => {
            const updated = { ...current }
            delete updated[id]
            return updated
          })
          void supabase?.removeChannel(channel)
        }
      }
      for (const id of next) subscribeToFriend(id)
    }

    async function refreshPeople() {
      try {
        const visibleUserIds = await loadPresenceVisibleUserIds(userId!)
        if (!active) return
        syncFriendChannels(visibleUserIds)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Player presence could not be connected.')
      }
    }

    function scheduleAwayTransition() {
      if (awayTimer.current !== null) window.clearTimeout(awayTimer.current)
      const currentPreference = preferenceRef.current
      if (!currentPreference || currentPreference.appear_offline || currentPreference.status === 'away') return
      const remaining = Math.max(0, lastActivityAt.current + AWAY_AFTER_MS - Date.now())
      awayTimer.current = window.setTimeout(() => {
        void trackOwnPresence(true)
      }, remaining)
    }

    function markActivity() {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      lastActivityAt.current = Date.now()
      setOwnStatus(preferenceRef.current?.status ?? 'online')
      void trackOwnPresence()
      scheduleAwayTransition()
    }

    function onPointerMove() {
      const now = Date.now()
      if (now - lastPointerActivityAt < 15_000) return
      lastPointerActivityAt = now
      markActivity()
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible' && document.hasFocus()) markActivity()
      else {
        void trackOwnPresence(true)
        scheduleAwayTransition()
      }
    }
    function onWindowBlur() {
      void trackOwnPresence(true)
      scheduleAwayTransition()
    }

    document.addEventListener('pointerdown', markActivity, { passive: true })
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('keydown', markActivity)
    document.addEventListener('wheel', markActivity, { passive: true })
    document.addEventListener('touchstart', markActivity, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', markActivity)
    window.addEventListener('blur', onWindowBlur)
    const unsubscribeDesktopActivity = desktopBridge.subscribeToSystemActivity(markActivity)

    void (async () => {
      try {
        const [loadedPreference, friendIds] = await Promise.all([
          loadPresencePreference(userId),
          loadPresenceVisibleUserIds(userId),
        ])
        if (!active || !supabase) return
        setPreferenceValue(loadedPreference)
        setError(null)

        const ownChannel = supabase
          .channel(`apx-presence:${userId}`, {
            config: { private: true, presence: { key: sessionId, enabled: true } },
          })
          .on('presence', { event: 'sync' }, updateOwnAggregate)
          .on('postgres_changes', {
            event: 'UPDATE', schema: 'public', table: 'apx_presence_preferences', filter: `user_id=eq.${userId}`,
          }, (payload) => {
            const next = payload.new as PresencePreference
            setPreferenceValue(next)
            void trackOwnPresence(true)
            scheduleAwayTransition()
          })
        ownChannelRef.current = ownChannel
        channels.push(ownChannel)
        ownChannel.subscribe((state) => {
          if (!active) return
          if (state === 'SUBSCRIBED') {
            ownSubscribed.current = true
            void trackOwnPresence(true)
            scheduleAwayTransition()
          } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
            ownSubscribed.current = false
            setError('Live presence is reconnecting. Friends will see you offline until it reconnects.')
          }
        })

        const accountEvents = supabase
          .channel(`apx-user-events:${userId}`, { config: { private: true } })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_one_id=eq.${userId}` }, () => void refreshPeople())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `user_two_id=eq.${userId}` }, () => void refreshPeople())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_requests', filter: `requester_id=eq.${userId}` }, () => void refreshPeople())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_requests', filter: `recipient_id=eq.${userId}` }, () => void refreshPeople())
        channels.push(accountEvents)
        accountEvents.subscribe()
        syncFriendChannels(friendIds)

        heartbeatTimer = window.setInterval(() => void trackOwnPresence(true), HEARTBEAT_MS)
        peopleRefreshTimer = window.setInterval(() => {
          if (optionalWork()) void refreshPeople()
        }, PEOPLE_REFRESH_MS)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Player presence is not available right now.')
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
      ownSubscribed.current = false
      ownChannelRef.current = null
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer)
      if (peopleRefreshTimer !== undefined) window.clearInterval(peopleRefreshTimer)
      if (awayTimer.current !== null) window.clearTimeout(awayTimer.current)
      document.removeEventListener('pointerdown', markActivity)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('keydown', markActivity)
      document.removeEventListener('wheel', markActivity)
      document.removeEventListener('touchstart', markActivity)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', markActivity)
      window.removeEventListener('blur', onWindowBlur)
      unsubscribeDesktopActivity()
      for (const channel of channels) void supabase?.removeChannel(channel)
    }
  }, [setPreferenceValue, trackOwnPresence, userId])

  const value = useMemo<PresenceContextValue>(() => ({
    preference,
    loading,
    error,
    getPresence,
    getPresenceActivity,
    ownStatus,
    ownActivityLabel,
    setStatus,
    setAppearOffline,
  }), [error, getPresence, getPresenceActivity, loading, ownActivityLabel, ownStatus, preference, setAppearOffline, setStatus])

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
}

export function usePresence(): PresenceContextValue {
  const value = useContext(PresenceContext)
  if (!value) throw new Error('usePresence must be used inside PresenceProvider')
  return value
}
