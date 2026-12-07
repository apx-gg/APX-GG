import { Check, Clapperboard, House, MessageSquare } from 'lucide-react'
import { useAuth } from '../context/AuthContext.tsx'
import { setNavigationMode, useNavigationMode, type NavigationMode } from '../layout/navigationPreference.ts'

const modes = [
  { mode: 'always-visible', title: 'Always visible', description: 'Keep the icon rail within reach at all times.' },
  { mode: 'focus-mode', title: 'Focus mode', description: 'Hide the rail while you work. Hover near the left edge to reveal it.' },
  { mode: 'normal', title: 'Normal icon rail', description: 'Use the original APX sidebar with icons and labels.' },
] satisfies { mode: NavigationMode; title: string; description: string }[]

export function WorkspaceNavigationSettings({ name = 'apx-workspace-navigation', setup = false }: { name?: string; setup?: boolean }) {
  const { user } = useAuth()
  const navigationMode = useNavigationMode(user?.id)
  const helpId = `${name}-help`
  return <fieldset className="mt-5 min-w-0" aria-describedby={helpId}>
    <legend className="text-sm font-semibold">Workspace &amp; Navigation</legend>
    <p id={helpId} className="mt-1 text-sm text-muted">Make APX work the way you do.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      {modes.map(({ mode, title, description }) => (
        <label key={mode} className="apx-navigation-choice apx-app-glass">
          <input className="sr-only" type="radio" name={name} value={mode}
            checked={navigationMode === mode} onChange={() => setNavigationMode(mode, user?.id)} />
          <span className="apx-navigation-choice-preview" data-mode={mode} aria-hidden="true">
            <span className="apx-navigation-preview-rail"><House size={10} /><MessageSquare size={10} /><Clapperboard size={10} /></span>
            <span className="apx-navigation-preview-pane"><span /><span /><span /></span>
          </span>
          <span className="flex items-center justify-between gap-2 text-sm font-medium">
            {title}<span className="apx-navigation-choice-check" aria-hidden="true"><Check size={12} /></span>
          </span>
          <span className="text-xs leading-5 text-muted">{description}</span>
        </label>
      ))}
    </div>
    {setup ? <p className="mt-3 text-xs leading-5 text-muted">You can change this any time in Settings → Appearance → Workspace &amp; Navigation.</p> : null}
  </fieldset>
}
