import { Bookmark, Heart, MessageCircle, Send } from 'lucide-react'
import { useState } from 'react'
import { gameById } from '../data/library.ts'
import { useAppState } from '../context/AppState.tsx'
import { cn } from '../lib/cn.ts'
import { card, field, focusRing } from '../styles/ui.ts'
import type { Post } from '../types/index.ts'
import { ClipPlaceholder } from './ClipPlaceholder.tsx'
import { Avatar } from './Avatar.tsx'

export function CommunityPost({ post }: { post: Post }) {
  const { likedPostIds, toggleLike, addComment, feedbackNotes, sendFeedback, savedIds, toggleSaved } =
    useAppState()
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedback, setFeedback] = useState(feedbackNotes[post.id] ?? '')
  const game = gameById(post.gameId)
  const liked = likedPostIds.includes(post.id)
  const saved = savedIds.includes(`post:${post.id}`)
  const sentNote = feedbackNotes[post.id]

  return (
    <article className={`${card} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar initials={post.username.slice(0, 2).toUpperCase()} avatarUrl={post.avatarUrl} size="sm" />
          <div className="min-w-0">
          <p className="text-sm font-medium text-ink">{post.username}</p>
          <p className="text-[11px] text-muted">
            {game.name}
            {post.sessionOnly ? ' · visible in this session only' : ' · demonstration account'}
          </p>
          </div>
        </div>
        <button
          type="button"
          aria-pressed={saved}
          aria-label={saved ? 'Remove saved post' : 'Save post'}
          className={cn('text-muted hover:text-ink', focusRing, saved && 'text-accent-soft')}
          onClick={() => toggleSaved(`post:${post.id}`)}
        >
          <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="mt-3">
        <ClipPlaceholder label={post.clipLabel} game={game.shortName} />
      </div>
      <p className="mt-3 text-sm leading-6 text-ink">{post.caption}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1">
        <button
          type="button"
          aria-pressed={liked}
          className={cn(focusRing, 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:text-ink', liked && 'text-accent-soft')}
          onClick={() => toggleLike(post.id)}
        >
          <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
          {post.likes + (liked ? 1 : 0)}
        </button>
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:text-ink ${focusRing}`}
          onClick={() => setCommentsOpen((open) => !open)}
        >
          <MessageCircle size={15} />
          {post.comments.length}
        </button>
        <button
          type="button"
          className={`rounded-lg px-2 py-1.5 text-sm text-muted hover:text-ink ${focusRing}`}
          onClick={() => setFeedbackOpen((open) => !open)}
        >
          Feedback
        </button>
      </div>
      {commentsOpen ? (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          {post.comments.length === 0 ? (
            <p className="text-xs text-muted">No comments yet.</p>
          ) : (
            post.comments.map((item) => (
              <div key={item.id} className="flex items-start gap-2 text-sm leading-6 text-muted">
                <Avatar initials={item.author.slice(0, 2).toUpperCase()} avatarUrl={item.avatarUrl} size="sm" apxFallback={item.sessionOnly} />
                <p>
                <span className="text-ink">{item.author}</span> {item.body}
                {item.sessionOnly ? <span className="text-[11px]"> · this session</span> : null}
                </p>
              </div>
            ))
          )}
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              addComment(post.id, comment)
              setComment('')
            }}
          >
            <input
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="Add a session comment"
              aria-label={`Comment on ${post.username}'s post`}
              className={field}
            />
            <button type="submit" className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line text-muted hover:text-ink ${focusRing}`} aria-label="Post comment">
              <Send size={15} />
            </button>
          </form>
        </div>
      ) : null}
      {feedbackOpen ? (
        <form
          className="mt-3 space-y-2 border-t border-line pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            sendFeedback(post.id, feedback)
          }}
        >
          <label className="block text-xs text-muted" htmlFor={`feedback-${post.id}`}>
            Feedback stays in this session. It is not delivered.
          </label>
          <textarea
            id={`feedback-${post.id}`}
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            rows={3}
            className={field}
          />
          <button type="submit" className={`text-sm font-medium text-accent-soft ${focusRing}`}>
            Save feedback
          </button>
          {sentNote ? <p className="text-xs text-muted">Saved for this session.</p> : null}
        </form>
      ) : null}
    </article>
  )
}
