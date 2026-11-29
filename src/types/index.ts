export type GameId = 'siege' | 'valorant' | 'cs2' | 'apex'

export type Game = {
  id: GameId
  name: string
  shortName: string
  genre: string
  accent: string
  blurb: string
}

export type SampleClip = {
  id: string
  gameId: GameId
  title: string
  duration: string
  situation: string
  whatHappened: string
  whyItHappened: string
  whatToPractice: string
}

export type AnalysisRecord = {
  id: string
  gameId: GameId
  clipId: string
  dateLabel: string
  title: string
  category: string
  insight: string
}

export type Comment = {
  id: string
  author: string
  body: string
  avatarUrl?: string | null
  sessionOnly?: boolean
}

export type Post = {
  id: string
  username: string
  avatarUrl?: string | null
  gameId: GameId
  caption: string
  clipLabel: string
  likes: number
  comments: Comment[]
  sessionOnly?: boolean
}

export type FriendStatus = 'online' | 'offline' | 'recent'

export type Friend = {
  id: string
  username: string
  initials: string
  avatarUrl?: string | null
  status: FriendStatus
  detail: string
}

export type AppNotification = {
  id: string
  title: string
  body: string
  timeLabel: string
  href: string
}

export type IntelBrief = {
  id: string
  gameId: GameId
  title: string
  sourceLabel: string
  summary: string
}

export type CommunityGroup = {
  id: string
  name: string
  gameId: GameId
  membersLabel: string
  description: string
}

export type ChatMessage = {
  id: string
  author: string
  avatarUrl?: string | null
  body: string
  timeLabel: string
  mine?: boolean
  sessionOnly?: boolean
}

export type ChatThread = {
  id: string
  username: string
  initials: string
  avatarUrl?: string | null
  messages: ChatMessage[]
}

export type DemoUser = {
  name: string
  username: string
  initials: string
  title: string
}

export type AnalysisPreset = {
  gameId?: GameId
  clipId?: string
}

export type NavSection = 'Main' | 'Library' | 'Community'
