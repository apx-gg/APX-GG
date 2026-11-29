import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { focusRing } from '../styles/ui.ts'

export function NotificationMenu({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const {
    notifications,
    readNotificationIds,
    markNotificationRead,
    markAllNotificationsRead,
    notificationsEnabled,
  } = useAppState()
  const unread = notifications.filter((item) => !readNotificationIds.includes(item.id)).length

  return (
    <div className="relative">
      <button
        type="button"
        className={`relative grid h-10 w-10 place-items-center rounded-full border border-line bg-surface text-muted transition-colors hover:text-ink ${focusRing}`}
        aria-label={notificationsEnabled ? `Notifications, ${unread} unread` : 'Notifications paused'}
        aria-expanded={open}
        onClick={onToggle}
      >
        <Bell size={16} />
        {notificationsEnabled && unread > 0 ? (
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-80 overflow-hidden rounded-xl border border-line bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
            <p className="text-sm font-medium text-ink">Notifications</p>
            {notificationsEnabled ? (
              <button type="button" className={`text-xs text-accent-soft ${focusRing}`} onClick={markAllNotificationsRead}>
                Mark all read
              </button>
            ) : null}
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
            <ul>
              {notifications.map((item) => {
                const read = readNotificationIds.includes(item.id)
                return (
                  <li key={item.id}>
                    <Link
                      to={item.href}
                      onClick={() => markNotificationRead(item.id)}
                      className={cn(
                        'block px-3 py-2.5 transition-colors hover:bg-white/5',
                        !read && 'bg-accent-muted',
                      )}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="text-sm text-ink">{item.title}</span>
                        <span className="text-[11px] text-muted">{item.timeLabel}</span>
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-muted">{item.body}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
