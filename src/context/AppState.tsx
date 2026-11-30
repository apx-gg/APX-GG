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
import { demoUser, friends, posts as seedPosts } from '../data/library.ts'
import { useAuth } from './AuthContext.tsx'
import { installNotificationSoundUnlock } from '../lib/notificationSound.ts'
import type {
  AnalysisPreset,
  AppNotification,
  Comment,
  Friend,
  GameId,
  Post,
} from '../types/index.ts'

type AppStateValue = {
  selectedGameId: GameId
  selectGame: (id: GameId) => void
  posts: Post[]
  likedPostIds: string[]
  toggleLike: (postId: string) => void
  addComment: (postId: string, body: string) => void
  addPost: (caption: string, gameId: GameId) => void
  feedbackNotes: Record<string, string>
  sendFeedback: (postId: string, note: string) => void
  savedIds: string[]
  toggleSaved: (id: string) => void
  analysisOpen: boolean
  analysisPreset: AnalysisPreset | null
  openAnalysis: (preset?: AnalysisPreset) => void
  closeAnalysis: () => void
  reportId: string | null
  reportsOpened: number
  openReport: (id: string) => void
  closeReport: () => void
  notifications: AppNotification[]
  readNotificationIds: string[]
  markNotificationRead: (id: string) => void
  markAllNotificationsRead: (ids?: string[]) => void
  notificationsEnabled: boolean
  setNotificationsEnabled: (enabled: boolean) => void
  notificationSoundEnabled: boolean
  setNotificationSoundEnabled: (enabled: boolean) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  joinedCommunityIds: string[]
  toggleCommunity: (id: string) => void
  notice: string | null
  pushNotice: (message: string) => void
  notificationNotice: { message: string; preview?: string; href?: string } | null
  pushNotificationNotice: (message: string, preview?: string, href?: string) => void
  dismissNotificationNotice: () => void
  sessionCommentCount: number
}

const AppStateContext = createContext<AppStateValue | null>(null)
const notifications: AppNotification[] = []

