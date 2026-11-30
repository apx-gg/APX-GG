import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { ArrowLeft, BellOff, CalendarDays, Check, ChevronRight, Clipboard, Clock3, Ellipsis, Eye, FileText, Image, Link2, ListChecks, LoaderCircle, MessageCircle, PanelLeftClose, PanelLeftOpen, Paperclip, Pencil, Pin, Reply, Search, Send, Settings, Smile, SquarePen, Trash2, Users, Video, X } from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import { DefaultProfileBanner } from '../components/DefaultProfileBanner.tsx'
import { GameMark } from '../components/GameMark.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { PresenceIndicator } from '../components/PresenceIndicator.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { usePresence } from '../context/PresenceContext.tsx'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'
import { getInitials } from '../lib/username.ts'
import { getBannerImageUrl } from '../lib/banner.ts'
import { formatLastPlayed } from '../lib/gameTime.ts'
import { games } from '../data/library.ts'
import { loadSocialOverview, searchPlayers, type PlayerProfile } from '../services/social.ts'
import {
  createAttachmentUrl,
  deleteDirectMessage,
  editDirectMessage,
  loadDirectConversations,
  loadDirectMessages,
  loadUnreadDirectConversationIds,
  markDirectConversationRead,
  hideDirectConversationsForUser,
  searchDirectMessages,
  loadPinnedDirectMessageIds,
  saveDirectConversationPreferences,
  sendDirectMessage,
  setDirectMessagePinned,
  startGroupConversation,
  startDirectConversation,
  toggleDirectMessageReaction,
  type DirectConversation,
  type DirectMessage,
} from '../services/directMessages.ts'
import { supabase } from '../lib/supabase.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

const MESSAGE_REACTIONS = ['❤️', '😭', '👍', '🍆', '😂', '😮', '😢', '🎯']
const REFRESH_MS = 8_000
type ConversationPanel = 'profile' | 'settings'
type ConversationSettingsTab = 'pinned' | 'links' | 'photos' | 'files'

