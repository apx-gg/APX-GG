import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { focusRing } from '../styles/ui.ts'

export function Modal({
  title,
  onClose,
  children,
  panelClassName = '',
  containerClassName = '',
}: {
  title: string
  onClose: () => void
  children: ReactNode
  panelClassName?: string
  containerClassName?: string
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    panelRef.current?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${containerClassName}`}>
      <div className="absolute inset-0 bg-black/65 apx-modal-enter" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`relative z-10 flex max-h-[min(720px,calc(100dvh-2rem))] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl outline-none apx-modal-enter ${panelClassName}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button
            type="button"
            className={`grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-ink ${focusRing}`}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
      </div>
    </div>
  )
}
