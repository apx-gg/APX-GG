import {
  Bookmark,
  Clapperboard,
  Compass,
  History,
  Home,
  MessageSquare,
  Newspaper,
  ScanSearch,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { NavSection } from '../types/index.ts'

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
  { label: 'Gameplay Analysis', to: '/analysis', icon: ScanSearch, section: 'Main' },
  { label: 'APX Social', to: '/social', icon: Users, section: 'Main' },
  { label: 'APX Intel', to: '/intel', icon: Newspaper, section: 'Main' },
  { label: 'My Clips', to: '/clips', icon: Clapperboard, section: 'Library' },
  { label: 'Analysis History', to: '/history', icon: History, section: 'Library' },
  { label: 'Saved Content', to: '/saved', icon: Bookmark, section: 'Library' },
  { label: 'Friends', to: '/friends', icon: UserRound, section: 'Community' },
  { label: 'Messages', to: '/messages', icon: MessageSquare, section: 'Community' },
  { label: 'Communities', to: '/communities', icon: Compass, section: 'Community' },
]

export const navSections: NavSection[] = ['Main', 'Library', 'Community']
