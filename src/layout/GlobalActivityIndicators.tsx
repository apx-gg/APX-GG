import { useEffect, useState, useSyncExternalStore } from 'react'
import { desktopRecorder } from '../studio/desktopRecorder.ts'
import { desktopBridge } from '../platform/desktop.ts'
import { getWorkspaceActivity, subscribeWorkspaceActivity } from './workspaceActivity.ts'

export function GlobalActivityIndicators() {
  const activities = useSyncExternalStore(subscribeWorkspaceActivity, getWorkspaceActivity)
  const [recording, setRecording] = useState(desktopRecorder.getRecordingState)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!desktopBridge.isAvailable) return
    const sync=()=>setRecording(desktopRecorder.getRecordingState())
    sync()
    window.addEventListener('apx-studio-changed',sync)
    return ()=>window.removeEventListener('apx-studio-changed',sync)
  }, [])
  useEffect(()=>{
    if(desktopBridge.isAvailable)desktopBridge.studio.resources().resourceActivity('compatibility',recording)
  },[recording])
  if (!activities.length && recording === 'idle' && !error) return null
  return <aside className="apx-workspace-activities" aria-label="Ongoing activities">
    {recording !== 'idle' ? <div className="apx-app-glass">
      <span>{recording === 'buffering' ? 'Replay buffer' : recording === 'paused' ? 'Recording paused' : 'Recording'}</span>
      <button type="button" onClick={() => {
        setError('')
        void desktopRecorder.stopRecording().catch((cause) => setError(cause instanceof Error ? cause.message : 'Recording could not be stopped.'))
      }}>Stop</button>
    </div> : null}
    {activities.map(({ key, label, stop }) => <div key={key} className="apx-app-glass">
      <span>{label}</span>{stop ? <button type="button" onClick={stop} aria-label={`Stop ${label}`}>Stop</button> : null}
    </div>)}
    {error ? <div role="alert" className="apx-app-glass">{error}</div> : null}
  </aside>
}
