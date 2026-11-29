import type {
  AnalysisRecord,
  AppNotification,
  ChatThread,
  CommunityGroup,
  DemoUser,
  Friend,
  Game,
  GameId,
  IntelBrief,
  Post,
  SampleClip,
} from '../types/index.ts'

/**
 * Hand-written demonstration library.
 * Replace this module with Supabase reads later. Do not treat it as user data.
 */

export const demoUser: DemoUser = {
  name: 'Kai Mercer',
  username: 'kai.mercer',
  initials: 'KM',
  title: 'Demonstration profile',
}

export const games: Game[] = [
  {
    id: 'siege',
    name: 'Rainbow Six Siege',
    shortName: 'Siege',
    genre: 'Tactical',
    accent: '#C4A574',
    blurb: 'Site executes, trades, and information.',
  },
  {
    id: 'valorant',
    name: 'Valorant',
    shortName: 'Valorant',
    genre: 'Tactical',
    accent: '#E26D73',
    blurb: 'Duels, utility, and spacing.',
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    shortName: 'CS2',
    genre: 'Tactical',
    accent: '#D7A15A',
    blurb: 'Utility timing and openings.',
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    shortName: 'Apex',
    genre: 'Battle royale',
    accent: '#D06A4F',
    blurb: 'Fights, third parties, and resets.',
  },
]

export const clips: SampleClip[] = [
  {
    id: 'clip-siege-garage',
    gameId: 'siege',
    title: 'Sample · Clubhouse garage retake',
    duration: '0:18',
    situation: '4v3 retake, no drone information',
    whatHappened: 'The swing into garage started before anyone knew who held the default angle.',
    whyItHappened: 'The entry skipped the information step and took a wide path into a pre-aimed pixel.',
    whatToPractice: 'Hold the tighter angle until a teammate has the crossfire, then swing together.',
  },
  {
    id: 'clip-siege-oregon',
    gameId: 'siege',
    title: 'Sample · Oregon stairs trade',
    duration: '0:14',
    situation: 'Refrag one second late',
    whatHappened: 'The first knock was clean. The trade arrived after the second player had reset.',
    whyItHappened: 'The refragger left the angle to chase instead of holding the same line.',
    whatToPractice: 'Stay on the trade angle until the knock is confirmed, then take the space.',
  },
  {
    id: 'clip-valorant-ascent',
    gameId: 'valorant',
    title: 'Sample · Ascent A main duel',
    duration: '0:11',
    situation: 'First contact on the main angle',
    whatHappened: 'The duel was lost on the first bullet because the crosshair started at chest height.',
    whyItHappened: 'The pre-aim sat below the common head line for that corner.',
    whatToPractice: 'Place the crosshair on the head line before the peek, then strafe out.',
  },
  {
    id: 'clip-cs2-mirage',
    gameId: 'cs2',
    title: 'Sample · Mirage window timing',
    duration: '0:16',
    situation: 'Smoke bloomed after the peek',
    whatHappened: 'The window angle was open for the first shot. The smoke arrived late.',
    whyItHappened: 'The throw started on the peek, not on the setup cue before it.',
    whatToPractice: 'Tie the smoke to a movement cue so the bloom covers the angle first.',
  },
  {
    id: 'clip-apex-worlds',
    gameId: 'apex',
    title: 'Sample · Worlds Edge third party',
    duration: '0:22',
    situation: 'Push into an even fight',
    whatHappened: 'The team committed while the first fight was still even and got caught between both sides.',
    whyItHappened: 'The entry cue was “a fight is happening,” not “someone is already down.”',
    whatToPractice: 'Wait for a knock or a reload window, then enter from the side that can disengage.',
  },
]

export const analyses: AnalysisRecord[] = [
  {
    id: 'analysis-siege-garage',
    gameId: 'siege',
    clipId: 'clip-siege-garage',
    dateLabel: 'Nov 22',
    title: 'Sample · Clubhouse garage retake',
    category: 'Positioning',
    insight: 'The swing started without information. A tighter pixel would have kept the trade alive.',
  },
  {
    id: 'analysis-siege-oregon',
    gameId: 'siege',
    clipId: 'clip-siege-oregon',
    dateLabel: 'Nov 18',
    title: 'Sample · Oregon stairs trade',
    category: 'Timing',
    insight: 'The refrag was a full second late because the angle was abandoned after the first knock.',
  },
  {
    id: 'analysis-valorant-ascent',
    gameId: 'valorant',
    clipId: 'clip-valorant-ascent',
    dateLabel: 'Nov 20',
    title: 'Sample · Ascent A main duel',
    category: 'Crosshair placement',
    insight: 'The crosshair sat at body height while the peek came in at head level.',
  },
  {
    id: 'analysis-cs2-mirage',
    gameId: 'cs2',
    clipId: 'clip-cs2-mirage',
    dateLabel: 'Nov 15',
    title: 'Sample · Mirage window timing',
    category: 'Utility',
    insight: 'The smoke bloomed after the peek. The angle needed to be closed before the duel.',
  },
  {
    id: 'analysis-apex-worlds',
    gameId: 'apex',
    clipId: 'clip-apex-worlds',
    dateLabel: 'Nov 12',
    title: 'Sample · Worlds Edge third party',
    category: 'Decisions',
    insight: 'The push started while the first fight was still even. A knock was the missing cue.',
  },
]

