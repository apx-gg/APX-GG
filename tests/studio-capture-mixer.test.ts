import assert from 'node:assert/strict'
import test from 'node:test'
import { StudioCaptureMixer } from '../src/studio/studioCaptureMixer.ts'

test('multiple audio inputs feed one recording track and are removed independently', async (t) => {
  class Track extends EventTarget {
    readyState = 'live'
    constructor(publicLabel: string) { super(); this.label = publicLabel }
    readonly label: string
    getSettings() { return { deviceId: this.label } }
    stop() { this.readyState = 'ended' }
  }
  class Stream {
    private tracks: Track[]
    constructor(tracks: Track[]) { this.tracks = tracks }
    getAudioTracks() { return this.tracks }
    getTracks() { return this.tracks }
  }
  class AudioNode {
    connections = new Set<AudioNode>()
    connect(node: AudioNode) { this.connections.add(node) }
    disconnect() { this.connections.clear() }
  }
  const output = new Track('mix')
  const sources: AudioNode[] = []
  class Context {
    resume() { return Promise.resolve() }
    close() { return Promise.resolve() }
    createMediaStreamDestination() { return { stream: new Stream([output]) } }
    createGain() {
      const gain = { value: 1, setTargetAtTime(value: number) { gain.value = value } }
      return Object.assign(new AudioNode(), { gain, context: { currentTime: 0 } })
    }
    createAnalyser() {
      return Object.assign(new AudioNode(), { fftSize: 512, getFloatTimeDomainData(samples: Float32Array) { samples.fill(0.5) } })
    }
    createMediaStreamSource() {
      const source = new AudioNode()
      sources.push(source)
      return source
    }
  }
  const first = new Track('USB microphone')
  const second = new Track('Line in')
  t.mock.getter(globalThis, 'navigator', () => ({
    mediaDevices: { getUserMedia: async ({ audio }: { audio: { deviceId: { exact: string } } }) => new Stream([audio.deviceId.exact === 'usb' ? first : second]) },
  }))
  const audioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  const mediaStream = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream')
  Object.defineProperty(globalThis, 'AudioContext', { value: Context, configurable: true })
  Object.defineProperty(globalThis, 'MediaStream', { value: Stream, configurable: true })
  t.after(() => {
    if (audioContext) Object.defineProperty(globalThis, 'AudioContext', audioContext)
    else Reflect.deleteProperty(globalThis, 'AudioContext')
    if (mediaStream) Object.defineProperty(globalThis, 'MediaStream', mediaStream)
    else Reflect.deleteProperty(globalThis, 'MediaStream')
  })

  const mixer = new StudioCaptureMixer()
  const onEnded = t.mock.fn()
  await mixer.enableMicrophone('usb', 1, onEnded)
  await mixer.enableMicrophone('line', 1, onEnded)
  assert.deepEqual(mixer.microphoneInputs.map(({ id }) => id), ['usb', 'line'])
  assert.deepEqual(mixer.recordingTracks, [output])
  const firstGain = [...sources[0].connections][0]
  const secondGain = [...sources[1].connections][0]
  assert.notEqual(firstGain, secondGain)
  assert.equal([...[...firstGain.connections][0].connections][0], [...[...secondGain.connections][0].connections][0])
  assert.deepEqual(mixer.getMicrophoneLevels('line'), { peak: 0.5, rms: 0.5 })
  mixer.setMicrophoneMix('line', { volume: 0.65, muted: true })
  assert.equal('gain' in secondGain && (secondGain.gain as { value: number }).value, 0)
  assert.deepEqual(mixer.microphoneInputs[1], { id: 'line', label: 'Line in', volume: 0.65, muted: true })
  mixer.setMicrophoneMix('line', { volume: 0.65, muted: false })
  assert.equal('gain' in secondGain && (secondGain.gain as { value: number }).value, 0.65)

  mixer.disableMicrophone('usb')
  assert.equal(first.readyState, 'ended')
  assert.equal(second.readyState, 'live')
  assert.equal(sources[0].connections.size, 0)
  assert.equal(sources[1].connections.size, 1)
  assert.deepEqual(mixer.recordingTracks, [output])

  second.stop()
  second.dispatchEvent(new Event('ended'))
  assert.equal(onEnded.mock.callCount(), 1)
  assert.deepEqual(mixer.microphoneInputs, [])
  assert.deepEqual(mixer.recordingTracks, [])
  await mixer.close()
})