export function MessagesPage() {
  const { user, profile } = useAuth()
  const { getPresence, getPresenceActivity } = usePresence()
  const { getDisplayName, getNickname, setNickname } = useFriendNicknames()
  const [searchParams, setSearchParams] = useSearchParams()
  const [conversations, setConversations] = useState<DirectConversation[]>([])
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [friends, setFriends] = useState<PlayerProfile[]>([])
  const [activeId, setActiveId] = useState(searchParams.get('thread') ?? '')
  const [query, setQuery] = useState('')
  const [playerResults, setPlayerResults] = useState<PlayerProfile[]>([])
  const [messageResults, setMessageResults] = useState<{ id: string; conversation_id: string; body: string; created_at: string }[]>([])
  const [jumpToMessageId, setJumpToMessageId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [replyingTo, setReplyingTo] = useState<DirectMessage | null>(null)
  const [editing, setEditing] = useState<DirectMessage | null>(null)
  const [otherTyping, setOtherTyping] = useState(false)
  const [dismissedHintUserId, setDismissedHintUserId] = useState<string | null>(null)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [conversationPanel, setConversationPanel] = useState<ConversationPanel>('profile')
  const [conversationListCollapsed, setConversationListCollapsed] = useState(false)
  const [unreadConversationIds, setUnreadConversationIds] = useState<string[]>([])
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([])
  const [draftModalOpen, setDraftModalOpen] = useState(false)
  const [draftQuery, setDraftQuery] = useState('')
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<ConversationSettingsTab>('pinned')
  const [pinnedMessageIds, setPinnedMessageIds] = useState<string[]>([])
  const [nicknameEditing, setNicknameEditing] = useState(false)
  const [nicknameDraft, setNicknameDraft] = useState('')
  const [settingsBusy, setSettingsBusy] = useState(false)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const conversationSearchInput = useRef<HTMLInputElement>(null)
  const conversationToolbar = useRef<HTMLDivElement>(null)
  const previousToolbarRects = useRef(new Map<string, DOMRect>())
  const messagesEnd = useRef<HTMLDivElement>(null)
  const activeConversationRef = useRef(activeId)
  const accountUserIdRef = useRef<string | undefined>(user?.id)
  const typingChannelRef = useRef<RealtimeChannel | null>(null)
  const typingTimerRef = useRef<number | null>(null)
  const otherTypingTimerRef = useRef<number | null>(null)
  const lastTypingSentAtRef = useRef(0)
  const draftRef = useRef(draft)
  const editingRef = useRef(editing)
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { editingRef.current = editing }, [editing])
  useLayoutEffect(() => {
    const toolbar = conversationToolbar.current
    if (!toolbar) return
    const nextRects = new Map<string, DOMRect>()
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    toolbar.querySelectorAll<HTMLElement>('[data-toolbar-item]').forEach((item) => {
      const key = item.dataset.toolbarItem
      if (!key) return
      const next = item.getBoundingClientRect()
      const previous = previousToolbarRects.current.get(key)
      if (previous && !reduceMotion) {
        const deltaX = previous.left - next.left
        const deltaY = previous.top - next.top
        if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
          item.animate(
            [{ transform: `translate(${deltaX}px, ${deltaY}px)` }, { transform: 'translate(0, 0)' }],
            { duration: 280, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
          )
        }
      }
      nextRects.set(key, next)
    })
    previousToolbarRects.current = nextRects
  }, [conversationListCollapsed])
  useEffect(() => {
    if (!searchOpen) return
    function closeSearchOnOutsideClick(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !conversationToolbar.current?.contains(event.target)) setSearchOpen(false)
    }
    document.addEventListener('pointerdown', closeSearchOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeSearchOnOutsideClick)
  }, [searchOpen])
  const active = conversations.find((conversation) => conversation.id === activeId) ?? null
  const activeDisplayName = active
    ? active.is_group
      ? active.title || active.participants.map((participant) => getDisplayName(participant.id, participant.display_name)).join(', ')
      : getDisplayName(active.player.id, active.nickname || active.player.display_name)
    : ''
  const activeNickname = active && !active.is_group ? getNickname(active.player.id) ?? active.nickname : null
  const activePlayerId = active && !active.is_group ? active.player.id : undefined
  const activeFriend = active && !active.is_group ? friends.find((friend) => friend.id === active.player.id) : undefined
  const activeGame = activeFriend?.games.find((game) => game.is_main)
    ?? [...(activeFriend?.games ?? [])].sort((left, right) => Date.parse(right.last_played_at ?? '') - Date.parse(left.last_played_at ?? ''))[0]
  const activeGameInfo = activeGame ? games.find((game) => game.id === activeGame.game_id) : undefined
  const friendIds = useMemo(() => new Set(friends.map((friend) => friend.id)), [friends])
  const filteredConversations = conversations.filter((conversation) => {
    const needle = query.trim().toLowerCase()
    if (!needle) return true
    return conversation.player.username.toLowerCase().includes(needle)
      || conversation.player.display_name.toLowerCase().includes(needle)
      || (conversation.last_message?.body ?? '').toLowerCase().includes(needle)
  })
  const matchingPlayers = query.trim().length >= 2
    ? playerResults.filter((player) => !conversations.some((conversation) => conversation.player.id === player.id))
    : []
  const draftableFriends = friends.filter((friend) =>
    !conversations.some((conversation) => !conversation.is_group && conversation.player.id === friend.id)
    && `${friend.display_name} ${friend.username}`.toLowerCase().includes(draftQuery.trim().toLowerCase()),
  )

  const showMessageHint = useMemo(() => {
    if (!user || dismissedHintUserId === user.id) return false
    try { return localStorage.getItem(`apx-message-hint-dismissed:${user.id}`) !== 'true' }
    catch { return true }
  }, [dismissedHintUserId, user])

  function dismissMessageHint() {
    if (user) {
      try { localStorage.setItem(`apx-message-hint-dismissed:${user.id}`, 'true') } catch { /* Keep the hint dismissible for this visit. */ }
    }
    setDismissedHintUserId(user?.id ?? null)
  }

  const publishTyping = useCallback((isTyping: boolean) => {
    const channel = typingChannelRef.current
    if (!channel || !user || !activeId) return
    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: user.id, is_typing: isTyping },
    })
  }, [activeId, user])

  function stopTyping() {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
    typingTimerRef.current = null
    publishTyping(false)
  }

  function handleDraftChange(value: string) {
    setDraft(value)
    if (!value.trim() || editing) {
      stopTyping()
      return
    }

    const now = Date.now()
    if (now - lastTypingSentAtRef.current >= 1200) {
      publishTyping(true)
      lastTypingSentAtRef.current = now
    }
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
    typingTimerRef.current = window.setTimeout(() => {
      publishTyping(false)
      typingTimerRef.current = null
    }, 2200)
  }

  const refreshConversations = useCallback(async () => {
    if (!user) return
    const requestedUserId = user.id
    try {
      const rows = await loadDirectConversations(requestedUserId)
      if (accountUserIdRef.current !== requestedUserId) return
      setConversations(rows)
      if (!activeId && rows[0]) {
        activeConversationRef.current = rows[0].id
        setActiveId(rows[0].id)
      }
    } catch (cause) {
      if (accountUserIdRef.current === requestedUserId) {
        setError(cause instanceof Error ? cause.message : 'Conversations could not be refreshed.')
      }
    }
  }, [activeId, user])

  const refreshUnreadConversations = useCallback(async () => {
    if (!user) return
    try {
      const ids = await loadUnreadDirectConversationIds(user.id)
      if (accountUserIdRef.current === user.id) setUnreadConversationIds(ids.filter((id) => id !== activeConversationRef.current))
    } catch (cause) {
      if (accountUserIdRef.current === user.id) setError(cause instanceof Error ? cause.message : 'Unread messages could not be loaded.')
    }
  }, [user])

  const refreshMessages = useCallback(async (conversationId: string, showLoading = false) => {
    if (!user) return
    if (showLoading) setLoadingMessages(true)
    try {
      const rows = await loadDirectMessages(conversationId, user.id)
      if (accountUserIdRef.current === user.id && activeConversationRef.current === conversationId) setMessages(rows)
    } catch (cause) {
      if (accountUserIdRef.current === user.id) setError(cause instanceof Error ? cause.message : 'Messages could not be loaded.')
    } finally {
      if (showLoading && accountUserIdRef.current === user.id && activeConversationRef.current === conversationId) setLoadingMessages(false)
    }
  }, [user])

  useEffect(() => {
    accountUserIdRef.current = user?.id
    setConversations([])
    setUnreadConversationIds([])
    setSelectedConversationIds([])
    setSelectionMode(false)
    setMessages([])
    setFriends([])
    setPlayerResults([])
    setMessageResults([])
    setError(null)
    activeConversationRef.current = ''
    setActiveId('')
    if (!user) { setLoading(false); return }
    let mounted = true
    setLoading(true)
    Promise.all([loadDirectConversations(user.id), loadSocialOverview(user.id), loadUnreadDirectConversationIds(user.id)])
      .then(([rows, social, unreadIds]) => {
        if (!mounted || accountUserIdRef.current !== user.id) return
        setConversations(rows)
        setUnreadConversationIds(unreadIds.filter((id) => id !== (searchParams.get('thread') ?? rows[0]?.id)))
        setFriends(social.friends)
        const requested = searchParams.get('thread')
        const selected = requested && rows.some((row) => row.id === requested) ? requested : rows[0]?.id ?? ''
        activeConversationRef.current = selected
        setActiveId(selected)
        if (requested && selected) {
          setMobileChatOpen(true)
          setConversationListCollapsed(true)
        }
        if (selected && selected !== requested) setSearchParams({ thread: selected }, { replace: true })
        if (!selected && requested) setSearchParams({}, { replace: true })
      })
      .catch((cause) => { if (mounted) setError(cause instanceof Error ? cause.message : 'Messages could not be loaded.') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  // Initial account load and URL selection are deliberate: route changes are handled below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  useEffect(() => {
    if (!user || !query.trim() || query.trim().length < 2) {
      setPlayerResults([])
      return
    }
    let activeRequest = true
    const timer = window.setTimeout(() => {
      void searchPlayers(query, user.id).then((rows) => { if (activeRequest) setPlayerResults(rows) })
        .catch(() => { if (activeRequest) setPlayerResults([]) })
    }, 250)
    return () => { activeRequest = false; window.clearTimeout(timer) }
  }, [query, user])

  useEffect(() => {
    if (!user) return
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshUnreadConversations()
    }, REFRESH_MS)
    return () => window.clearInterval(interval)
  }, [refreshUnreadConversations, user])

  useEffect(() => {
    if (!user || query.trim().length < 2) { setMessageResults([]); return }
    let activeRequest = true
    const timer = window.setTimeout(() => {
      void searchDirectMessages(query).then((rows) => { if (activeRequest) setMessageResults(rows) })
        .catch(() => { if (activeRequest) setMessageResults([]) })
    }, 250)
    return () => { activeRequest = false; window.clearTimeout(timer) }
  }, [query, user])

  useEffect(() => {
    const requested = searchParams.get('thread')
    if (requested && requested !== activeId && conversations.some((row) => row.id === requested)) {
      activeConversationRef.current = requested
      setActiveId(requested)
      setMobileChatOpen(true)
      setConversationListCollapsed(true)
    }
  }, [activeId, conversations, searchParams])

  useEffect(() => {
    if (!activeId || !user || (!activePlayerId && !active?.is_group)) { setMessages([]); return }
    setError(null)
    void refreshMessages(activeId, true)
    if (!supabase) return
    setOtherTyping(false)
    const otherPlayerId = active?.is_group ? null : activePlayerId
    const channel = supabase.channel(`apx-direct:${activeId}`, { config: { private: true } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (!otherPlayerId || !payload || payload.user_id !== otherPlayerId) return
        const isTyping = payload.is_typing === true
        setOtherTyping(isTyping)
        if (otherTypingTimerRef.current !== null) window.clearTimeout(otherTypingTimerRef.current)
        otherTypingTimerRef.current = isTyping
          ? window.setTimeout(() => setOtherTyping(false), 2800)
          : null
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_direct_messages', filter: `conversation_id=eq.${activeId}` }, () => {
        void refreshMessages(activeId)
        void refreshConversations()
        if (user) {
          setUnreadConversationIds((current) => current.filter((id) => id !== activeId))
          void markDirectConversationRead(user.id, activeId).catch((cause) => setError(cause instanceof Error ? cause.message : 'The conversation could not be marked as read.'))
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'apx_direct_message_reactions' }, () => void refreshMessages(activeId))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          typingChannelRef.current = channel
          if (draftRef.current.trim() && !editingRef.current) publishTyping(true)
        }
      })
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshMessages(activeId)
        void refreshConversations()
      }
    }, REFRESH_MS)
    return () => {
      window.clearInterval(interval)
      publishTyping(false)
      if (typingChannelRef.current === channel) typingChannelRef.current = null
      if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
      if (otherTypingTimerRef.current !== null) window.clearTimeout(otherTypingTimerRef.current)
      void supabase?.removeChannel(channel)
    }
  }, [activeId, active?.is_group, activePlayerId, publishTyping, refreshConversations, refreshMessages, user])

  useEffect(() => {
    if (!user || !activeId) return
    setUnreadConversationIds((current) => current.filter((id) => id !== activeId))
    void markDirectConversationRead(user.id, activeId).catch((cause) => setError(cause instanceof Error ? cause.message : 'The conversation could not be marked as read.'))
  }, [activeId, user])

  useEffect(() => { messagesEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length, activeId])

  useEffect(() => {
    if (!jumpToMessageId || !messages.some((message) => message.id === jumpToMessageId)) return
    document.getElementById(`apx-message-${jumpToMessageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setJumpToMessageId(null)
  }, [jumpToMessageId, messages])

  async function selectConversation(id: string) {
    if (selectionMode) {
      setSelectedConversationIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
      return
    }
    activeConversationRef.current = id
    setActiveId(id)
    setMobileChatOpen(true)
    setConversationListCollapsed(true)
    setSearchParams({ thread: id })
    setUnreadConversationIds((current) => current.filter((conversationId) => conversationId !== id))
  }

  async function removeSelectedConversations() {
    if (!user || selectedConversationIds.length === 0) return
    if (!window.confirm(`Remove ${selectedConversationIds.length} conversation${selectedConversationIds.length === 1 ? '' : 's'} from your inbox? This only affects your account.`)) return
    setSettingsBusy(true)
    try {
      await hideDirectConversationsForUser(user.id, selectedConversationIds)
      const removed = new Set(selectedConversationIds)
      setConversations((current) => current.filter((conversation) => !removed.has(conversation.id)))
      setUnreadConversationIds((current) => current.filter((id) => !removed.has(id)))
      if (removed.has(activeId)) {
        activeConversationRef.current = ''
        setActiveId('')
        setMessages([])
        setSearchParams({}, { replace: true })
      }
      setSelectedConversationIds([])
      setSelectionMode(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Conversations could not be removed.')
    } finally { setSettingsBusy(false) }
  }

  async function markSelectedConversationsRead() {
    if (!user || !selectedConversationIds.length) return
    setSettingsBusy(true)
    try {
      await Promise.all(selectedConversationIds.map((id) => markDirectConversationRead(user.id, id)))
      setUnreadConversationIds((current) => current.filter((id) => !selectedConversationIds.includes(id)))
      setSelectedConversationIds([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Conversations could not be marked as read.')
    } finally { setSettingsBusy(false) }
  }

  async function openSearchHit(hit: { id: string; conversation_id: string }) {
    setJumpToMessageId(hit.id)
    setQuery('')
    await selectConversation(hit.conversation_id)
  }

  useEffect(() => {
    setNicknameDraft(active?.nickname ?? '')
    setNicknameEditing(false)
    setConversationPanel('profile')
    setSettingsError(null)
  }, [active?.id, active?.nickname])

  useEffect(() => {
    if (!user || !activeId) { setPinnedMessageIds([]); return }
    let current = true
    void loadPinnedDirectMessageIds(user.id, activeId)
      .then((ids) => { if (current) setPinnedMessageIds(ids) })
      .catch((cause) => { if (current) setSettingsError(cause instanceof Error ? cause.message : 'Pinned messages could not be loaded.') })
    return () => { current = false }
  }, [activeId, user])

  async function saveNickname() {
    if (!user || !active) return
    setSettingsBusy(true)
    setSettingsError(null)
    const savedNickname = nicknameDraft.trim() || null
    try {
      await saveDirectConversationPreferences({
        conversationId: active.id,
        userId: user.id,
        nickname: savedNickname,
        mutedUntil: active.muted_until,
      })
      setNickname(active.player.id, savedNickname)
      setConversations((current) => current.map((conversation) => conversation.id === active.id
        ? { ...conversation, nickname: savedNickname }
        : conversation))
      await refreshConversations()
      setNicknameEditing(false)
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : 'Nickname could not be saved.')
    } finally {
      setSettingsBusy(false)
    }
  }

  async function muteConversation(hours: number | null) {
    if (!user || !active) return
    setSettingsBusy(true)
    setSettingsError(null)
    try {
      await saveDirectConversationPreferences({
        conversationId: active.id,
        userId: user.id,
        nickname: active.nickname,
        mutedUntil: hours === null ? null : new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
      })
      await refreshConversations()
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : 'Mute setting could not be saved.')
    } finally {
      setSettingsBusy(false)
    }
  }

  async function togglePin(message: DirectMessage) {
    if (!user || !active) return
    const pinned = pinnedMessageIds.includes(message.id)
    setSettingsBusy(true)
    setSettingsError(null)
    try {
      await setDirectMessagePinned({ userId: user.id, conversationId: active.id, messageId: message.id, pinned: !pinned })
      setPinnedMessageIds((ids) => pinned ? ids.filter((id) => id !== message.id) : [message.id, ...ids])
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : 'Pin setting could not be changed.')
    } finally {
      setSettingsBusy(false)
    }
  }

  async function openPanelAttachment(message: DirectMessage) {
    if (!message.attachment_path) return
    try {
      const url = await createAttachmentUrl(message.attachment_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : 'Attachment could not be opened.')
    }
  }

  async function openPlayer(player: PlayerProfile) {
    if (!user) return
    if (!friendIds.has(player.id)) {
      setError(`You and @${player.username} need to be APX friends before you can message.`)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const id = await startDirectConversation(player.id)
      await refreshConversations()
      setSearchOpen(false)
      setQuery('')
      await selectConversation(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Conversation could not be started.')
    } finally {
      setBusy(false)
    }
  }

  async function createDraftConversation() {
    if (!user || !draftSelectedIds.length || busy) return
    setBusy(true)
    setError(null)
    try {
      const id = draftSelectedIds.length === 1
        ? await startDirectConversation(draftSelectedIds[0])
        : await startGroupConversation(draftSelectedIds)
      await refreshConversations()
      setDraftModalOpen(false)
      setDraftSelectedIds([])
      setDraftQuery('')
      await selectConversation(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The conversation could not be started.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !active || (!draft.trim() && !file) || busy) return
    setBusy(true)
    setError(null)
    try {
      if (editing) {
        await editDirectMessage(editing.id, draft)
        setEditing(null)
      } else {
        await sendDirectMessage({ conversationId: active.id, userId: user.id, body: draft, replyToId: replyingTo?.id, file })
        setReplyingTo(null)
        setFile(null)
        if (fileInput.current) fileInput.current.value = ''
      }
      setDraft('')
      stopTyping()
      await Promise.all([refreshMessages(active.id), refreshConversations()])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be sent.')
    } finally {
      setBusy(false)
    }
  }

  function beginEdit(message: DirectMessage) {
    setEditing(message)
    setReplyingTo(null)
    setDraft(message.body)
    setFile(null)
  }

  async function removeMessage(message: DirectMessage) {
    if (!active || !window.confirm('Delete this message for both participants?')) return
    setError(null)
    try {
      await deleteDirectMessage(message.id, user?.id ?? '')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be deleted.')
    } finally {
      await Promise.all([refreshMessages(active.id), refreshConversations()])
    }
  }

  async function react(message: DirectMessage, emoji: string) {
    if (!user) return
    try {
      await toggleDirectMessageReaction(message.id, user.id, emoji)
      if (active) await refreshMessages(active.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reaction could not be updated.')
    }
  }

  return (
    <div className="min-w-0">
      <PageHeader eyebrow="APX SOCIAL" title="Messages" description="Private conversations with your APX friends." />
      {error ? <div role="alert" className="mb-3 rounded-lg border border-rose-400/25 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">{error}<button type="button" className="ml-2 underline" onClick={() => setError(null)}>Dismiss</button></div> : null}
      <div className={`${card} apx-message-grid grid h-[min(70vh,680px)] min-h-[480px] w-full min-w-0 overflow-hidden ${conversationListCollapsed ? 'md:grid-cols-[64px_minmax(0,1fr)] xl:grid-cols-[64px_minmax(0,1fr)_220px]' : searchOpen ? 'md:grid-cols-[310px_minmax(0,1fr)] xl:grid-cols-[310px_minmax(0,1fr)_220px]' : 'md:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_220px]'}`}>
        <aside aria-label="Conversations" className={`${mobileChatOpen ? 'hidden md:flex' : 'flex'} min-h-[480px] flex-col border-r border-line transition-[width] duration-300 ease-out ${conversationListCollapsed ? 'md:w-16' : ''}`}>
          <div ref={conversationToolbar} className={`apx-conversation-toolbar relative after:absolute after:bottom-0 after:left-3 after:right-3 after:h-px after:bg-line after:content-[''] ${conversationListCollapsed ? 'apx-conversation-toolbar--column flex flex-col items-center' : ''} p-3`}>
            <div className={`flex items-center gap-1 ${conversationListCollapsed ? 'flex-col' : 'pr-10'}`}>
              {!conversationListCollapsed ? <>
                <button data-toolbar-item="search" type="button" aria-label="Search conversations" title="Search conversations" aria-expanded={searchOpen} onClick={() => { setSearchOpen((open) => !open); if (!searchOpen) window.setTimeout(() => conversationSearchInput.current?.focus(), 0) }} className={`group flex h-8 items-center gap-2 rounded-lg px-1 text-muted transition-colors hover:bg-white/5 hover:text-ink ${focusRing}`}><Search size={15} className="shrink-0" /><span className="apx-toolbar-label">Search</span></button>
                <div className={`apx-inline-search ${searchOpen ? 'is-open' : ''}`} aria-hidden={!searchOpen}>
                  <input ref={conversationSearchInput} disabled={!searchOpen} className={`${field} h-8 px-2.5 py-1 text-xs`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chats" aria-label="Search chats" onKeyDown={(event) => { if (event.key === 'Escape') setSearchOpen(false) }} />
                </div>
                <button data-toolbar-item="draft" type="button" aria-label="Draft a message" title="Draft a message" onClick={() => { setDraftSelectedIds([]); setDraftQuery(''); setDraftModalOpen(true) }} className={`group flex h-8 items-center gap-2 rounded-lg px-1 text-muted transition-colors hover:bg-white/5 hover:text-ink ${focusRing}`}><SquarePen size={15} className="shrink-0" /><span className="apx-toolbar-label">Draft</span></button>
                <button data-toolbar-item="select" type="button" aria-label={selectionMode ? 'Exit chat selection' : 'Select chats'} title={selectionMode ? 'Exit chat selection' : 'Select chats'} aria-pressed={selectionMode} onClick={() => { setSelectionMode((mode) => !mode); setSelectedConversationIds([]) }} className={`group flex h-8 shrink-0 items-center gap-2 rounded-lg px-1 text-muted transition-colors hover:bg-white/5 hover:text-ink ${selectionMode ? 'bg-accent-muted text-accent-soft' : ''} ${focusRing}`}><ListChecks size={15} className="shrink-0" /><span className="apx-toolbar-label">Select</span></button>
                <button data-toolbar-item="toggle" type="button" aria-label="Collapse conversations" title="Collapse conversations" onClick={() => setConversationListCollapsed(true)} className={`group absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/5 hover:text-ink ${focusRing}`}><PanelLeftClose size={15} className="transition-transform duration-200 group-hover:-translate-x-0.5" /></button>
              </> : <>
                <button data-toolbar-item="toggle" type="button" aria-label="Expand conversations" title="Expand conversations" onClick={() => setConversationListCollapsed(false)} className={`group grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/5 hover:text-ink ${focusRing}`}><PanelLeftOpen size={15} /></button>
                <button data-toolbar-item="search" type="button" aria-label="Search conversations" title="Search conversations" onClick={() => { setSearchOpen(true); setConversationListCollapsed(false); window.setTimeout(() => conversationSearchInput.current?.focus(), 0) }} className={`group grid h-8 w-8 place-items-center rounded-lg p-0 text-muted transition-colors hover:bg-white/5 hover:text-ink ${focusRing}`}><Search size={18} className="shrink-0" /></button>
                <button data-toolbar-item="draft" type="button" aria-label="Draft a message" title="Draft a message" onClick={() => { setDraftSelectedIds([]); setDraftQuery(''); setDraftModalOpen(true) }} className={`group grid h-8 w-8 place-items-center rounded-lg p-0 text-muted transition-colors hover:bg-white/5 hover:text-ink ${focusRing}`}><SquarePen size={18} className="shrink-0" /></button>
              </>}
            </div>
            {!conversationListCollapsed ? <>
              {selectionMode ? <div className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-background/70 p-2">
                <span className="min-w-0 flex-1 text-[10px] text-muted">{selectedConversationIds.length} selected</span>
                <button type="button" disabled={!selectedConversationIds.length || settingsBusy} onClick={() => void markSelectedConversationsRead()} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-muted transition hover:bg-white/5 hover:text-ink disabled:opacity-40 ${focusRing}`}><Check size={12} />Mark read</button>
                <button type="button" disabled={!selectedConversationIds.length || settingsBusy} onClick={() => void removeSelectedConversations()} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] text-rose-300 transition hover:bg-rose-400/10 disabled:opacity-40 ${focusRing}`}><Trash2 size={12} />Delete for me</button>
              </div> : null}
            </> : null}
          </div>
          <div className={`min-h-0 flex-1 overflow-y-auto ${conversationListCollapsed ? 'p-1.5' : 'p-2'}`}>
            {loading ? <p className="flex items-center gap-2 p-3 text-xs text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading conversations…</p> : null}
            {filteredConversations.map((conversation) => (
              <button key={conversation.id} type="button" title={conversation.is_group ? conversation.title || 'Group chat' : conversation.nickname || conversation.player.display_name} aria-label={`${selectionMode ? 'Select' : 'Open chat with'} ${conversation.is_group ? conversation.title || 'group chat' : conversation.nickname || conversation.player.display_name}${unreadConversationIds.includes(conversation.id) ? ', unread message' : ''}`} aria-pressed={selectionMode ? selectedConversationIds.includes(conversation.id) : activeId === conversation.id} onClick={() => void selectConversation(conversation.id)} className={`relative flex w-full items-center rounded-lg transition hover:bg-white/5 ${conversationListCollapsed ? 'justify-center px-1.5 py-2' : 'gap-2.5 px-2.5 py-2.5 text-left'} ${activeId === conversation.id ? 'bg-accent-muted' : ''} ${focusRing}`}>
                <span className="relative shrink-0"><Avatar initials={getInitials(conversation.is_group ? conversation.title || 'Group' : conversation.player.display_name)} avatarUrl={conversation.is_group ? null : conversation.player.avatar_url} size={conversationListCollapsed ? 'sm' : 'md'} />{unreadConversationIds.includes(conversation.id) ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-accent" aria-hidden="true" /> : null}</span>
                {selectionMode ? <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border text-[9px] ${selectedConversationIds.includes(conversation.id) ? 'border-accent bg-accent text-white' : 'border-line text-transparent'}`} aria-hidden="true">✓</span> : null}
                {!conversationListCollapsed ? <span className="apx-conversation-details min-w-0 flex-1">
                  <span className="flex min-w-0 items-baseline gap-1.5 truncate">
                    <span className="truncate text-xs font-medium text-ink">{conversation.is_group ? conversation.title || conversation.participants.map((participant) => getDisplayName(participant.id, participant.display_name)).join(', ') : getDisplayName(conversation.player.id, conversation.nickname || conversation.player.display_name)}</span>
                    {!conversation.is_group && (getNickname(conversation.player.id) || conversation.nickname) && (getNickname(conversation.player.id) || conversation.nickname)!.toLowerCase() !== conversation.player.display_name.toLowerCase() ? <span className="truncate text-[10px] text-muted">({conversation.player.display_name})</span> : null}
                  </span>
                  <span className="block truncate text-[10px] text-muted">{conversation.last_message ? conversation.last_message.deleted_at ? 'Message removed' : conversation.last_message.body || conversation.last_message.attachment_name || 'Attachment' : conversation.is_group ? `${conversation.participants.length + 1} members` : `@${conversation.player.username}`}</span>
                </span> : null}
              </button>
            ))}
            {!conversationListCollapsed && !loading && filteredConversations.length === 0 && query.trim().length < 2 ? <p className="p-3 text-xs text-muted">No conversations yet. Search for an APX friend to start one.</p> : null}
            {!conversationListCollapsed && matchingPlayers.length > 0 ? <div className="mt-3 border-t border-line pt-2"><p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted">Players</p>
              {matchingPlayers.map((player) => <button key={player.id} type="button" disabled={busy} onClick={() => void openPlayer(player)} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/5 disabled:opacity-50 ${focusRing}`}><Avatar initials={getInitials(getDisplayName(player.id, player.display_name))} avatarUrl={player.avatar_url} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-xs text-ink">{getDisplayName(player.id, player.display_name)}</span><span className="block text-[10px] text-muted">@{player.username}{friendIds.has(player.id) ? '' : ' · Add as friend first'}</span></span><MessageCircle size={14} className="text-accent-soft" /></button>)}
            </div> : null}
            {!conversationListCollapsed && messageResults.length > 0 ? <div className="mt-3 border-t border-line pt-2"><p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted">Messages</p>
              {messageResults.map((hit) => <button key={hit.id} type="button" onClick={() => void openSearchHit(hit)} className={`block w-full rounded-lg px-2.5 py-2 text-left hover:bg-white/5 ${focusRing}`}><span className="block truncate text-xs text-ink">{hit.body}</span><span className="mt-0.5 block text-[10px] text-muted">{formatTimestamp(hit.created_at)}</span></button>)}
            </div> : null}
            {!conversationListCollapsed && query.trim().length >= 2 && !loading && matchingPlayers.length === 0 && filteredConversations.length === 0 ? <p className="p-3 text-xs text-muted">No matching conversations or players.</p> : null}
          </div>
        </aside>

        <section className={`${mobileChatOpen ? 'flex' : 'hidden md:flex'} min-h-[480px] min-w-0 flex-col`} aria-label="Direct conversation">
          {active ? <>
            <header className="flex items-center gap-2.5 border-b border-line px-3 py-3 sm:px-4">
              <button type="button" className={`rounded-md px-1.5 py-1 text-xs text-muted md:hidden ${focusRing}`} onClick={() => setMobileChatOpen(false)}>Back</button>
              <Avatar initials={getInitials(active.is_group ? activeDisplayName : active.player.display_name)} avatarUrl={active.is_group ? null : active.player.avatar_url} />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate text-sm font-medium text-ink">{activeDisplayName}</span>
                  {activeNickname && activeNickname.toLowerCase() !== active.player.display_name.toLowerCase() ? <span className="truncate text-[10px] text-muted">({active.player.display_name})</span> : null}
                </p>
                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  {active.is_group ? <span className="shrink-0 text-[10px] text-muted">{active.participants.length + 1} members</span> : <><span className="shrink-0 text-[10px] text-muted">@{active.player.username}</span><PresenceIndicator status={getPresence(active.player.id)} activityLabel={getPresenceActivity(active.player.id)} animateSurfing /></>}
                  {activeGameInfo ? <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[10px] text-muted" title={`${activeGame?.is_main ? 'Main game' : 'Recently played'}: ${activeGameInfo.name}`}>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-soft" aria-hidden="true" />
                    <span className="truncate">{`${activeGame?.is_main ? 'Main game' : 'Last played'} · ${activeGameInfo.name}`}</span>
                  </span> : null}
                </div>
              </div>
              {active.muted_until && Date.parse(active.muted_until) > Date.now() ? <BellOff size={14} className="text-muted" aria-label="Conversation muted" /> : null}
              <button type="button" aria-label="Conversation settings" title="Conversation settings" aria-pressed={conversationPanel === 'settings'} onClick={() => setConversationPanel((panel) => panel === 'settings' ? 'profile' : 'settings')} className={`ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line text-muted transition hover:bg-white/5 hover:text-ink ${conversationPanel === 'settings' ? 'apx-settings-spin text-accent-soft' : ''} ${focusRing}`}><Settings size={15} /></button>
            </header>
            <div className="flex-1 overflow-y-auto p-1.5 sm:p-2">
              {showMessageHint ? <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-line/70 bg-white/[0.025] px-3 py-2 text-[11px] text-muted">
                <span><span className="text-ink">Quick tip:</span> double-click a message to ❤️ it, or press and hold for more reactions.</span>
                <button type="button" aria-label="Dismiss messaging tip" onClick={dismissMessageHint} className="shrink-0 rounded p-1 text-muted transition hover:text-ink"><X size={13} /></button>
              </div> : null}
              {loadingMessages ? <p className="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading message history…</p> : null}
              {!loadingMessages && messages.length === 0 ? <div className="grid min-h-48 place-items-center text-center"><div><MessageCircle className="mx-auto text-accent-soft" size={22} /><p className="mt-2 text-sm text-ink">Start the conversation</p><p className="mt-1 text-xs text-muted">{active.is_group ? 'Only the members of this group can access these messages.' : `Only you and @${active.player.username} can access these messages.`}</p></div></div> : null}
              {messages.map((message, index) => {
                const previous = messages[index - 1]
                const sameGroup = Boolean(previous
                  && previous.sender_id === message.sender_id
                  && Date.parse(message.created_at) - Date.parse(previous.created_at) < 5 * 60 * 1000)
                return <MessageBubble key={message.id} message={message} mine={message.sender_id === user?.id} selfAvatarUrl={profile?.avatar_url} selfDisplayName={profile?.display_name || profile?.username || 'You'} otherDisplayName={active.is_group ? message.sender.display_name : activeDisplayName} showGroupStart={!sameGroup} pinned={pinnedMessageIds.includes(message.id)} onPin={() => void togglePin(message)} onReply={() => { setReplyingTo(message); setEditing(null) }} onEdit={() => beginEdit(message)} onDelete={() => void removeMessage(message)} onReact={(emoji) => void react(message, emoji)} />
              })}
              {otherTyping ? <div className="flex items-end gap-2" aria-live="polite" aria-label={`${activeDisplayName} is typing`}>
                <Avatar initials={getInitials(active.is_group ? activeDisplayName : active.player.display_name)} avatarUrl={active.is_group ? null : active.player.avatar_url} size="sm" />
                <div className="flex items-center gap-1 rounded-xl border border-line bg-background px-3 py-2 text-xs text-muted">
                  <span>{activeDisplayName} is typing</span>
                  <span className="apx-typing-dots flex gap-0.5" aria-hidden="true"><i className="h-1 w-1 rounded-full bg-accent-soft" /><i className="h-1 w-1 rounded-full bg-accent-soft" /><i className="h-1 w-1 rounded-full bg-accent-soft" /></span>
                </div>
              </div> : null}
              <div ref={messagesEnd} />
            </div>
            <form className="border-t border-line p-3 sm:p-4" onSubmit={(event) => void submit(event)}>
              {replyingTo ? <div className="mb-2 flex items-center justify-between rounded-lg bg-white/[0.035] px-2.5 py-2 text-xs"><span className="truncate text-muted">Replying to {replyingTo.sender.display_name}: <span className="text-ink">{replyingTo.body || replyingTo.attachment_name || 'Attachment'}</span></span><button type="button" aria-label="Cancel reply" onClick={() => setReplyingTo(null)} className="ml-2 text-muted hover:text-ink"><X size={14} /></button></div> : null}
              {editing ? <div className="mb-2 flex items-center justify-between rounded-lg bg-white/[0.035] px-2.5 py-2 text-xs text-muted">Editing your message<button type="button" onClick={() => { setEditing(null); setDraft('') }} className="text-muted hover:text-ink">Cancel</button></div> : null}
              {file ? <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted"><span className="truncate">Attachment: {file.name}</span><button type="button" aria-label="Remove attachment" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = '' }}><X size={14} /></button></div> : null}
              <div className="flex items-end gap-2">
                <button type="button" aria-label="Attach an image, clip, or file" title="Attach image, clip, or file" disabled={Boolean(editing) || busy} onClick={() => fileInput.current?.click()} className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 ${focusRing}`}><Paperclip size={16} /></button>
                <input ref={fileInput} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf,text/plain,application/zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} aria-label="Choose attachment" />
                <textarea className={`${field} max-h-32 min-h-10 resize-y py-2`} value={draft} onChange={(event) => handleDraftChange(event.target.value)} placeholder={editing ? 'Edit your message' : 'Write a message'} aria-label="Message text" maxLength={10000} rows={1} onBlur={stopTyping} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
                <button type="submit" disabled={busy || (!draft.trim() && !file)} className={`${primaryButton} h-10 shrink-0 px-3`}>{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}<span className="sr-only">{editing ? 'Save edit' : 'Send message'}</span></button>
              </div>
              <p className="mt-1.5 pl-12 text-[10px] text-muted">Enter to send · Shift+Enter for a new line</p>
            </form>
          </> : <div className="grid flex-1 place-items-center p-6 text-center"><div><MessageCircle className="mx-auto text-accent-soft" size={25} /><p className="mt-3 text-sm font-medium text-ink">Your messages</p><p className="mt-1 max-w-xs text-xs leading-5 text-muted">Choose a conversation or search for one of your APX friends.</p></div></div>}
        </section>

        <aside aria-label={conversationPanel === 'profile' ? 'Player profile' : 'Conversation settings'} className={`${conversationPanel === 'settings' ? 'fixed inset-y-20 right-3 z-40 flex w-[min(88vw,300px)] shadow-2xl xl:static xl:w-auto xl:shadow-none' : 'hidden xl:flex'} min-h-0 min-w-0 flex-col overflow-hidden border-l border-line bg-card xl:bg-transparent`}>
          {active && conversationPanel === 'profile' ? <div key="player-profile" className="apx-page-enter min-h-0 flex-1 overflow-y-auto">
            {active.is_group ? <div className="p-4">
              <div className="grid h-16 w-16 place-items-center rounded-xl border border-line bg-accent-muted text-accent-soft"><Users size={24} /></div>
              <h2 className="mt-4 break-words text-sm font-semibold text-ink">{activeDisplayName}</h2>
              <p className="mt-1 text-[11px] text-muted">Group chat · {active.participants.length + 1} members</p>
              <div className="my-4 border-t border-line" />
              <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted">Members</p>
              <div className="space-y-1.5">{active.participants.map((participant) => <div key={participant.id} className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1">
                <Avatar initials={getInitials(participant.display_name)} avatarUrl={participant.avatar_url} size="sm" />
                <div className="min-w-0"><p className="truncate text-xs text-ink">{getDisplayName(participant.id, participant.display_name)}</p><p className="truncate text-[10px] text-muted">@{participant.username}</p></div>
              </div>)}</div>
            </div> : <>
            <div className="relative h-24 shrink-0">
              <div className="absolute inset-0 overflow-hidden">
                {active.player.banner_url
                  ? <img src={getBannerImageUrl(active.player.banner_url)} alt="" className="h-full w-full object-cover" />
                  : <DefaultProfileBanner className="h-full w-full" />}
              </div>
              <div className="absolute -bottom-4 left-3 rounded-full border-2 border-card">
                <Avatar initials={getInitials(active.player.display_name)} avatarUrl={active.player.avatar_url} size="md" apxFallback />
              </div>
            </div>
            <div className="min-w-0 px-3 pb-4 pt-7">
              <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <h2 className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-sm font-semibold text-ink">{activeDisplayName}</span>
                    {activeNickname && activeNickname.toLowerCase() !== active.player.display_name.toLowerCase() ? <span className="truncate text-[10px] font-normal text-muted">({active.player.display_name})</span> : null}
                  </h2>
                  <p className="truncate text-[11px] text-muted">@{active.player.username}</p>
                </div>
                <button type="button" aria-label="Edit friend nickname" title="Edit friend nickname" onClick={() => { setSettingsError(null); setNicknameDraft(active.nickname ?? ''); setNicknameEditing(true) }} className={`grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted transition hover:bg-white/5 hover:text-ink ${focusRing}`}><Pencil size={13} /></button>
              </div>
              {nicknameEditing ? <div className="mt-2 space-y-1.5">
                <label className="block text-[10px] text-muted" htmlFor="friend-nickname">Nickname · only you see this</label>
                <input id="friend-nickname" className={`${field} h-8 py-1 text-xs`} value={nicknameDraft} maxLength={32} placeholder="Enter a nickname" onChange={(event) => setNicknameDraft(event.target.value)} />
                <div className="flex gap-1.5"><button type="button" disabled={settingsBusy} onClick={() => void saveNickname()} className={`${primaryButton} h-7 px-2 text-[10px]`}>{settingsBusy ? <LoaderCircle size={12} className="animate-spin" /> : <Check size={12} />} Save</button><button type="button" onClick={() => setNicknameEditing(false)} className={`${secondaryButton} h-7 px-2 text-[10px]`}>Cancel</button></div>
                {settingsError ? <p role="alert" className="text-[10px] leading-4 text-rose-300">{settingsError}</p> : null}
              </div> : null}
              <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-4 text-muted">{active.player.bio?.trim() || 'No bio added yet.'}</p>
              <div className="my-3 border-t border-line" />
              <div className="space-y-2 text-[10px] text-muted">
                <p className="flex items-center gap-2"><CalendarDays size={12} className="shrink-0 text-accent-soft" /> APX member · {formatMonthYear(active.player.created_at)}</p>
                <p className="flex items-center gap-2"><Clock3 size={12} className="shrink-0 text-accent-soft" /> Friends · {active.friend_since ? formatDurationSince(active.friend_since) : 'date unavailable'}</p>
              </div>
              <div className="my-3 border-t border-line" />
              <section aria-label="Player status and game" className="rounded-lg border border-line bg-background/70 p-2">
                <div className="mb-2 flex items-center justify-between gap-2"><p className="text-[9px] font-medium uppercase tracking-wider text-muted">Status</p><PresenceIndicator status={getPresence(active.player.id)} activityLabel={getPresenceActivity(active.player.id)} animateSurfing /></div>
                {activeGame && activeGameInfo ? <div className="border-t border-line/70 pt-2">
                  <p className="mb-1.5 text-[9px] font-medium uppercase tracking-wider text-muted">{activeGame.is_main ? 'Main game' : 'Recently played'}</p>
                  <div className="flex items-center gap-2"><GameMark gameId={activeGame.game_id} size="sm" /><div className="min-w-0"><p className="truncate text-[11px] font-medium text-ink">{activeGameInfo.name}</p><p className="text-[10px] text-muted">{formatLastPlayed(activeGame.last_played_at)}</p></div></div>
                </div> : null}
              </section>
              <div className="my-3 border-t border-line" />
              <section aria-label="Sample mutual friends">
                <div className="mb-1 flex items-center gap-1.5"><Users size={12} className="text-accent-soft" /><p className="text-[10px] font-medium text-ink">Mutuals · sample</p></div>
                <div className="flex items-center gap-2" aria-label="Sample mutual players nova.line, riftwalker, and hex.ctrl">
                  <div className="flex -space-x-1.5"><span className="rounded-full border-2 border-card"><Avatar initials="NL" size="sm" /></span><span className="rounded-full border-2 border-card"><Avatar initials="RW" size="sm" /></span><span className="rounded-full border-2 border-card"><Avatar initials="HC" size="sm" /></span></div>
                </div>
              </section>
              <div className="my-3 border-t border-line" />
              <section aria-label="Sample shared communities">
                <p className="mb-1 text-[10px] font-medium text-ink">Shared communities · sample</p>
                <div className="flex flex-wrap gap-1"><span className="rounded-full border border-line px-2 py-1 text-[9px] text-muted">Siege Scrims</span><span className="rounded-full border border-line px-2 py-1 text-[9px] text-muted">APX Night Squad</span></div>
              </section>
            </div>
            </>}
          </div> : active ? <div key="conversation-settings" className="apx-page-enter flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line px-3 py-3"><button type="button" aria-label="Back to player profile" onClick={() => setConversationPanel('profile')} className="rounded p-1 text-muted hover:text-ink"><ArrowLeft size={14} /></button><h2 className="text-xs font-semibold text-ink">Chat settings</h2></div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <section className="rounded-lg border border-line bg-background/60 p-2.5">
                <div className="flex items-center gap-2"><BellOff size={14} className="text-accent-soft" /><p className="text-xs font-medium text-ink">Mute notifications</p></div>
                <p className="mt-1 text-[10px] leading-4 text-muted">{active.muted_until && Date.parse(active.muted_until) > Date.now() ? `Muted until ${formatTimestamp(active.muted_until)}.` : 'Notifications are on for this chat.'}</p>
                <div className="mt-2 flex flex-wrap gap-1"><button type="button" disabled={settingsBusy} onClick={() => void muteConversation(1)} className="rounded-md border border-line px-2 py-1 text-[10px] text-muted hover:text-ink disabled:opacity-50">1 hour</button><button type="button" disabled={settingsBusy} onClick={() => void muteConversation(8)} className="rounded-md border border-line px-2 py-1 text-[10px] text-muted hover:text-ink disabled:opacity-50">8 hours</button><button type="button" disabled={settingsBusy} onClick={() => void muteConversation(24)} className="rounded-md border border-line px-2 py-1 text-[10px] text-muted hover:text-ink disabled:opacity-50">24 hours</button>{active.muted_until && Date.parse(active.muted_until) > Date.now() ? <button type="button" disabled={settingsBusy} onClick={() => void muteConversation(null)} className="rounded-md border border-line px-2 py-1 text-[10px] text-accent-soft hover:text-ink disabled:opacity-50">Unmute</button> : null}</div>
              </section>
              <div role="tablist" aria-label="Conversation content" className="mt-4 grid grid-cols-4 border-b border-line">
                {([
                  ['pinned', 'Pinned', Pin], ['links', 'Links', Link2], ['photos', 'Photos', Image], ['files', 'Files', FileText],
                ] as const).map(([tabId, label, Icon]) => <button key={tabId} type="button" role="tab" aria-selected={settingsTab === tabId} onClick={() => setSettingsTab(tabId)} className={`flex flex-col items-center gap-1 border-b-2 px-1 pb-2 pt-1 text-[9px] transition ${settingsTab === tabId ? 'border-accent text-accent-soft' : 'border-transparent text-muted hover:text-ink'}`}><Icon size={13} />{label}</button>)}
              </div>
              <div role="tabpanel" className="pt-2">
                {settingsTab === 'pinned' ? <div className="space-y-1.5">
                  {messages.filter((message) => pinnedMessageIds.includes(message.id)).map((message) => <button key={message.id} type="button" onClick={() => setJumpToMessageId(message.id)} className="block w-full rounded-md px-2 py-2 text-left text-[10px] leading-4 text-muted hover:bg-white/5"><span className="line-clamp-2 text-ink">{message.body || message.attachment_name || 'Attachment'}</span><span className="mt-0.5 block">{formatTimestamp(message.created_at)}</span></button>)}
                  {pinnedMessageIds.length === 0 ? <p className="px-2 py-3 text-[10px] text-muted">Pinned messages will appear here.</p> : null}
                  {pinnedMessageIds.some((id) => !messages.some((message) => message.id === id)) ? <p className="px-2 py-1 text-[9px] leading-4 text-muted">Some older pinned messages are outside the currently loaded history.</p> : null}
                </div> : null}
                {settingsTab === 'links' ? <div className="space-y-1">{messages.flatMap((message) => (message.body.match(/https?:\/\/[^\s<>()]+/g) ?? []).map((url) => ({ message, url }))).map(({ message, url }, index) => <a key={`${message.id}-${index}`} href={url} target="_blank" rel="noreferrer" className="block truncate rounded-md px-2 py-2 text-[10px] text-accent-soft hover:bg-white/5">{url}<span className="mt-0.5 block text-[9px] text-muted">{formatTimestamp(message.created_at)}</span></a>)}{!messages.some((message) => /https?:\/\/[^\s<>()]+/.test(message.body)) ? <p className="px-2 py-3 text-[10px] text-muted">No links in recent messages.</p> : null}</div> : null}
                {settingsTab === 'photos' || settingsTab === 'files' ? <div className="space-y-1">{messages.filter((message) => message.attachment_path && (settingsTab === 'photos' ? message.attachment_mime?.startsWith('image/') : !message.attachment_mime?.startsWith('image/'))).map((message) => <button key={message.id} type="button" onClick={() => void openPanelAttachment(message)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-white/5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-white/[0.04] text-accent-soft">{message.attachment_mime?.startsWith('image/') ? <Image size={14} /> : <FileText size={14} />}</span><span className="min-w-0"><span className="block truncate text-[10px] text-ink">{message.attachment_name}</span><span className="block text-[9px] text-muted">{formatTimestamp(message.created_at)} · {formatFileSize(message.attachment_size ?? 0)}</span></span></button>)}{!messages.some((message) => message.attachment_path && (settingsTab === 'photos' ? message.attachment_mime?.startsWith('image/') : !message.attachment_mime?.startsWith('image/'))) ? <p className="px-2 py-3 text-[10px] text-muted">No {settingsTab} in recent messages.</p> : null}</div> : null}
              </div>
              {settingsError ? <p role="alert" className="mt-2 text-[10px] leading-4 text-rose-300">{settingsError}</p> : null}
            </div>
          </div> : <div className="grid flex-1 place-items-center px-4 text-center"><p className="text-xs leading-5 text-muted">Choose a conversation to view their profile.</p></div>}
        </aside>
      </div>
      {draftModalOpen ? <div className="fixed inset-0 z-[80] grid place-items-center bg-black/65 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setDraftModalOpen(false) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="new-chat-title" className="w-full max-w-md overflow-hidden rounded-xl border border-line bg-card shadow-2xl" onKeyDown={(event) => { if (event.key === 'Escape') setDraftModalOpen(false) }}>
          <header className="flex items-start justify-between border-b border-line px-5 py-4">
            <div><h2 id="new-chat-title" className="text-base font-semibold text-ink">New chat</h2><p className="mt-1 text-xs text-muted">Choose one friend for a direct chat or several for a group.</p></div>
            <button type="button" aria-label="Close new chat" onClick={() => setDraftModalOpen(false)} className={`grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-white/5 hover:text-ink ${focusRing}`}><X size={16} /></button>
          </header>
          <div className="p-4">
            <input autoFocus className={`${field} h-10`} value={draftQuery} onChange={(event) => setDraftQuery(event.target.value)} placeholder="Search friends" aria-label="Search friends" />
            <p className="mb-2 mt-3 text-[10px] font-medium uppercase tracking-wider text-muted">Friends without an existing chat</p>
            <div className="max-h-72 min-h-24 space-y-1 overflow-y-auto">
              {draftableFriends.map((friend) => {
                const selected = draftSelectedIds.includes(friend.id)
                return <button key={friend.id} type="button" aria-pressed={selected} onClick={() => setDraftSelectedIds((current) => selected ? current.filter((id) => id !== friend.id) : [...current, friend.id])} className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${selected ? 'border-accent/60 bg-accent-muted' : 'border-transparent hover:bg-white/[0.04]'} ${focusRing}`}>
                  <Avatar initials={getInitials(getDisplayName(friend.id, friend.display_name))} avatarUrl={friend.avatar_url} size="sm" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{getDisplayName(friend.id, friend.display_name)}</span><span className="block truncate text-[11px] text-muted">@{friend.username}</span></span>
                  <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${selected ? 'border-accent bg-accent text-white' : 'border-line text-transparent'}`}><Check size={13} /></span>
                </button>
              })}
              {draftableFriends.length === 0 ? <p className="px-3 py-8 text-center text-xs text-muted">{friends.length === 0 ? 'You do not have any APX friends yet.' : 'No friends without an existing chat match that search.'}</p> : null}
            </div>
          </div>
          <footer className="flex items-center justify-between border-t border-line px-5 py-3">
            <span className="text-xs text-muted">{draftSelectedIds.length} selected</span>
            <div className="flex gap-2"><button type="button" onClick={() => setDraftModalOpen(false)} className={`${secondaryButton} h-9 px-3 text-xs`}>Cancel</button><button type="button" disabled={!draftSelectedIds.length || busy} onClick={() => void createDraftConversation()} className={`${primaryButton} h-9 px-3 text-xs disabled:opacity-45`}>{busy ? <LoaderCircle size={13} className="animate-spin" /> : draftSelectedIds.length > 1 ? <Users size={13} /> : <MessageCircle size={13} />}{draftSelectedIds.length > 1 ? 'Create group' : 'Start chat'}</button></div>
          </footer>
        </section>
      </div> : null}
    </div>
  )
}

function MessageBubble({ message, mine, showGroupStart, selfAvatarUrl, selfDisplayName, otherDisplayName, pinned, onPin, onReply, onEdit, onDelete, onReact }: {
  message: DirectMessage
  mine: boolean
  showGroupStart: boolean
  selfAvatarUrl?: string | null
  selfDisplayName: string
  otherDisplayName: string
  pinned: boolean
  onPin: () => void
  onReply: () => void
  onEdit: () => void
  onDelete: () => void
  onReact: (emoji: string) => void
}) {
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [openingAttachment, setOpeningAttachment] = useState(false)
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false)
  const [viewReactionsOpen, setViewReactionsOpen] = useState(false)
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const pressTimer = useRef<number | null>(null)
  const actionMenu = useRef<HTMLDivElement>(null)
  const deleted = Boolean(message.deleted_at)

  useEffect(() => {
    if (!actionMenuOpen) return
    function closeOnOutsideClick(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !actionMenu.current?.contains(event.target)) setActionMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [actionMenuOpen])

  function cancelLongPress() {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current)
    pressTimer.current = null
  }

  function startLongPress(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    cancelLongPress()
    pressTimer.current = window.setTimeout(() => setReactionPickerOpen(true), 550)
  }

  async function copyMessage() {
    if (!message.body) return
    try {
      await navigator.clipboard.writeText(message.body)
      setCopyError(null)
      setActionMenuOpen(false)
    } catch {
      setCopyError('Clipboard access is unavailable. Select the message text and copy it instead.')
    }
  }

  async function openAttachment() {
    if (!message.attachment_path || attachmentUrl || openingAttachment) return
    setOpeningAttachment(true)
    setAttachmentError(null)
    try { setAttachmentUrl(await createAttachmentUrl(message.attachment_path)) }
    catch (cause) { setAttachmentError(cause instanceof Error ? cause.message : 'Attachment could not be opened.') }
    finally { setOpeningAttachment(false) }
  }

  return (
    <div
      id={`apx-message-${message.id}`}
      className={`group relative flex w-full items-start rounded-lg px-2 transition-colors hover:bg-white/[0.045] ${showGroupStart ? 'py-1' : 'py-0.5'} ${mine ? 'flex-row-reverse' : ''}`}
      onPointerDown={startLongPress}
      onPointerUp={cancelLongPress}
      onPointerLeave={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onContextMenu={(event) => { event.preventDefault(); setReactionPickerOpen(true) }}
      onDoubleClick={(event) => {
        if (event.target instanceof HTMLElement && event.target.closest('button,a,video')) return
        if (!deleted) onReact('❤️')
      }}
    >
      {showGroupStart
        ? <Avatar initials={getInitials(mine ? selfDisplayName : message.sender.display_name)} avatarUrl={mine ? selfAvatarUrl : message.sender.avatar_url} size="sm" />
        : <span aria-hidden="true" className="h-8 w-8 shrink-0" />}
      <div className={`min-w-0 max-w-[92%] flex-1 px-2 py-0.5 ${mine ? 'text-right' : ''}`}>
        {showGroupStart || (message.edited_at && !deleted) ? <div className={`flex items-start justify-between gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
          <p className={`min-w-0 truncate text-[10px] ${mine ? 'text-accent-soft' : 'text-muted'}`}>{showGroupStart ? `${mine ? 'You' : otherDisplayName} · ${formatTimestamp(message.created_at)}` : ''}{message.edited_at && !deleted ? ' · edited' : ''}</p>
        </div> : null}
        {message.reply_to_id ? <div className="mt-1 border-l-2 border-accent/60 pl-2 text-left text-[10px] text-muted">Reply: {message.reply_to_body ?? 'Message removed'}</div> : null}
        {deleted ? <p className={`mt-1 text-xs italic text-muted ${mine ? 'text-right' : ''}`}>Message removed</p> : message.body ? <p className={`mt-1 whitespace-pre-wrap break-words text-left text-sm leading-5 text-ink ${mine ? 'sm:text-right' : ''}`}>{message.body}</p> : null}
        {!deleted && message.attachment_path ? <div className={`mt-2 ${mine ? 'text-left sm:text-right' : ''}`}>
          {!attachmentUrl ? <button type="button" onClick={() => void openAttachment()} className={`inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-xs text-ink hover:bg-white/5 ${focusRing}`}>
            {openingAttachment ? <LoaderCircle size={14} className="animate-spin" /> : message.attachment_mime?.startsWith('image/') ? <Image size={14} /> : message.attachment_mime?.startsWith('video/') ? <Video size={14} /> : <FileText size={14} />}{openingAttachment ? 'Opening…' : message.attachment_name} · {formatFileSize(message.attachment_size ?? 0)}
          </button> : message.attachment_mime?.startsWith('image/') ? <a href={attachmentUrl} target="_blank" rel="noreferrer"><img src={attachmentUrl} alt={message.attachment_name ?? 'Message attachment'} className="max-h-64 max-w-full rounded-lg object-contain" /></a> : message.attachment_mime?.startsWith('video/') ? <video src={attachmentUrl} controls className="max-h-64 max-w-full rounded-lg" /> : <a href={attachmentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs text-accent-soft underline"><FileText size={14} />{message.attachment_name}</a>}
          {attachmentError ? <p role="alert" className="mt-1 text-[10px] text-rose-300">{attachmentError}</p> : null}
        </div> : null}
        {!deleted && message.reactions.length ? <div className={`mt-1.5 flex flex-wrap gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
          {message.reactions.map((reaction) => <button key={reaction.emoji} type="button" aria-label={`${reaction.emoji}, ${reaction.count} reactions`} aria-pressed={reaction.mine} onPointerDown={(event) => event.stopPropagation()} onClick={() => onReact(reaction.emoji)} className={`rounded-full border px-1.5 py-0.5 text-[10px] transition ${reaction.mine ? 'border-accent/50 bg-accent-muted text-ink' : 'border-line bg-card text-muted hover:text-ink'}`}>{reaction.emoji} {reaction.count}</button>)}
        </div> : null}
      </div>
      {!deleted ? <div ref={actionMenu} className={`absolute top-1 z-10 ${mine ? 'left-2' : 'right-2'}`} onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" aria-label="Message actions" title="Message actions" aria-expanded={actionMenuOpen} onPointerDown={(event) => event.stopPropagation()} onClick={() => setActionMenuOpen((open) => !open)} className={`rounded-md border border-line bg-card/95 p-1.5 text-muted shadow-sm transition hover:text-ink ${actionMenuOpen ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'}`}><Ellipsis size={15} /></button>
        {actionMenuOpen ? <div role="menu" className={`absolute top-full mt-1 w-56 rounded-lg border border-line bg-card p-1.5 shadow-xl ${mine ? 'left-0' : 'right-0'}`}>
          {!mine ? <>
            <button type="button" role="menuitem" onClick={() => { setActionMenuOpen(false); setReactionPickerOpen(true) }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Smile size={14} /> Add Reaction <ChevronRight size={13} className="ml-auto text-muted" /></button>
            <button type="button" role="menuitem" aria-expanded={viewReactionsOpen} onClick={() => setViewReactionsOpen((open) => !open)} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Eye size={14} /> View Reactions <ChevronRight size={13} className={`ml-auto text-muted transition-transform ${viewReactionsOpen ? 'rotate-90' : ''}`} /></button>
            {viewReactionsOpen ? <div className="mx-2 mb-1 rounded-md bg-white/[0.035] px-2.5 py-2 text-[11px] text-muted">
              {message.reactions.length ? <div className="flex flex-wrap gap-x-3 gap-y-1">{message.reactions.map((reaction) => <span key={reaction.emoji}>{reaction.emoji} {reaction.count}{reaction.mine ? ' · You' : ''}</span>)}</div> : <p>No reactions yet.</p>}
            </div> : null}
            <div className="my-1 border-t border-line" />
          </> : null}
          {message.body ? <button type="button" role="menuitem" onClick={() => void copyMessage()} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Clipboard size={13} /> Copy text</button> : null}
          <button type="button" role="menuitem" onClick={() => { setActionMenuOpen(false); onReply() }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Reply size={13} /> Reply</button>
          <button type="button" role="menuitem" onClick={() => { setActionMenuOpen(false); onPin() }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Pin size={13} /> {pinned ? 'Unpin message' : 'Pin message'}</button>
          {mine && message.body ? <button type="button" role="menuitem" onClick={() => { setActionMenuOpen(false); onEdit() }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-ink hover:bg-white/5"><Pencil size={13} /> Edit message</button> : null}
          {mine ? <button type="button" role="menuitem" onClick={() => { setActionMenuOpen(false); onDelete() }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-rose-300 hover:bg-rose-400/10"><Trash2 size={13} /> Unsend for everyone</button> : null}
          {copyError ? <p role="alert" className="px-2.5 py-1.5 text-[10px] leading-4 text-rose-300">{copyError}</p> : null}
        </div> : null}
      </div> : null}
      {reactionPickerOpen && !deleted ? <div className={`absolute top-full z-20 mt-1 flex items-center gap-1 rounded-lg border border-line bg-card p-1.5 shadow-xl ${mine ? 'right-3' : 'left-12'}`} onPointerDown={(event) => event.stopPropagation()}>
        {MESSAGE_REACTIONS.map((emoji) => <button key={emoji} type="button" aria-label={`React ${emoji}`} onClick={() => { onReact(emoji); setReactionPickerOpen(false) }} className="grid h-8 w-8 place-items-center rounded-md text-base transition hover:bg-white/10">{emoji}</button>)}
        <button type="button" aria-label="Close reactions" onClick={() => setReactionPickerOpen(false)} className="ml-0.5 grid h-8 w-7 place-items-center rounded-md text-muted hover:bg-white/10 hover:text-ink"><X size={13} /></button>
      </div> : null}
    </div>
  )
}

function formatTimestamp(value: string) {
  const date = new Date(value)
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
}

function formatMonthYear(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'date unavailable' : new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(date)
}

function formatDurationSince(value: string) {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return 'date unavailable'
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
  if (days < 1) return 'today'
  if (days < 30) return `${days}d`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo`
  const years = Math.floor(months / 12)
  const remainingMonths = months % 12
  return remainingMonths ? `${years}y ${remainingMonths}mo` : `${years}y`
}

function formatFileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB` : `${Math.ceil(bytes / 1024)} KiB`
}