export const posts: Post[] = [
  {
    id: 'post-nova',
    username: 'nova.line',
    gameId: 'valorant',
    caption: 'Looking for a second set of eyes on this A main duel. I think I over-aimed.',
    clipLabel: 'Sample clip · A main',
    likes: 18,
    comments: [
      {
        id: 'comment-nova-1',
        author: 'quietframe',
        body: 'Your crosshair looks low before you strafe. I would check the head line first.',
      },
    ],
  },
  {
    id: 'post-rift',
    username: 'riftwalker',
    gameId: 'siege',
    caption: 'Lost the 1v2 after a clean entry. Was the plant position the problem, or the trade?',
    clipLabel: 'Sample clip · garage',
    likes: 11,
    comments: [
      {
        id: 'comment-rift-1',
        author: 'marble.tv',
        body: 'The entry is fine. The second player leaves the angle too early.',
      },
    ],
  },
  {
    id: 'post-hex',
    username: 'hex.ctrl',
    gameId: 'cs2',
    caption: 'Utility line on Mirage. Did the smoke actually block window, or was I late?',
    clipLabel: 'Sample clip · window',
    likes: 9,
    comments: [],
  },
  {
    id: 'post-low',
    username: 'lowgravity',
    gameId: 'apex',
    caption: 'Third-party timing. I pushed early and want notes before I queue again.',
    clipLabel: 'Sample clip · third party',
    likes: 7,
    comments: [
      {
        id: 'comment-low-1',
        author: 'nova.line',
        body: 'Wait for the knock. You still have an exit if you hold the rock.',
      },
    ],
  },
]

export const friends: Friend[] = [
  { id: 'nova', username: 'nova.line', initials: 'NL', status: 'online', detail: 'Online · sample presence in Valorant' },
  { id: 'rift', username: 'riftwalker', initials: 'RW', status: 'online', detail: 'Online · sample presence in Siege' },
  { id: 'hex', username: 'hex.ctrl', initials: 'HC', status: 'recent', detail: 'Active 12m ago · sample status' },
  { id: 'marble', username: 'marble.tv', initials: 'MT', status: 'recent', detail: 'Active 26m ago · sample status' },
  { id: 'low', username: 'lowgravity', initials: 'LG', status: 'offline', detail: 'Offline · sample account' },
  { id: 'quiet', username: 'quietframe', initials: 'QF', status: 'offline', detail: 'Offline · sample account' },
]

export const notifications: AppNotification[] = [
  {
    id: 'note-comment',
    title: 'nova.line commented',
    body: 'Sample comment on a demonstration post. No live activity is connected.',
    timeLabel: '8m',
    href: '/social',
  },
  {
    id: 'note-report',
    title: 'Sample report is ready to view',
    body: 'The Clubhouse garage note is hand-written demo copy, not an analysis result.',
    timeLabel: '1h',
    href: '/history',
  },
  {
    id: 'note-message',
    title: 'hex.ctrl sent a message',
    body: 'Open the sample thread. Messages stay in this session only.',
    timeLabel: '3h',
    href: '/messages?thread=hex',
  },
]

export const briefs: IntelBrief[] = [
  {
    id: 'intel-siege',
    gameId: 'siege',
    title: 'Sample briefing · site defaults',
    sourceLabel: 'Demonstration copy',
    summary: 'A future intel feed would collect patch notes and map changes for Siege. This card is a placeholder for that layout.',
  },
  {
    id: 'intel-valorant',
    gameId: 'valorant',
    title: 'Sample briefing · duel spacing',
    sourceLabel: 'Demonstration copy',
    summary: 'Live agent and map updates are not connected. This note shows how a short briefing will read.',
  },
  {
    id: 'intel-cs2',
    gameId: 'cs2',
    title: 'Sample briefing · utility lines',
    sourceLabel: 'Demonstration copy',
    summary: 'Smoke and lineup changes would be summarized here once a real source is connected.',
  },
  {
    id: 'intel-apex',
    gameId: 'apex',
    title: 'Sample briefing · rotation cues',
    sourceLabel: 'Demonstration copy',
    summary: 'Ring and legend changes are not being fetched. This is static sample copy for the intel page.',
  },
]

export const communities: CommunityGroup[] = [
  {
    id: 'community-site',
    name: 'Site Line',
    gameId: 'siege',
    membersLabel: 'Sample group',
    description: 'A quiet place to review executes. Joining here only toggles a local demo state.',
  },
  {
    id: 'community-crosshair',
    name: 'Crosshair Club',
    gameId: 'valorant',
    membersLabel: 'Sample group',
    description: 'Duel reviews and crosshair notes. Membership is not saved to an account.',
  },
  {
    id: 'community-mid',
    name: 'Mid Control',
    gameId: 'cs2',
    membersLabel: 'Sample group',
    description: 'Utility timing and mid-round calls. The join button is session-only.',
  },
]

export const threads: ChatThread[] = [
  {
    id: 'nova',
    username: 'nova.line',
    initials: 'NL',
    messages: [
      {
        id: 'msg-nova-1',
        author: 'nova.line',
        body: 'Can you look at the A main duel when you have a minute? It is a sample thread.',
        timeLabel: 'Yesterday',
      },
      {
        id: 'msg-nova-2',
        author: 'kai.mercer',
        body: 'I can. I will mark the head line. This reply is also demonstration copy.',
        timeLabel: 'Yesterday',
        mine: true,
      },
    ],
  },
  {
    id: 'hex',
    username: 'hex.ctrl',
    initials: 'HC',
    messages: [
      {
        id: 'msg-hex-1',
        author: 'hex.ctrl',
        body: 'Was the Mirage smoke late, or did the angle never close?',
        timeLabel: '2h',
      },
    ],
  },
]

export function gameById(id: GameId): Game {
  const game = games.find((item) => item.id === id)
  if (!game) {
    throw new Error(`Unknown game: ${id}`)
  }
  return game
}

export function clipById(id: string): SampleClip | undefined {
  return clips.find((clip) => clip.id === id)
}

export function analysisById(id: string): AnalysisRecord | undefined {
  return analyses.find((item) => item.id === id)
}
