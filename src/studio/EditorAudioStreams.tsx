import { useEffect, useState } from 'react'
import { desktopBridge } from '../platform/desktop.ts'
import type { StudioAudioStream } from './editorTypes.ts'

const previewSeconds = 30

export function EditorAudioStreams({ source, duration }: { source: string; duration: number }) {
  const [streams, setStreams] = useState<StudioAudioStream[] | null | undefined>(undefined)
  const [selected, setSelected] = useState(0)
  const [position, setPosition] = useState(0)
  const [waveform, setWaveform] = useState<{ stream: number; start: number; values: number[] | null }>()
  const start = Math.max(0, Math.min(position, duration - 0.01))
  const seconds = Math.min(previewSeconds, duration - start)

  useEffect(() => {
    let live = true
    void desktopBridge.studio.audioStreams(source).then((result) => {
      if (live) setStreams(result)
    }).catch(() => { if (live) setStreams(null) })
    return () => { live = false }
  }, [source])

  const stream = streams?.[selected]
  useEffect(() => {
    if (!stream || seconds <= 0) return
    let live = true
    const timer = window.setTimeout(() => {
      void desktopBridge.studio.waveform(source, start, seconds, 96, stream.index).then((values) => {
        if (live) setWaveform({ stream: stream.index, start, values })
      }).catch(() => { if (live) setWaveform({ stream: stream.index, start, values: null }) })
    }, 200)
    return () => { live = false; window.clearTimeout(timer) }
  }, [seconds, source, start, stream])

  if (streams === undefined) return <p role="status">Reading audio streams…</p>
  if (streams === null) return <p role="status">Audio stream inspection is unavailable for this source.</p>
  if (!stream) return <p role="status">This file contains no supported audio streams.</p>

  const sample = waveform?.stream === stream.index && waveform.start === start ? waveform : undefined
  const silence = sample?.values?.every((value) => value <= 0.0001)
  return <div className="grid gap-2">
    <label>Embedded audio stream
      <select className="apx-editor-select block w-full" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
        {streams.map(({ index, label, codec, channels }) => <option key={index} value={index}>
          {index + 1}. {label} · {codec}{channels ? ` · ${channels} ch` : ''}
        </option>)}
      </select>
    </label>
    {duration > previewSeconds && <label>Start at second
      <input className="apx-editor-input block w-full" type="number" min={0} max={Math.floor(duration - .01)} value={position}
        onChange={(event) => setPosition(Math.max(0, Math.min(Math.floor(duration - .01), Number(event.currentTarget.value) || 0)))} />
    </label>}
    {sample?.values ? <div className="apx-editor-stream-peaks" role="img"
      aria-label={`${silence ? 'Silent audio' : 'Decoded waveform'} for audio stream ${stream.index + 1}`}>
      {sample.values.map((peak, index) => <i key={index} aria-hidden="true" style={{ height: `${peak * 100}%` }} />)}
    </div> : <p role="status">{sample ? 'Waveform unavailable for this range.' : 'Decoding waveform…'}</p>}
    <p className="text-muted">{silence ? 'Silence · ' : ''}{start.toFixed(1)}–{(start + seconds).toFixed(1)} seconds in source</p>
    <p className="text-muted">Playback and export use the project’s current audio mix.</p>
  </div>
}
