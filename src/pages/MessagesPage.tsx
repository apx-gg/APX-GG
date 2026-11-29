import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAppState } from '../context/AppState.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { demoUser } from '../data/library.ts'
import { getInitials } from '../lib/username.ts'
import { card, field, focusRing } from '../styles/ui.ts'

export function MessagesPage() {
  const { threads, sendMessage, ensureThread } = useAppState()
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState(threads[0]?.id ?? '')
  const requestedId = searchParams.get('thread')
  const activeId = requestedId ?? selectedId
  const [draft, setDraft] = useState('')
  const active = threads.find((thread) => thread.id === activeId)

  useEffect(() => {
    const requestedId = searchParams.get('thread')
    if (!requestedId) return
    ensureThread(requestedId)
  }, [ensureThread, searchParams])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!active || !draft.trim()) return
    sendMessage(active.id, draft)
    setDraft('')
  }

  return (
    <div>
      <PageHeader eyebrow="COMMUNITY" title="Messages" description="Sample conversations are stored in this session only. Live messaging is not connected." />
      <div className="grid min-h-[420px] gap-3 md:grid-cols-[240px_minmax(0,1fr)]">
        <aside className={`${card} p-2`} aria-label="Conversation list">
          {threads.map((thread) => (
            <button key={thread.id} type="button" onClick={() => { setSelectedId(thread.id); setSearchParams({ thread: thread.id }) }} className={`flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-white/[0.04] ${focusRing} ${activeId === thread.id ? 'bg-white/[0.04]' : ''}`}>
              <Avatar initials={thread.initials} avatarUrl={thread.avatarUrl} size="sm" />
              <span className="truncate text-sm text-ink">{thread.username}</span>
            </button>
          ))}
          {threads.length === 0 ? <p className="p-3 text-sm text-muted">No conversations yet.</p> : null}
        </aside>
        {active ? (
          <section className={`${card} flex min-h-[420px] flex-col p-3 sm:p-4`}>
            <header className="flex items-center gap-3 border-b border-line pb-3">
              <Avatar initials={active.initials} avatarUrl={active.avatarUrl} />
              <div>
                <p className="text-sm font-medium text-ink">{active.username}</p>
                <p className="text-[11px] text-muted">Demonstration conversation</p>
              </div>
            </header>
            <div className="flex-1 space-y-3 overflow-y-auto py-4">
              {active.messages.map((message) => (
                <div key={message.id} className={`flex items-start gap-2.5 ${message.mine ? 'flex-row-reverse' : ''}`}>
                  <Avatar initials={message.mine ? getInitials(profile?.display_name ?? demoUser.name) : active.initials} avatarUrl={message.avatarUrl ?? (message.mine ? profile?.avatar_url : active.avatarUrl)} size="sm" apxFallback={Boolean(message.mine && profile)} />
                  <div className={`max-w-[85%] rounded-xl border border-line px-3 py-2 ${message.mine ? 'bg-accent-muted' : 'bg-background'}`}>
                    <p className="text-[11px] text-muted">{message.author} · {message.timeLabel}{message.sessionOnly ? ' · this session' : ''}</p>
                    <p className="mt-1 text-sm leading-6 text-ink">{message.body}</p>
                  </div>
                </div>
              ))}
              {active.messages.length === 0 ? <p className="text-sm text-muted">Start a sample message. It will stay in this session.</p> : null}
            </div>
            <form className="flex gap-2 border-t border-line pt-3" onSubmit={submit}>
              <input className={field} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Write a session-only message" aria-label="Message" />
              <button type="submit" disabled={!draft.trim()} className={`rounded-lg border border-line px-3 text-sm text-ink disabled:opacity-40 ${focusRing}`}>Send</button>
            </form>
          </section>
        ) : (
          <div className={`${card} grid place-items-center p-5 text-sm text-muted`}>Select a sample conversation.</div>
        )}
      </div>
    </div>
  )
}
