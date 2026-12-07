import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { WorkspaceNavigationSettings } from '../components/WorkspaceNavigationSettings.tsx'
import { Sidebar } from './Sidebar.tsx'
import type { NavigationMode } from './navigationPreference.ts'

const revealWidth = 56

export function WorkspaceNavigation({ mode, destinations, showRailNotifications }: {
  mode: NavigationMode
  destinations: ReadonlyMap<string, string>
  showRailNotifications: boolean
}) {
  const { key } = useLocation()
  const [open, setOpen] = useState(false)
  const rail = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const preferences = useRef<HTMLDialogElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const cancel = () => { window.clearTimeout(timer.current); timer.current = undefined }
  const dismiss = () => { cancel(); setOpen(false) }
  const reveal = (focus: boolean) => {
    cancel()
    setOpen(true)
    if (focus) requestAnimationFrame(() => rail.current?.querySelector<HTMLElement>('nav a')?.focus())
  }
  const isFloating = mode === 'focus-mode'

  useEffect(() => {
    dismiss()
    return cancel
  }, [key, mode])

  useEffect(() => {
    if (!isFloating) return
    let dragging = false
    const beginDrag = () => { dragging = true; cancel() }
    const endDrag = () => { dragging = false }
    const trackEdge = (event: PointerEvent) => {
      if (open) {
        if (event.clientX > revealWidth && event.target instanceof Node && !rail.current?.contains(event.target) && timer.current === undefined) {
          scheduleDismiss()
        }
        return
      }
      if (dragging || event.pointerType !== 'mouse' || event.buttons || event.clientX > revealWidth) {
        cancel()
        return
      }
      timer.current ??= window.setTimeout(() => { timer.current = undefined; setOpen(true) }, 100)
    }
    window.addEventListener('pointermove', trackEdge, true)
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('dragstart', beginDrag, true)
    window.addEventListener('dragend', endDrag, true)
    window.addEventListener('blur', cancel)
    document.documentElement.addEventListener('pointerleave', cancel)
    const onEscape = (event: KeyboardEvent) => {
      if (open && event.key === 'Escape' && !event.defaultPrevented) dismiss()
    }
    window.addEventListener('keydown', onEscape)
    return () => {
      cancel()
      window.removeEventListener('pointermove', trackEdge, true)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('dragstart', beginDrag, true)
      window.removeEventListener('dragend', endDrag, true)
      window.removeEventListener('blur', cancel)
      document.documentElement.removeEventListener('pointerleave', cancel)
      window.removeEventListener('keydown', onEscape)
    }
  }, [isFloating, open])

  function scheduleDismiss() {
    cancel()
    if (!isFloating) return
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      if (!rail.current?.matches(':hover') && !rail.current?.contains(document.activeElement)) setOpen(false)
    }, 250)
  }

  if (mode === 'normal') return <Sidebar destinations={destinations} />

  return <>
    {isFloating ? <>
      <button ref={trigger} type="button" className="apx-nav-reveal" aria-label={open ? 'Hide navigation' : 'Show navigation'}
        aria-expanded={open} aria-controls="apx-primary-sidebar"
        onClick={() => open ? dismiss() : reveal(true)} />
    </> : null}
    <div ref={rail} className={isFloating ? 'apx-nav-rail apx-nav-floating' : 'apx-nav-rail apx-nav-docked'}
      data-open={!isFloating || open} inert={isFloating && !open}
      onPointerEnter={cancel} onPointerLeave={scheduleDismiss}
      onFocusCapture={cancel} onBlurCapture={scheduleDismiss}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isFloating) return
        event.stopPropagation()
        dismiss()
        trigger.current?.focus()
      }}>
      <Sidebar compact destinations={destinations} showNotifications={showRailNotifications}
        onNavigate={dismiss} onNavigationSettings={() => preferences.current?.showModal()} />
    </div>
    <dialog ref={preferences} className="apx-navigation-dialog" aria-label="Workspace & Navigation">
      <WorkspaceNavigationSettings name="apx-quick-workspace-navigation" />
      <form method="dialog" className="mt-4 flex justify-end"><button className="rounded-md border border-line px-3 py-1.5 text-sm">Done</button></form>
    </dialog>
  </>
}
