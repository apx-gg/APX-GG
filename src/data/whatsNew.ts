export type ReleaseHighlight = {
  title: string
  summary: string
  howToUse: string[]
  details: string[]
  actionLabel?: string
  actionHref?: string
}

export type ReleaseNotes = {
  id: string
  version: string
  releasedAt: string | null
  published: boolean
  highlights: ReleaseHighlight[]
  improvements: string[]
}

// One-time first-login introduction. Its revision is part of the per-user
// dismissal key so this new Roadmap card replaces the previous launch card.
export const firstLoginAnnouncement = {
  id: 'apx-roadmap-first-login-v1',
  eyebrow: 'A ROADMAP BUILT WITH PLAYERS',
  title: 'APX is yours to shape.',
  summary: 'See what we’ve released, follow what’s underway, and help decide what APX builds next.',
  steps: [
    { title: 'Share an idea', detail: 'Bring your experience into the conversation.' },
    { title: 'Vote together', detail: 'Help the team see what matters to players.' },
    { title: 'Follow progress', detail: 'Watch real work move from plan to release.' },
  ],
  actionLabel: 'Explore the Roadmap',
  actionHref: '/roadmap',
}

// Add each release here with its most important player-facing feature first.
export const releaseNotes: ReleaseNotes[] = [
  {
    id: 'apx-studio-macos-community-links-v0-3-1',
    version: 'v0.3.1',
    releasedAt: '2026-12-06',
    published: true,
    highlights: [
      {
        title: 'APX Studio has a new workspace',
        summary: 'Studio brings browser capture, a local media library, and a nondestructive editing workspace together in APX.',
        howToUse: [
          'Open Studio from Performance and choose Capture, Library, or Editor.',
          'Record browser-approved display capture or import local media into an editor project.',
          'Use manual markers to find moments while reviewing a recording.',
        ],
        details: [
          'The web workspace includes a multitrack timeline, project saves, trimming, split and move tools, overlays, audio controls, and browser-based export.',
          'Studio keeps recordings and projects local unless you choose to share them.',
          'Native desktop recording and automatic gameplay-event capture are still in development; no game is currently reporting live events to APX.',
        ],
      },
      {
        title: 'Share a community invite link',
        summary: 'Community owners and admins can create links that stay active, expire after six hours, or work for one join.',
        howToUse: [
          'Open your community’s member and invitation controls.',
          'Create a share link and choose its lifetime before copying it.',
        ],
        details: [
          'One-time links are consumed when used; six-hour links expire automatically.',
          'Invites continue to respect community visibility, join permissions, and existing membership rules.',
        ],
      },
      {
        title: 'APX Desktop beta for macOS',
        summary: 'Download separate APX Desktop disk images for Apple silicon and Intel Macs.',
        howToUse: [
          'Choose the download that matches your Mac processor.',
          'Open the disk image and drag APX into Applications.',
        ],
        details: [
          'These macOS beta builds are unsigned and not notarized, so macOS may require an explicit security confirmation on first launch.',
          'Native Studio recording and capture are not included in this macOS build.',
        ],
      },
    ],
    improvements: [
      'Studio now has a documented, extensible game-event foundation for manual highlight markers; verified automatic game integrations are not active yet.',
      'Community invitations and Studio projects now have clearer local and privacy boundaries.',
    ],
  },
  {
    // Change this announcement revision to show the popup again to everyone.
    id: 'apx-social-voice-v0-2-reminder',
    version: 'v0.2',
    releasedAt: '2026-11-30T00:30:00-05:00',
    published: true,
    highlights: [
      {
        title: 'Voice is live in APX DMs',
        summary: 'A major APX milestone: jump into a real-time voice call with a friend or bring the whole group together, right from your conversation.',
        howToUse: [
          'Open a direct message or group chat and choose Join voice in the voice controls.',
          'Use the controls in the profile panel to mute, deafen, adjust audio devices, or leave the call.',
        ],
        details: [
          'Start a LiveKit-powered call from a one-to-one DM or a group chat.',
          'See who joined, who is speaking, and each player’s mute or deafen state.',
          'Choose your microphone and speaker devices, then tune their input and output levels.',
          'Distinct join and leave pings keep the group in sync; solo-call reminders prevent an empty call from lingering.',
          'Mute, deafen, and leave controls each have their own subtle animation and sound.',
        ],
      },
      {
        title: 'Group conversations have more control',
        summary: 'Start group DMs with friends and manage the conversation together.',
        howToUse: [
          'In Messages, use the new-chat button and select the friends you want in the conversation.',
          'Open the group settings to manage its name, picture, people, and roles.',
          'Members can submit suggestions for new people; an admin or operator can review them.',
        ],
        details: [
          'Set a group name and picture, invite or remove people, and view the member roster.',
          'Admins, operators, and members have different group-management permissions.',
          'Members can suggest people to join; an admin or operator reviews each suggestion.',
          'Selecting the same group of friends returns you to their existing conversation.',
        ],
      },
      {
        title: 'A more expressive messaging experience',
        summary: 'APX messages now make room for reactions, real-time activity, and personal touches.',
        howToUse: [
          'Press and hold a message to open its reactions and message actions.',
          'Start typing to show your activity to the other people in the conversation.',
          'Set a friend nickname from their profile; it stays private to your account.',
        ],
        details: [
          'React to messages, reply, and use message actions from the message menu.',
          'Typing indicators work in group chats and show multiple people typing together.',
          'Set private friend nicknames that only you see across APX.',
          'New message alerts can open the matching conversation directly.',
        ],
      },
      {
        title: 'Make your player profile yours',
        summary: 'Give friends more context about the player behind the handle.',
        howToUse: [
          'Open Profile Settings to update your picture, banner, bio, and selected games.',
          'Use the quick presence control beside your name to switch between Online, Away, and Offline.',
        ],
        details: [
          'Customize your profile picture and banner, add an optional bio, and choose the games shown on your profile.',
          'Set Online, Away, or Offline presence, with friend presence updating in real time.',
          'Friend nicknames are private to the person who sets them.',
        ],
      },
    ],
    improvements: [
      'Voice control sounds follow the notification sound preference; animations respect reduced motion.',
      'Group voice members are shown in the conversation profile panel with a live participant count.',
      'Friend presence supports Online, Away, and Offline states and updates in real time.',
      'Friend request and acceptance notifications can take you straight to the relevant conversation or player.',
    ],
  },
  {
    id: 'apx-site-windows-launch-v0-2-1',
    version: 'v0.2.1',
    releasedAt: '2026-11-30T22:00:00-05:00',
    published: true,
    highlights: [
      {
        title: 'The new APX site, Windows app, and APX Teams are here',
        summary: 'The APX website and Windows desktop beta are available now, with APX Teams bringing squads a shared home for their roster, channels, and scrims.',
        howToUse: [
          'Visit the APX download hub to get the Windows desktop beta.',
          'Explore the new APX website and open APX Web to use APX in your browser.',
          'Open Teams in APX to create or join a team workspace.',
        ],
        details: [
          'The new APX website introduces the platform and brings APX downloads together in one place.',
          'The APX Desktop beta is available now for Windows x64.',
          'Your existing APX account and social experience are ready in APX Desktop and APX Web.',
          'APX Teams adds team profiles, rosters, channels, scrims, and shared strategy tools.',
        ],
      },
      {
        title: 'APX Teams gives your squad a home',
        summary: 'Create a team workspace to organize a roster, team channels, scrims, and strategy together.',
        howToUse: ['Open Teams from the Social section, create your team, and invite players to join.'],
        details: [
          'Team owners can manage team profiles, logos, roster invitations, channels, and member roles.',
          'Team workspaces include announcements, scrims, activity, and a shared strategy book.',
          'Public team profiles show only the roster information each player has chosen to make visible.',
        ],
      },
      {
        title: 'Friends gets a new social hub',
        summary: 'Find and organize your APX friends with presence, game filters, favorites, requests, and blocked players in one place.',
        howToUse: ['Open Friends to search by player name or username, filter by game, or switch between friend views.'],
        details: [
          'Browse all friends, online players, recently active friends, favorites, requests, and blocked players.',
          'Favorite status is saved to your APX account and follows your existing friend relationships.',
          'Presence and recent activity continue to follow player privacy settings.',
        ],
      },
      {
        title: 'Messages gets a cleaner home',
        summary: 'A more focused APX Messages layout makes conversations, voice, and shared chat details easier to reach.',
        howToUse: ['Open Messages to search conversations, start a chat, use the emoji picker, or show and hide conversation details.'],
        details: [
          'Conversation cards include presence, a recent message preview, and its timestamp.',
          'Collapse conversation details when you want more space for the chat.',
          'Continue to send, edit, delete, reply to, react to, and pin messages, with existing attachments and voice calls.',
        ],
      },
    ],
    improvements: [],
  },
  {
    id: 'apx-community-voice-v0-2-3',
    version: 'v0.2.3',
    releasedAt: '2026-12-04',
    published: true,
    highlights: [
      {
        title: 'Community voice channels are here',
        summary: 'Community owners and admins can open live voice channels, so members can talk strategy and stay together without leaving APX.',
        howToUse: [
          'Open a community you manage, choose Add channel, and select Voice chat.',
          'Open the new channel and choose Join voice. Your microphone turns on when you join and can be muted from the voice controls.',
        ],
        details: [
          'Voice uses APX’s existing LiveKit connection and requires active community membership.',
          'The familiar voice controls support microphone, deafen, device settings, and leaving the channel.',
          'Community voice is audio-only; screen sharing is not available in these channels yet.',
          'Voice channels do not accept text messages.',
        ],
      },
    ],
    improvements: [
      'Community channel access is checked on the server before a voice token is issued.',
    ],
  },
  {
    id: 'apx-roadmap-launch-v0-2-2',
    version: 'v0.2.2',
    releasedAt: '2026-12-03',
    published: true,
    highlights: [
      {
        title: 'The APX Roadmap is built together',
        summary: 'See what APX has released, what is in progress, and what is coming next. Player ideas and votes help shape the work ahead.',
        howToUse: [
          'Open Roadmap under Main to browse published work and its public development checklist.',
          'Switch to Community Ideas to submit suggestions and vote on ideas from APX players.',
          'Follow a roadmap project to get the updates you choose in your APX notifications.',
        ],
        details: [
          'The Roadmap brings released features, active projects, and upcoming work into one shared view.',
          'Public checklists show verified development progress, with private staff notes kept out of player view.',
          'Players can follow projects and control status, developer update, and release notifications.',
          'Community Ideas connects the roadmap with the existing APX Feedback Center and voting system.',
        ],
        actionLabel: 'Explore the Roadmap',
        actionHref: '/roadmap',
      },
      {
        title: 'A clearer way to explore APX',
        summary: 'The sidebar now groups APX around the ways players use it every day.',
        howToUse: ['Use Main for Home, What’s New, and Roadmap; Social for people and communities; Performance for gameplay tools; and Discover for APX Intel and saved content.'],
        details: [
          'Friends, Messages, Communities, and Teams live together under Social.',
          'Gameplay Analysis, My Clips, and Analysis History share the Performance section.',
          'Developer Center remains visible only to authorized staff accounts.',
        ],
      },
    ],
    improvements: [
      'The Home page now includes a live Roadmap preview that follows published APX project updates.',
      'The first-login announcement now introduces the Roadmap and gives players a direct path to share ideas.',
      'Roadmap tabs support keyboard navigation and adapt to reduced-motion preferences.',
    ],
  },
]

export const latestPublishedRelease = releaseNotes
  .filter((release) => release.published)
  .sort((left, right) => new Date(left.releasedAt ?? 0).getTime() - new Date(right.releasedAt ?? 0).getTime())
  .at(-1) ?? null

export function releaseReadKey(userId: string, releaseId: string): string {
  return `apx-whats-new-read:${userId}:${releaseId}`
}

export function releaseUpdateCount(release: ReleaseNotes): number {
  return release.highlights.length + release.improvements.length
}

export function formatReleaseDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number)
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' })
      .format(new Date(Date.UTC(year!, month! - 1, day!, 17)))
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Release time unavailable'

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'short',
    hour: 'numeric',
    minute: '2-digit',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('hour')}:${part('minute')} ${part('dayPeriod')} ${part('timeZoneName')} · ${part('month')} ${part('day')}, ${part('year')}`
}
