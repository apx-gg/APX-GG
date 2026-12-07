import { recommendStudioOutput } from './recordingProfile.ts'
import { supportsRecordingCodec } from './desktopRecorder.ts'
import { STUDIO_OUTPUT_HEIGHTS, type StudioOutput, type StudioSnapshot } from './types.ts'

type Props = {
  snapshot: Pick<StudioSnapshot, 'settings' | 'system'>
  disabled: boolean
  onChange: (output: StudioOutput | null) => void
}

export function StudioOutputControls({ snapshot, disabled, onChange }: Props) {
  const { settings, system } = snapshot
  const recommended = recommendStudioOutput(system, settings.performancePreference)
  const output = settings.output ?? recommended
  const selectClass = 'apx-studio-select mt-1 block w-full'
  return <fieldset disabled={disabled} className="grid gap-2 p-3 text-[0.625rem] text-muted">
    <label>Output mode
      <select className={selectClass} value={settings.output ? 'manual' : 'auto'} onChange={(event) => onChange(event.target.value === 'auto' ? null : recommended)}>
        <option value="auto">Auto · match this PC</option>
        <option value="manual">Manual</option>
      </select>
    </label>
    {settings.output ? <>
      <label>Resolution cap
        <select className={selectClass} value={output.height} onChange={(event) => onChange({ ...output, height: Number(event.target.value) as StudioOutput['height'] })}>
          {STUDIO_OUTPUT_HEIGHTS.map((height) => <option key={height} value={height}>{height}p</option>)}
        </select>
      </label>
      <label>Frame rate
        <select className={selectClass} value={output.frameRate} onChange={(event) => onChange({ ...output, frameRate: Number(event.target.value) as StudioOutput['frameRate'] })}>
          <option value={30}>30 fps</option><option value={60}>60 fps</option>
        </select>
      </label>
      <label>Video bitrate
        <select className={selectClass} value={output.bitrateMbps} onChange={(event) => onChange({ ...output, bitrateMbps: Number(event.target.value) })}>
          {[...new Set([4, 8, 12, 16, 22, 32, 45, 55, 80, output.bitrateMbps])].sort((a, b) => a - b).map((bitrate) => <option key={bitrate} value={bitrate}>{bitrate} Mbps</option>)}
        </select>
      </label>
      <label>Codec
        <select className={selectClass} value={output.codec} onChange={(event) => onChange({ ...output, codec: event.target.value as StudioOutput['codec'] })}>
          <option value="auto">Automatic</option>
          {([['h264', 'H.264 · MP4'], ['vp8', 'VP8 · WebM'], ['vp9', 'VP9 · WebM']] as const).map(([codec, label]) => {
            const available = supportsRecordingCodec(codec)
            return <option key={codec} value={codec} disabled={!available}>{label}{available ? '' : ' · unavailable'}</option>
          })}
        </select>
      </label>
    </> : <p className="leading-4">{output.height}p · {output.frameRate} fps · {output.bitrateMbps} Mbps target</p>}
    <p className="leading-4 text-muted">Chromium manages the encoder. Studio reports the active recording format.</p>
  </fieldset>
}
