import { useEffect, useRef, useState } from 'react'
import type { ScreenSourcePickerRequest } from '../live/types/screenShare.ts'
import { desktopBridge } from '../platform/desktop.ts'

export function StudioSourcePicker({ onError }: { onError: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<string | null>(null)
  const [request, setRequest] = useState<ScreenSourcePickerRequest | null>(null)
  const [includeSystemAudio, setIncludeSystemAudio] = useState(false)

  useEffect(() => {
    const unsubscribe = desktopBridge.capture.onSourcePickerRequest((next) => {
      if (next.purpose !== 'studio' && next.purpose !== 'studio-layer') return
      pending.current = next.requestId
      setIncludeSystemAudio(false)
      setRequest(next)
      dialog.current?.showModal()
    })
    return () => {
      unsubscribe()
      if (pending.current) void desktopBridge.capture.resolveSourcePicker(pending.current, null).catch(() => undefined)
    }
  }, [])

  function respond(sourceId: string | null) {
    const requestId = pending.current
    if (!requestId) return
    pending.current = null
    dialog.current?.close()
    setRequest(null)
    void desktopBridge.capture.resolveSourcePicker(requestId, sourceId, includeSystemAudio).catch((error: unknown) => {
      onError(error instanceof Error ? error.message : 'Could not select a recording source.')
    })
  }

  return <dialog ref={dialog} aria-labelledby="studio-source-heading" onCancel={(event) => {
    event.preventDefault()
    respond(null)
  }} className="m-auto max-h-[85vh] w-[min(42rem,94vw)] overflow-y-auto rounded-xl border border-line bg-card p-5 text-ink backdrop:bg-black/75">
    <h2 id="studio-source-heading" className="text-base font-semibold">Choose a recording source</h2>
    <p className="mt-1 text-xs text-muted">Select your game window or the display it’s running on.</p>
    {request?.systemAudioAvailable ? <label className="my-3 flex items-center gap-2 text-xs">
      <input type="checkbox" checked={includeSystemAudio} onChange={(event) => setIncludeSystemAudio(event.target.checked)} />
      Include system audio from all apps
    </label> : null}
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {request?.sources.map((source) => <button key={source.id} type="button" onClick={() => respond(source.id)} className="overflow-hidden rounded-md border border-line bg-background text-left hover:border-accent focus-visible:outline-accent">
        {source.thumbnailDataUrl ? <img src={source.thumbnailDataUrl} alt="" className="aspect-video w-full object-contain" /> : null}
        <span className="block truncate p-2 text-xs" title={source.title}>{source.title}</span>
      </button>)}
    </div>
    <button type="button" className="apx-studio-tool-button mt-4" onClick={() => respond(null)}>Cancel</button>
  </dialog>
}
