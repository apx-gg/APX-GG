import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { useAppState } from '../context/AppState.tsx'
import { loadSocialOverview } from '../services/social.ts'
import {
  dismissNotification as dismissFromDatabase,
  loadNotifications,
  markAllNotificationsRead as markAllFromDatabase,
  markNotificationRead as markReadInDatabase,
  type SocialNotification,
} from '../services/notifications.ts'
import { supabase } from '../lib/supabase.ts'
import { playNotificationPing } from '../lib/notificationSound.ts'
import { loadDirectMessageNotificationPreview } from '../services/directMessages.ts'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'
import { desktopBridge } from '../platform/desktop.ts'
import { socialOverlayCategory } from '../overlay/events.ts'

// Realtime delivers changes immediately; this is a short recovery poll for
// temporary disconnects and browsers that suspend a Realtime connection.
const REFRESH_INTERVAL_MS = 10_000

export function useNotificationCenter() {
  const { user } = useAuth()
  const { getDisplayName } = useFriendNicknames()
  const location = useLocation()
  const {
    notificationsEnabled,
    notificationSoundEnabled,
    pushNotificationNotice,
    readNotificationIds,
    markNotificationRead: markLegacyRead,
    markAllNotificationsRead: markAllLegacyRead,
  } = useAppState()
  const [notifications, setNotifications] = useState<SocialNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const initialized = useRef(false)
  const currentUserId = useRef<string | undefined>(user?.id)
  const currentLocation = useRef(location)
  const seenIds = useRef(new Set<string>())
  const announcedIds = useRef(new Set<string>())
  const fallbackMode = useRef(false)
  const dismissedLegacyIds = useRef(new Set<string>())
  const previousOutgoing = useRef(new Map<string, { userId: string; displayName: string }>())
  const previousIncoming = useRef(new Set<string>())

  useLayoutEffect(() => {
    currentUserId.current = user?.id
  }, [user?.id])

  useLayoutEffect(() => {
    currentLocation.current = location
  }, [location.pathname, location.search])

  const refresh = useCallback(async (showLoading = false) => {
    if (!user) {
      setNotifications([])
      setError(null)
      setLoading(false)
      initialized.current = false
      seenIds.current.clear()
      announcedIds.current.clear()
      previousOutgoing.current.clear()
      previousIncoming.current.clear()
      return
    }
    const requestedUserId = user.id
    if (showLoading) setLoading(true)
    try {
      const rows = await loadNotifications(requestedUserId)
      if (currentUserId.current !== requestedUserId) return
      fallbackMode.current = false
      setNotifications(rows)
      setError(null)
      const incoming = initialized.current
        ? rows.filter((row) => !seenIds.current.has(row.id) && !announcedIds.current.has(row.id))
        : []
      for (const row of incoming) announcedIds.current.add(row.id)
      seenIds.current = new Set(rows.map((row) => row.id))
      initialized.current = true
      const delivery = notificationsEnabled ? await Promise.all(incoming.map((row) => {
        const category = socialOverlayCategory(row.kind)
        return category ? desktopBridge.overlay.offerSocial(category, row.id).catch(() => false) : true
      })) : []
      if (currentUserId.current !== requestedUserId) return
      const fresh = incoming.filter((_, index) => delivery[index])
      if (notificationsEnabled && fresh.length > 0) {
        if (notificationSoundEnabled) playNotificationPing()
        const messageNotification = fresh.find((row) => row.kind === 'message')
        if (messageNotification) {
          let preview: string | undefined
          let conversationId: string | undefined
          try {
            const message = await loadDirectMessageNotificationPreview(messageNotification.event_id)
            conversationId = message?.conversationId
            if (message?.deleted) preview = 'This message was removed.'
            else if (message?.body.trim()) {
              const body = message.body.trim()
              preview = body.length > 220 ? `${body.slice(0, 220).trimEnd()}…` : body
            }
            else if (message?.attachment) preview = 'Sent an attachment.'
          } catch {
            // The sender alert still appears if loading its preview fails.
          }
          if (currentUserId.current !== requestedUserId) return
          const href = conversationId
            ? `/messages?thread=${encodeURIComponent(conversationId)}`
            : '/messages'
          const openThread = new URLSearchParams(currentLocation.current.search).get('thread')
          const alreadyInConversation = currentLocation.current.pathname === '/messages'
            && Boolean(conversationId)
            && openThread === conversationId
          if (!alreadyInConversation) {
            const senderName = messageNotification.actor
              ? getDisplayName(messageNotification.actor.id, messageNotification.actor.display_name)
              : 'A player'
            pushNotificationNotice(`${senderName} sent you a message.`, preview, href)
          }
        } else if (fresh.some((row) => row.kind === 'roadmap_update' || row.kind === 'roadmap_release')) {
          const roadmapNotification = fresh.find((row) => row.kind === 'roadmap_update' || row.kind === 'roadmap_release')!
          pushNotificationNotice(roadmapNotification.kind === 'roadmap_release' ? 'An APX roadmap project was released.' : 'An APX roadmap project was updated.', undefined, '/roadmap')
        } else if (fresh.some((row) => row.kind.startsWith('developer_') || row.kind === 'release_published')) {
          const developerNotification = fresh.find((row) => row.kind.startsWith('developer_') || row.kind === 'release_published')!
          const message = developerNotification.kind === 'developer_critical_bug'
            ? 'A critical APX bug report needs attention.'
            : developerNotification.kind === 'developer_bug_report'
              ? 'A new APX bug report was submitted.'
              : developerNotification.kind === 'developer_suggestion'
                ? 'A new APX feature suggestion was submitted.'
                : developerNotification.kind === 'developer_feedback_reply'
                  ? 'A player added information to an APX report.'
                  : 'A new APX release was published.'
          pushNotificationNotice(message, undefined, '/developer')
        } else if (fresh.some((row) => row.kind.startsWith('feedback_') || row.kind.startsWith('suggestion_'))) {
          const feedbackNotification = fresh.find((row) => row.kind.startsWith('feedback_') || row.kind.startsWith('suggestion_'))!
          const message = feedbackNotification.kind === 'feedback_received'
            ? 'APX received your report.'
            : feedbackNotification.kind === 'feedback_reply'
              ? 'The APX team replied to your report.'
              : feedbackNotification.kind === 'suggestion_shipped'
                ? 'A player suggestion has shipped.'
                : feedbackNotification.kind === 'suggestion_status_changed'
                  ? 'A player suggestion was updated.'
                  : 'Your APX report was updated.'
          const view = feedbackNotification.kind.startsWith('suggestion_') ? 'suggestions' : 'submissions'
          pushNotificationNotice(message, undefined, `/whats-new?view=${view}`)
        } else {
          const messages = fresh.slice(0, 2).map((row) => row.kind === 'friend_request_accepted'
            ? `${row.actor ? getDisplayName(row.actor.id, row.actor.display_name) : 'A player'} accepted your friend request.`
            : row.kind === 'friend_request_received'
              ? `${row.actor ? getDisplayName(row.actor.id, row.actor.display_name) : 'A player'} sent you a friend request.`
              : row.kind === 'message'
                ? `${row.actor ? getDisplayName(row.actor.id, row.actor.display_name) : 'A player'} sent you a message.`
                : '')
            .filter(Boolean)
          if (messages.length) pushNotificationNotice(messages.join(' '))
        }
      }
      seenIds.current = new Set(rows.map((row) => row.id))
      initialized.current = true
    } catch (cause) {
      if (currentUserId.current !== requestedUserId) return
      const reason = cause instanceof Error ? cause.message : 'Notification center could not load.'
      if (!reason.includes('Persistent notifications are not configured yet')) {
        setError(reason)
        return
      }

      fallbackMode.current = true
      try {
        const overview = await loadSocialOverview(requestedUserId)
        if (currentUserId.current !== requestedUserId) return
        const fallbackRows: SocialNotification[] = overview.incoming.map((request) => ({
          id: `legacy-${request.id}`,
          recipient_id: user.id,
          actor_id: request.player.id,
          kind: 'friend_request_received' as const,
          event_id: request.id,
          created_at: request.created_at,
          read_at: readNotificationIds.includes(`legacy-${request.id}`) ? request.created_at : null,
          dismissed_at: dismissedLegacyIds.current.has(request.id) ? request.created_at : null,
          actor: request.player,
        })).filter((row) => !row.dismissed_at)
        setNotifications(fallbackRows)
        setError('Notification history needs the Phase 3 database migration; current requests are shown temporarily.')
        if (initialized.current && notificationsEnabled) {
          const messages: string[] = []
          for (const request of overview.incoming) {
            if (!previousIncoming.current.has(request.id)) messages.push(`${request.player.display_name} sent you a friend request.`)
          }
          const friendIds = new Set(overview.friends.map((friend) => friend.id))
          const outgoingIds = new Set(overview.outgoing.map((request) => request.id))
          for (const [requestId, player] of previousOutgoing.current) {
            if (!outgoingIds.has(requestId) && friendIds.has(player.userId)) {
              messages.push(`${player.displayName} accepted your friend request.`)
            }
          }
          if (messages.length && await desktopBridge.overlay.offerSocial('friend',
            fallbackRows.map((row) => row.id).join('-')).catch(() => false)) {
            if (notificationSoundEnabled) playNotificationPing()
            pushNotificationNotice(messages.slice(0, 2).join(' '))
          }
        }
        previousIncoming.current = new Set(overview.incoming.map((request) => request.id))
        previousOutgoing.current = new Map(overview.outgoing.map((request) => [request.id, {
          userId: request.player.id,
          displayName: request.player.display_name,
        }]))
        initialized.current = true
      } catch (fallbackCause) {
        setError(fallbackCause instanceof Error ? fallbackCause.message : reason)
      }
    } finally {
      if (showLoading && currentUserId.current === user?.id) setLoading(false)
    }
  }, [getDisplayName, notificationSoundEnabled, notificationsEnabled, pushNotificationNotice, readNotificationIds, user])

  useEffect(() => {
    initialized.current = false
    seenIds.current.clear()
    announcedIds.current.clear()
    void refresh(true)
    if (!user || !supabase) return

    const channel = supabase
      .channel(`apx-user-notifications:${user.id}`, { config: { private: true } })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'apx_notifications',
        filter: `recipient_id=eq.${user.id}`,
      }, () => void refresh())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refresh()
      })
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, REFRESH_INTERVAL_MS)
    function onFocus() { void refresh() }
    window.addEventListener('focus', onFocus)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      void supabase?.removeChannel(channel)
    }
  }, [refresh, user])

  const markRead = useCallback(async (notification: SocialNotification) => {
    if (!user) return
    if (fallbackMode.current || notification.id.startsWith('legacy-')) {
      markLegacyRead(notification.id)
      return
    }
    try {
      await markReadInDatabase(user.id, notification.id)
      setNotifications((current) => current.map((row) => row.id === notification.id
        ? { ...row, read_at: row.read_at ?? new Date().toISOString() }
        : row))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notification could not be marked as read.')
    }
  }, [markLegacyRead, user])

  const markAllRead = useCallback(async () => {
    if (!user) return
    if (fallbackMode.current) {
      markAllLegacyRead(notifications.map((row) => row.id))
      return
    }
    try {
      await markAllFromDatabase(user.id)
      const now = new Date().toISOString()
      setNotifications((current) => current.map((row) => ({ ...row, read_at: row.read_at ?? now })))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notifications could not be marked as read.')
    }
  }, [markAllLegacyRead, notifications, user])

  const dismiss = useCallback(async (notification: SocialNotification) => {
    if (!user) return
    if (fallbackMode.current || notification.id.startsWith('legacy-')) {
      const requestId = notification.event_id
      dismissedLegacyIds.current.add(requestId)
      setNotifications((current) => current.filter((row) => row.id !== notification.id))
      return
    }
    try {
      await dismissFromDatabase(user.id, notification.id)
      setNotifications((current) => current.filter((row) => row.id !== notification.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notification could not be dismissed.')
    }
  }, [user])

  return { notifications, loading, error, markRead, markAllRead, dismiss }
}
