import { useRef, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { Modal } from '../components/Modal.tsx'
import { imageProjectThumbnail } from './editorThumbnail.ts'

export function NewProjectDialog({ initialName = '', onCreate, onClose }: {
  initialName?: string
  onCreate: (name: string, thumbnail?: string) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(initialName)
  const [thumbnail, setThumbnail] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const fileRequest = useRef(0)

  async function chooseThumbnail(file: File) {
    const request = ++fileRequest.current
    setError('')
    setReading(true)
    try {
      const image = await imageProjectThumbnail(file)
      if (request === fileRequest.current) setThumbnail(image)
    } catch {
      if (request === fileRequest.current) setError('Studio couldn’t read that image. Choose a supported image file.')
    } finally {
      if (request === fileRequest.current) setReading(false)
    }
  }

  return <Modal title="New project" onClose={() => { if (!busy) onClose() }} containerClassName="z-[125]">
    <form className="grid gap-4" onSubmit={async (event) => {
      event.preventDefault()
      if (busy || reading) return
      setBusy(true)
      setError('')
      try { await onCreate(name.trim() || 'Untitled project', thumbnail) }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'The project could not be created.') }
      finally { setBusy(false) }
    }}>
      <label className="grid gap-1.5 text-sm">Project name
        <input className="apx-editor-input" value={name} placeholder="Untitled project" maxLength={80} onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid aspect-video w-28 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-background text-muted">
          {thumbnail ? <img src={thumbnail} className="size-full object-cover" alt="Project thumbnail preview" /> : <ImagePlus size={18} />}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <label className="grid gap-1 text-xs font-medium">Custom thumbnail <span className="sr-only">(optional)</span>
            <input className="text-xs text-muted file:mr-2 file:rounded file:border-0 file:bg-accent-muted file:px-2 file:py-1 file:text-ink"
              type="file" accept="image/*" disabled={busy} onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) void chooseThumbnail(file)
              }} />
          </label>
          {thumbnail ? <button type="button" disabled={busy || reading} className="text-xs text-accent-soft" onClick={() => setThumbnail(undefined)}>Use a video frame instead</button> :
            <p className="text-xs text-muted">Optional. Studio can use a frame from your first video.</p>}
        </div>
      </div>
      {error ? <p className="text-xs text-rose-300" role="alert">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button type="button" className="apx-studio-tool-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="apx-studio-primary-button" disabled={busy || reading}>{busy ? 'Creating…' : 'Create project'}</button>
      </div>
    </form>
  </Modal>
}