function clonePosts(source: Post[]): Post[] {
  return source.map((post) => ({ ...post, comments: post.comments.map((comment) => ({ ...comment })) }))
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const signedInUsername = profile?.username ?? demoUser.username
  const [selectedGameId, setSelectedGameId] = useState<GameId>('siege')
  const [posts, setPosts] = useState<Post[]>(() => clonePosts(seedPosts))
  const [likedPostIds, setLikedPostIds] = useState<string[]>([])
  const [feedbackNotes, setFeedbackNotes] = useState<Record<string, string>>({})
  const [savedIds, setSavedIds] = useState<string[]>(['analysis:analysis-siege-garage'])
  const [analysisOpen, setAnalysisOpen] = useState(false)
  const [analysisPreset, setAnalysisPreset] = useState<AnalysisPreset | null>(null)
  const [reportId, setReportId] = useState<string | null>(null)
  const [reportsOpened, setReportsOpened] = useState(0)
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([])
  const [notificationsEnabled, setNotificationsEnabled] = useState(true)
  const [notificationSoundEnabled, setNotificationSoundState] = useState(() => {
    try {
      return typeof window === 'undefined' || window.localStorage.getItem('apx-notification-sound') !== 'false'
    } catch {
      return true
    }
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [joinedCommunityIds, setJoinedCommunityIds] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [notificationNotice, setNotificationNotice] = useState<{ message: string; preview?: string; href?: string } | null>(null)
  const [sessionCommentCount, setSessionCommentCount] = useState(0)
  const noticeTimer = useRef<number | null>(null)
  const notificationNoticeTimer = useRef<number | null>(null)

  useEffect(() => installNotificationSoundUnlock(), [])

  const setNotificationSoundEnabled = useCallback((enabled: boolean) => {
    setNotificationSoundState(enabled)
    try {
      window.localStorage.setItem('apx-notification-sound', String(enabled))
    } catch {
      // The setting remains active for this session if browser storage is blocked.
    }
  }, [])

  const pushNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3400)
  }, [])

  const pushNotificationNotice = useCallback((message: string, preview?: string, href?: string) => {
    setNotificationNotice({ message, preview, href })
    if (notificationNoticeTimer.current !== null) window.clearTimeout(notificationNoticeTimer.current)
    notificationNoticeTimer.current = window.setTimeout(() => setNotificationNotice(null), 5000)
  }, [])

  const dismissNotificationNotice = useCallback(() => {
    setNotificationNotice(null)
    if (notificationNoticeTimer.current !== null) window.clearTimeout(notificationNoticeTimer.current)
  }, [])

  const selectGame = useCallback((id: GameId) => setSelectedGameId(id), [])

  const toggleLike = useCallback((postId: string) => {
    setLikedPostIds((current) =>
      current.includes(postId) ? current.filter((id) => id !== postId) : [...current, postId],
    )
  }, [])

  const addComment = useCallback((postId: string, body: string) => {
    const trimmed = body.trim()
    if (!trimmed) return
    const comment: Comment = {
      id: crypto.randomUUID(),
      author: signedInUsername,
      avatarUrl: profile?.avatar_url,
      body: trimmed,
      sessionOnly: true,
    }
    setPosts((current) =>
      current.map((post) =>
        post.id === postId ? { ...post, comments: [...post.comments, comment] } : post,
      ),
    )
    setSessionCommentCount((count) => count + 1)
  }, [profile?.avatar_url, signedInUsername])

  const addPost = useCallback((caption: string, gameId: GameId) => {
    const trimmed = caption.trim()
    if (!trimmed) return
    const post: Post = {
      id: crypto.randomUUID(),
      username: signedInUsername,
      avatarUrl: profile?.avatar_url,
      gameId,
      caption: trimmed,
      clipLabel: 'No clip attached',
      likes: 0,
      comments: [],
      sessionOnly: true,
    }
    setPosts((current) => [post, ...current])
    pushNotice('Post saved in this session only. APX Social is not connected.')
  }, [profile?.avatar_url, pushNotice, signedInUsername])

  const sendFeedback = useCallback((postId: string, note: string) => {
    const trimmed = note.trim()
    if (!trimmed) return
    setFeedbackNotes((current) => ({ ...current, [postId]: trimmed }))
    pushNotice('Feedback saved in this session. It is not sent to anyone yet.')
  }, [pushNotice])

  const toggleSaved = useCallback((id: string) => {
    setSavedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }, [])

  const openAnalysis = useCallback((preset?: AnalysisPreset) => {
    setAnalysisPreset(preset ?? null)
    setAnalysisOpen(true)
  }, [])

  const closeAnalysis = useCallback(() => setAnalysisOpen(false), [])

  const openReport = useCallback((id: string) => {
    setReportId(id)
    setReportsOpened((count) => count + 1)
  }, [])

  const closeReport = useCallback(() => setReportId(null), [])

  const markNotificationRead = useCallback((id: string) => {
    setReadNotificationIds((current) => (current.includes(id) ? current : [...current, id]))
  }, [])

  const markAllNotificationsRead = useCallback((ids?: string[]) => {
    setReadNotificationIds((current) => [...new Set([...current, ...(ids ?? notifications.map((item) => item.id))])])
  }, [])

  const toggleCommunity = useCallback((id: string) => {
    setJoinedCommunityIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }, [])

  const value = useMemo<AppStateValue>(
    () => ({
      selectedGameId,
      selectGame,
      posts,
      likedPostIds,
      toggleLike,
      addComment,
      addPost,
      feedbackNotes,
      sendFeedback,
      savedIds,
      toggleSaved,
      analysisOpen,
      analysisPreset,
      openAnalysis,
      closeAnalysis,
      reportId,
      reportsOpened,
      openReport,
      closeReport,
      notifications,
      readNotificationIds,
      markNotificationRead,
      markAllNotificationsRead,
      notificationsEnabled,
      setNotificationsEnabled,
      notificationSoundEnabled,
      setNotificationSoundEnabled,
      sidebarOpen,
      setSidebarOpen,
      joinedCommunityIds,
      toggleCommunity,
      notice,
      pushNotice,
      notificationNotice,
      pushNotificationNotice,
      dismissNotificationNotice,
      sessionCommentCount,
    }),
    [
      selectedGameId,
      selectGame,
      posts,
      likedPostIds,
      toggleLike,
      addComment,
      addPost,
      feedbackNotes,
      sendFeedback,
      savedIds,
      toggleSaved,
      analysisOpen,
      analysisPreset,
      openAnalysis,
      closeAnalysis,
      reportId,
      reportsOpened,
      openReport,
      closeReport,
      readNotificationIds,
      markNotificationRead,
      markAllNotificationsRead,
      notificationsEnabled,
      notificationSoundEnabled,
      setNotificationSoundEnabled,
      sidebarOpen,
      joinedCommunityIds,
      toggleCommunity,
      notice,
      pushNotice,
      notificationNotice,
      pushNotificationNotice,
      dismissNotificationNotice,
      sessionCommentCount,
    ],
  )

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useAppState(): AppStateValue {
  const value = useContext(AppStateContext)
  if (!value) throw new Error('useAppState must be used inside AppStateProvider')
  return value
}

export function friendById(id: string): Friend | undefined {
  return friends.find((friend) => friend.id === id)
}
