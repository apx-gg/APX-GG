import {
  Bookmark,
  Clapperboard,
  Compass,
  Video,
  History,
  Cpu,
  Home,
  MessageSquare,
  Newspaper,
  ShoppingBag,
  Trophy,
  TrendingUp,
  ScanSearch,
  Sparkles,
  Map,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import type { NavSection } from '../types/index.ts'
import { desktopBridge } from '../platform/desktop.ts'

export type NavEntry = {
  label: string
  to: string
  icon: LucideIcon
  section: NavSection
  end?: boolean
}

export const navigation: NavEntry[] = [
  { label: 'Home', to: '/', icon: Home, section: 'Main', end: true },
  { label: "What's New", to: '/whats-new', icon: Sparkles, section: 'Main' },
  { label: 'Roadmap', to: '/roadmap', icon: Map, section: 'Main' },
  { label: 'Friends', to: '/friends', icon: UserRound, section: 'Social' },
  { label: 'Messages', to: '/messages', icon: MessageSquare, section: 'Social' },
  { label: 'Communities', to: '/communities', icon: Compass, section: 'Social' },
  { label: 'Teams', to: '/teams', icon: UsersRound, section: 'Social' },
  { label: 'Gameplay Analysis', to: '/analysis', icon: ScanSearch, section: 'Performance' },
  ...desktopBridge.isAvailable ? [{ label: 'Studio', to: '/studio', icon: Clapperboard, section: 'Performance' as const }] : [],
  ...desktopBridge.isAvailable ? [{ label: 'My Rig', to: '/my-rig', icon: Cpu, section: 'Performance' as const }] : [],
  { label: 'My Clips', to: '/clips', icon: Video, section: 'Performance' },
  { label: 'Analysis History', to: '/history', icon: History, section: 'Performance' },
  { label: 'Game Library', to: '/library', icon: Bookmark, section: 'Discover' },
  { label: 'APX Intel', to: '/intel', icon: Newspaper, section: 'Discover' },
  { label: 'Store', to: '/store', icon: ShoppingBag, section: 'Discover' },
  { label: 'Progression', to: '/progression', icon: TrendingUp, section: 'Discover' },
  { label: 'Awards', to: '/awards', icon: Trophy, section: 'Discover' },
  { label: 'Saved Content', to: '/saved', icon: Bookmark, section: 'Discover' },
]

export const navSections: NavSection[] = ['Main', 'Social', 'Performance', 'Discover']
