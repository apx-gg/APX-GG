import { useEffect, useState } from 'react'
import { desktopBridge } from '../platform/desktop.ts'
import type { StudioAudioEndpoint, StudioSettings } from './types.ts'

type NativeAudioSettings = Pick<StudioSettings, 'nativeAudio' | 'nativeInputDevice' | 'nativeOutputDevice'>

export function StudioNativeAudioControls({ settings, disabled, onChange, selectClass }: {
  settings: NativeAudioSettings
  disabled: boolean
  onChange: (patch: Partial<NativeAudioSettings>) => void
  selectClass: string
}) {
  const [endpoints, setEndpoints] = useState<StudioAudioEndpoint[] | undefined>()
  const [request, setRequest] = useState(0)
  const wantsAudio = settings.nativeAudio !== 'none'

  useEffect(() => {
    if (!wantsAudio || !desktopBridge.isAvailable) return
    let live = true
    const refresh = (force: boolean) => {
      void desktopBridge.studio.audioEndpoints(force).then((devices) => {
        if (live) setEndpoints(devices)
      }).catch(() => { if (live) setEndpoints(undefined) })
    }
    const devicesChanged = () => refresh(true)
    refresh(request > 0)
    navigator.mediaDevices?.addEventListener('devicechange', devicesChanged)
    return () => { live = false; navigator.mediaDevices?.removeEventListener('devicechange', devicesChanged) }
  }, [wantsAudio, request])

  const input = settings.nativeAudio.includes('mic')
  const output = settings.nativeAudio.includes('system')
  return <div className="grid gap-2 text-muted">
    <label className="block">Native audio
      <select className={selectClass} disabled={disabled} value={settings.nativeAudio}
        onChange={(event) => onChange({ nativeAudio: event.target.value as NativeAudioSettings['nativeAudio'] })}>
        <option value="none">No audio</option><option value="system">System audio</option>
        <option value="mic">Microphone</option><option value="system+mic">System and microphone</option>
      </select>
    </label>
    {output && <EndpointSelect label="System audio device" direction="output" endpoints={endpoints} selected={settings.nativeOutputDevice}
      disabled={disabled} selectClass={selectClass} onChange={(nativeOutputDevice) => onChange({ nativeOutputDevice })} />}
    {input && <EndpointSelect label="Recording microphone" direction="input" endpoints={endpoints} selected={settings.nativeInputDevice}
      disabled={disabled} selectClass={selectClass} onChange={(nativeInputDevice) => onChange({ nativeInputDevice })} />}
    {wantsAudio && <button type="button" disabled={disabled} className="w-fit text-xs underline underline-offset-2" onClick={() => setRequest((value) => value + 1)}>Refresh audio devices</button>}
  </div>
}

function EndpointSelect({ label, direction, endpoints, selected, disabled, selectClass, onChange }: {
  label: string
  direction: StudioAudioEndpoint['direction']
  endpoints?: StudioAudioEndpoint[]
  selected: string | null
  disabled: boolean
  selectClass: string
  onChange: (value: string | null) => void
}) {
  const eligible = endpoints?.filter((endpoint) => endpoint.direction === direction) ?? []
  const unavailable = selected && !eligible.some((endpoint) => endpoint.id === selected)
  return <label className="block">{label}
    <select className={selectClass} disabled={disabled} value={selected ?? ''} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">Windows default</option>
      {unavailable && <option value={selected}>Previously selected device · unavailable</option>}
      {eligible.map(({ id, name, multimediaDefault }) => <option key={id} value={id}>{name}{multimediaDefault ? ' · Windows default' : ''}</option>)}
    </select>
  </label>
}
