import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Bug, Check, Lightbulb, Paperclip, Send, Trash2 } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { submitProductFeedback, type BugSeverity, type FeedbackCategory, type ProductFeedbackKind } from '../services/feedback.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'
import { Modal } from './Modal.tsx'

const categories: FeedbackCategory[] = ['Authentication', 'Profiles', 'Friends', 'Direct Messages', 'Group Chats', 'Voice', 'Communities', 'Teams', 'Notifications', 'APX Desktop', 'Game Integrations', 'Other']
const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']
const maxFileBytes = 25 * 1024 * 1024
type AttachmentDraft = { file: File; preview: string }

export function WhatsNewFeedbackCard({ openOnMount = false }: { openOnMount?: boolean }) {
  const [open, setOpen] = useState(openOnMount)
  const [kind, setKind] = useState<ProductFeedbackKind | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<FeedbackCategory>('Other')
  const [severity, setSeverity] = useState<BugSeverity>('Normal')
  const [description, setDescription] = useState('')
  const [reproductionSteps, setReproductionSteps] = useState('')
  const [expectedBehavior, setExpectedBehavior] = useState('')
  const [actualBehavior, setActualBehavior] = useState('')
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([])
  const attachmentUrlsRef = useRef(new Set<string>())
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [ticketId, setTicketId] = useState<string | null>(null)
  const [attachmentWarning, setAttachmentWarning] = useState<string | null>(null)
  const [uploadProgress, setUploadProgress] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { user } = useAuth()
  const location = useLocation()

  useEffect(() => () => attachmentUrlsRef.current.forEach((url) => URL.revokeObjectURL(url)), [])

  function close() {
    if (busy) return
    setOpen(false)
    setKind(null)
    setError(null)
    setSent(false)
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList) return
    setError(null)
    const selected = Array.from(fileList)
    if (attachments.length + selected.length > 5) {
      setError('Attach up to 5 files per report.')
      return
    }
    const invalid = selected.find((file) => !allowedTypes.includes(file.type) || file.size > maxFileBytes || file.size === 0)
    if (invalid) {
      setError(`${invalid.name} is unsupported or exceeds the 25 MiB per-file limit.`)
      return
    }
    setAttachments((current) => [...current, ...selected.map((file) => {
      const preview = URL.createObjectURL(file)
      attachmentUrlsRef.current.add(preview)
      return { file, preview }
    })])
  }

  function removeFile(index: number) {
    setAttachments((current) => {
      const item = current[index]
      if (item) {
        URL.revokeObjectURL(item.preview)
        attachmentUrlsRef.current.delete(item.preview)
      }
      return current.filter((_, itemIndex) => itemIndex !== index)
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !kind) return
    setBusy(true)
    setError(null)
    setAttachmentWarning(null)
    setUploadProgress(attachments.length ? `Preparing ${attachments.length} attachment${attachments.length === 1 ? '' : 's'}…` : '')
    try {
      const result = await submitProductFeedback({
        kind,
        title,
        category,
        severity: kind === 'bug' ? severity : null,
        description,
        reproductionSteps,
        expectedBehavior,
        actualBehavior,
        pagePath: location.pathname,
        attachments: attachments.map((item) => item.file),
        onAttachmentProgress: (current, total) => setUploadProgress(`Uploading attachment ${current} of ${total}…`),
      })
      setTicketId(result.ticketId)
      setAttachmentWarning(result.attachmentWarning)
      setSent(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your feedback could not be sent. Please try again.')
    } finally {
      setBusy(false)
      setUploadProgress('')
    }
  }

  return <>
    <section className={`${card} overflow-hidden`}>
      <div className="border-l-2 border-accent px-4 py-4 sm:px-5">
        <p className="text-[10px] font-semibold tracking-[0.16em] text-accent-soft">HELP SHAPE APX</p>
        <h2 className="mt-2 text-lg font-semibold text-ink">See something? Tell us.</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Help our beta team find problems and make APX better for every player.</p>
        <button type="button" onClick={() => setOpen(true)} className={`${primaryButton} mt-4 w-full`}>
          <Bug size={15} /> Report or suggest <Send size={14} />
        </button>
      </div>
    </section>

    {open ? <Modal title={sent ? 'Thanks for helping improve APX' : kind ? kind === 'bug' ? 'Report a bug' : 'Suggest an idea' : 'Help improve APX'} onClose={close} panelClassName="apx-feedback-dialog apx-feedback-dialog-enter" containerClassName="apx-feedback-dialog-container">
      {sent ? <div className="py-5 text-center">
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-accent-muted text-accent-soft"><Check size={20} /></span>
        <h2 className="mt-4 text-base font-semibold text-ink">Feedback sent</h2>
        {ticketId ? <p className="mt-1 text-sm font-medium text-accent-soft">{ticketId}</p> : null}
        <p className="mt-2 text-sm leading-6 text-muted">Thanks. Your note is in the APX team’s feedback queue.</p>
        {attachmentWarning ? <p role="status" className="mt-3 text-xs leading-5 text-amber-200">{attachmentWarning}</p> : null}
        <button type="button" onClick={close} className={`${primaryButton} mt-5`}>Done</button>
      </div> : !kind ? <div className="space-y-3">
        <p className="text-sm leading-6 text-muted">Choose what you’d like to send to the APX team.</p>
        <button type="button" onClick={() => setKind('bug')} className={`flex w-full items-center gap-3 rounded-lg border border-line bg-background p-4 text-left transition-colors hover:border-accent/50 hover:bg-accent-muted ${focusRing}`}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent-muted text-accent-soft"><Bug size={17} /></span>
          <span><span className="block text-sm font-medium text-ink">Report a bug</span><span className="mt-1 block text-xs leading-5 text-muted">Tell us what went wrong and how to reproduce it.</span></span>
        </button>
        <button type="button" onClick={() => setKind('idea')} className={`flex w-full items-center gap-3 rounded-lg border border-line bg-background p-4 text-left transition-colors hover:border-accent/50 hover:bg-accent-muted ${focusRing}`}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent-muted text-accent-soft"><Lightbulb size={17} /></span>
          <span><span className="block text-sm font-medium text-ink">Suggest an idea</span><span className="mt-1 block text-xs leading-5 text-muted">Share a feature or improvement you’d like to see.</span></span>
        </button>
      </div> : <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <button type="button" onClick={() => { setKind(null); setError(null) }} className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"><ArrowLeft size={13} />Choose another</button>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-xs text-muted">APX category
            <select className={field} value={category} onChange={(event) => setCategory(event.target.value as FeedbackCategory)}>{categories.map((item) => <option key={item}>{item}</option>)}</select>
          </label>
          {kind === 'bug' ? <label className="block space-y-1.5 text-xs text-muted">Severity
            <select className={field} value={severity} onChange={(event) => setSeverity(event.target.value as BugSeverity)}>{(['Low', 'Normal', 'High', 'Critical'] as const).map((item) => <option key={item}>{item}</option>)}</select>
          </label> : null}
        </div>
        <label className="block space-y-1.5 text-xs text-muted">{kind === 'bug' ? 'Short issue title' : 'Suggestion title'}
          <input className={field} required minLength={5} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder={kind === 'bug' ? 'What went wrong?' : 'What should APX add?'} />
        </label>
        <label className="block space-y-1.5 text-xs text-muted">Description
          <textarea className={`${field} min-h-24 resize-y`} required minLength={10} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={kind === 'bug' ? 'Explain the issue and its impact.' : 'Describe the feature and who it would help.'} />
        </label>
        {kind === 'bug' ? <>
          <label className="block space-y-1.5 text-xs text-muted">Steps to reproduce <span className="text-subtle">· optional</span>
            <textarea className={`${field} min-h-16 resize-y`} maxLength={3000} value={reproductionSteps} onChange={(event) => setReproductionSteps(event.target.value)} placeholder={'1. Open…\n2. Select…\n3. The issue appears…'} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs text-muted">Expected behavior <span className="text-subtle">· optional</span><textarea className={`${field} min-h-16 resize-y`} maxLength={1000} value={expectedBehavior} onChange={(event) => setExpectedBehavior(event.target.value)} /></label>
            <label className="block space-y-1.5 text-xs text-muted">Actual behavior <span className="text-subtle">· optional</span><textarea className={`${field} min-h-16 resize-y`} maxLength={1000} value={actualBehavior} onChange={(event) => setActualBehavior(event.target.value)} /></label>
          </div>
        </> : null}
        <div className="space-y-2">
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-xs text-muted transition hover:text-ink ${focusRing}`}>
            <Paperclip size={14} /> Add screenshots or recording <span className="text-subtle">· up to 5 files, 25 MiB each</span>
            <input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = '' }} />
          </label>
          {attachments.length ? <ul className="grid gap-2 sm:grid-cols-2">
            {attachments.map((item, index) => <li key={`${item.file.name}:${index}`} className="flex min-w-0 items-center gap-2 rounded-md border border-line bg-background p-2">
              {item.file.type.startsWith('image/') ? <img src={item.preview} alt={`Preview of ${item.file.name}`} className="h-10 w-10 rounded object-cover" /> : <video src={item.preview} aria-label={`Preview of ${item.file.name}`} className="h-10 w-14 rounded bg-black object-cover" />}
              <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{item.file.name}</span>
              <button type="button" aria-label={`Remove ${item.file.name}`} disabled={busy} onClick={() => removeFile(index)} className="rounded p-1 text-muted hover:text-ink"><Trash2 size={13} /></button>
            </li>)}
          </ul> : null}
        </div>
        <div className="rounded-md border border-line/70 bg-background/60 px-3 py-2 text-[10px] leading-4 text-muted">
          Before you submit: APX attaches your account, ticket time, app version, current page, and browser/OS name. Attachments are uploaded only when you choose them. No passwords, tokens, private messages, microphone audio, or automatic screen capture are collected.
        </div>
        {uploadProgress ? <p role="status" className="text-xs text-muted">{uploadProgress}</p> : null}
        {error ? <p role="alert" className="rounded-md border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2 text-xs leading-5 text-rose-200">{error}</p> : null}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={close} disabled={busy} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy || !user} className={primaryButton}><Send size={14} />{busy ? 'Sending…' : 'Send to APX'}</button>
        </div>
      </form>}
    </Modal> : null}
  </>
}
