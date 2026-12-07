import { Bell, Volume2, VolumeX, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from './Avatar.tsx'
import { useAppState } from '../context/AppState.tsx'
import { useNotificationCenterView } from '../context/NotificationCenterContext.tsx'
import { cn } from '../lib/cn.ts'
import { getInitials } from '../lib/username.ts'
import { focusRing } from '../styles/ui.ts'
import { useFriendNicknames } from '../context/FriendNicknameContext.tsx'

export function NotificationMenu({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const {
    notificationsEnabled,
    notificationSoundEnabled,
    setNotificationSoundEnabled,
    notificationNotice,
    dismissNotificationNotice,
  } = useAppState()
  const { notifications, loading, error, markRead, markAllRead, dismiss } = useNotificationCenterView()
  const { getDisplayName, getNickname } = useFriendNicknames()
  const unread = notifications.filter((item) => !item.read_at).length
  const [showAll, setShowAll] = useState(false)
  const visibleNotifications = showAll ? notifications : notifications.slice(0, 4)

  return (
    <div className="relative">
      <button
        type="button"
        className={`relative grid h-10 w-10 place-items-center rounded-full border border-line bg-surface text-muted transition-colors hover:text-ink ${notificationNotice ? 'apx-bell-nudge' : ''} ${focusRing}`}
        aria-label={notificationsEnabled ? `Notifications, ${unread} unread` : 'Notifications paused'}
        aria-expanded={open}
        onClick={onToggle}
      >
        <Bell size={16} />
        {notificationsEnabled && unread > 0 ? (
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />
        ) : null}
      </button>
      {notificationNotice && !open ? (
        <div role="status" aria-live="polite" className="apx-toast-enter absolute right-0 top-full z-40 mt-2 flex max-h-[min(42vh,20rem)] w-[min(24rem,calc(100vw-1rem))] items-start gap-3 overflow-y-auto rounded-xl border border-accent/40 bg-card p-3 shadow-xl shadow-black/30">
          <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
          <Link
            to={notificationNotice.href ?? '/messages'}
            onClick={dismissNotificationNotice}
            className="min-w-0 flex-1 rounded-sm text-left transition-colors hover:text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={`${notificationNotice.message}${notificationNotice.preview ? ` ${notificationNotice.preview}` : ''} Open conversation`}
          >
            <p className="text-sm leading-5 text-ink">{notificationNotice.message}</p>
            {notificationNotice.preview ? (
              <p key={`${notificationNotice.message}:${notificationNotice.preview}`} className="apx-toast-preview mt-1.5 line-clamp-3 break-words text-xs leading-5 text-muted">
                “{notificationNotice.preview}”
              </p>
            ) : null}
          </Link>
          <button type="button" aria-label="Dismiss notification" onClick={dismissNotificationNotice} className="rounded p-0.5 text-muted transition hover:text-ink">
            <X size={14} />
          </button>
        </div>
      ) : null}
      {open ? (
        <div className="apx-popover-enter absolute right-0 z-30 mt-2 w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-line bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
            <p className="text-sm font-medium text-ink">Notifications</p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={notificationSoundEnabled ? 'Mute notification sound' : 'Enable notification sound'}
                aria-pressed={notificationSoundEnabled}
                title={notificationSoundEnabled ? 'Mute sound' : 'Enable sound'}
                className={`rounded p-1 text-muted transition-colors hover:text-ink ${focusRing}`}
                onClick={() => setNotificationSoundEnabled(!notificationSoundEnabled)}
              >
                {notificationSoundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              {notificationsEnabled ? (
                <button type="button" className={`text-xs text-accent-soft ${focusRing}`} onClick={() => void markAllRead()}>
                  Mark all read
                </button>
              ) : null}
            </div>
          </div>
          {!notificationsEnabled ? (
            <p className="px-3 py-3 text-sm leading-6 text-muted">
              Notification previews are paused.{' '}
              <Link to="/settings" className="text-accent-soft">
                Turn them on in Settings
              </Link>
              .
            </p>
          ) : (
            <>
              {error ? <p role="status" className="border-b border-line px-3 py-2 text-xs text-muted">{error}</p> : null}
              {loading && notifications.length === 0 ? <p className="px-3 py-5 text-center text-sm text-muted">Loading notifications…</p> : null}
              {!loading && notifications.length === 0 ? <p className="px-3 py-5 text-center text-sm text-muted">You’re all caught up.</p> : null}
              <ul
                className="overflow-y-auto transition-[max-height] duration-300 ease-out"
                style={{ maxHeight: showAll ? 'min(70vh, calc(100dvh - 8rem))' : 'min(19rem, calc(100dvh - 8rem))' }}
              >
              {visibleNotifications.map((item) => {
                const accepted = item.kind === 'friend_request_accepted'
                const actor = item.actor
                const actorName = actor ? getDisplayName(actor.id, actor.display_name) : 'A player'
                const actorNickname = actor ? getNickname(actor.id) : null
                const developerEvent = item.kind.startsWith('developer_') || item.kind === 'release_published'
                const feedbackEvent = item.kind.startsWith('feedback_') || item.kind.startsWith('suggestion_')
                const teamEvent = item.kind === 'team_invitation'
                const roadmapEvent = item.kind === 'roadmap_update' || item.kind === 'roadmap_release'
                const communityInvite = item.kind === 'community_invitation'
                const communityJoinRequest = item.kind === 'community_join_request'
                const communityJoinDecision = item.kind === 'community_join_approved' || item.kind === 'community_join_declined'
                const communityLfgRequest = item.kind === 'community_lfg_request'
                const communityLfgDecision = item.kind === 'community_lfg_approved' || item.kind === 'community_lfg_declined'
                const title = item.kind === 'developer_critical_bug'
                  ? 'Critical bug report needs attention'
                  : item.kind === 'developer_bug_report'
                    ? 'New APX bug report'
                    : item.kind === 'developer_suggestion'
                      ? 'New APX feature suggestion'
                      : item.kind === 'developer_feedback_reply'
                        ? 'Player added report information'
                        : item.kind === 'release_published'
                          ? 'APX release published'
                          : item.kind === 'roadmap_release'
                            ? 'An APX roadmap project was released'
                            : item.kind === 'roadmap_update'
                              ? 'An APX roadmap project was updated'
                          : item.kind === 'feedback_received'
                  ? 'Your feedback was received'
                  : item.kind === 'feedback_status_changed'
                    ? 'Your report was updated'
                    : item.kind === 'feedback_reply'
                      ? 'The APX team replied to your report'
                      : item.kind === 'suggestion_shipped'
                        ? 'A player suggestion shipped'
                        : item.kind === 'suggestion_status_changed'
                          ? 'A player suggestion was updated'
                : communityInvite
                  ? `${actorName} invited you to a community`
                : communityJoinRequest
                  ? `${actorName} requested to join your community`
                : communityJoinDecision
                  ? item.kind === 'community_join_approved' ? 'Your community request was approved' : 'Your community request was declined'
                : communityLfgRequest
                  ? `${actorName} requested to join your party`
                : communityLfgDecision
                  ? item.kind === 'community_lfg_approved' ? 'Your party request was approved' : 'Your party request was declined'
                : teamEvent
                  ? `${actorName} invited you to a team`
                : accepted
                  ? `${actorName} accepted your friend request`
                  : item.kind === 'friend_request_received'
                    ? `Friend request from ${actorName === 'A player' ? 'APX player' : actorName}`
                    : item.kind === 'message'
                      ? `${actorName} sent you a message`
                      : `${actorName === 'A player' ? 'APX' : actorName} community update`
                const body = developerEvent
                  ? 'Open Developer Center to review the update.'
                  : roadmapEvent
                  ? 'Open the APX Roadmap to see what changed.'
                  : feedbackEvent
                  ? item.kind === 'feedback_received' ? 'Your ticket is in the APX Feedback Center.' : 'Open What’s New to view the update.'
                  : communityInvite
                  ? 'Open the invitation to preview and join the community.'
                  : communityJoinRequest
                  ? 'Open the community to review the membership request.'
                  : communityJoinDecision
                  ? item.kind === 'community_join_approved' ? 'Your new community is ready.' : 'Open the community to view its public details.'
                  : communityLfgRequest
                  ? 'Open Communities to review the party request.'
                  : communityLfgDecision
                  ? item.kind === 'community_lfg_approved' ? 'You can join the party now.' : 'Open Communities to find another group.'
                  : teamEvent
                  ? 'Open APX Teams to review and accept your invitation.'
                  : accepted
                  ? `@${actor?.username ?? 'player'} is now your friend.`
                  : item.kind === 'friend_request_received'
                    ? `${actorNickname && actor ? `${actor.display_name} · ` : ''}@${actor?.username ?? 'player'} wants to connect with you.`
                    : item.kind === 'message'
                      ? 'Open your messages to continue the conversation.'
                      : 'Open APX Social to view the community update.'
                const href = communityInvite
                  ? `/communities?invite=${encodeURIComponent(item.event_id)}`
                  : communityJoinRequest || communityJoinDecision
                  ? `/communities?request=${encodeURIComponent(item.event_id)}`
                  : communityLfgRequest || communityLfgDecision
                  ? '/communities'
                  : roadmapEvent
                  ? '/roadmap'
                  : teamEvent
                  ? '/teams'
                  : developerEvent
                  ? '/developer'
                  : feedbackEvent
                  ? `/whats-new?view=${item.kind.startsWith('suggestion_') ? 'suggestions' : 'submissions'}`
                  : item.kind === 'message'
                  ? '/messages'
                  : item.kind === 'friend_request_received'
                    ? '/friends?tab=requests'
                    : actor?.username
                      ? `/players/${encodeURIComponent(actor.username)}`
                      : '/friends'
                return (
                  <li key={item.id}>
                    <div className={cn('flex items-start gap-2 px-3 py-2.5 transition-colors duration-150 hover:bg-white/5', !item.read_at && 'bg-accent-muted')}>
                      <Link to={href} onClick={() => void markRead(item)} className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Avatar initials={getInitials(actorName === 'A player' ? 'APX' : actorName)} avatarUrl={actor?.avatar_url} size="sm" apxFallback={Boolean(actor)} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-sm text-ink">{title}</span>
                            <span className="shrink-0 text-[11px] text-muted">{formatTime(item.created_at)}</span>
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-muted">{body}</span>
                        </span>
                      </Link>
                      <button type="button" aria-label="Dismiss notification" onClick={() => void dismiss(item)} className="shrink-0 rounded p-1 text-muted transition hover:text-ink">
                        <X size={13} />
                      </button>
                    </div>
                  </li>
                )
              })}
              </ul>
              {notifications.length > 4 ? (
                <button
                  type="button"
                  className={`w-full border-t border-line px-3 py-2.5 text-center text-xs font-medium text-accent-soft transition-colors hover:bg-white/5 ${focusRing}`}
                  aria-expanded={showAll}
                  onClick={() => setShowAll((expanded) => !expanded)}
                >
                  {showAll ? 'Show less' : `View all ${notifications.length}`}
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

function formatTime(createdAt: string): string {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000))
  if (elapsedMinutes < 1) return 'Now'
  if (elapsedMinutes < 60) return `${elapsedMinutes}m`
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  if (elapsedHours < 24) return `${elapsedHours}h`
  return `${Math.floor(elapsedHours / 24)}d`
}
