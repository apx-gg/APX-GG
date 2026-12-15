type Channel = 'system' | 'microphone'
type Input = { gain: GainNode; meter: AnalyserNode; samples: Float32Array<ArrayBuffer> }
type Microphone = Input & { track: MediaStreamTrack; source: MediaStreamAudioSourceNode; volume: number; muted: boolean }

export class StudioCaptureMixer {
  private context: AudioContext | null = null
  private destination: MediaStreamAudioDestinationNode | null = null
  private inputs: Partial<Record<Channel, Input>> = {}
  private systemSource: MediaStreamAudioSourceNode | null = null
  private microphones = new Map<string, Microphone>()
  private monitor = false

  private disconnect(channel: Channel) {
    const input = this.inputs[channel]
    if (!input) return
    input.gain.disconnect()
    input.meter.disconnect()
    delete this.inputs[channel]
  }

  private async resumeContext() {
    if (!this.context) {
      this.context = new AudioContext()
      this.destination = this.context.createMediaStreamDestination()
    }
    const context = this.context
    await context.resume()
    if (this.context !== context || !this.destination) throw new Error('The recording mixer was closed.')
    return context
  }

  private createInput(context: AudioContext, target: AudioNode, volume: number): Input {
    const gain = context.createGain()
    gain.gain.value = volume
    const meter = context.createAnalyser()
    meter.fftSize = 512
    gain.connect(meter)
    meter.connect(target)
    return { gain, meter, samples: new Float32Array(meter.fftSize) }
  }

  async setSystem(stream: MediaStream, volume: number) {
    if (stream.getAudioTracks().length) {
      const context = await this.resumeContext()
      const source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
      this.setMonitoring(false)
      this.clearSystem()
      this.inputs.system = this.createInput(context, this.destination!, volume)
      source.connect(this.inputs.system.gain)
      this.systemSource = source
    } else this.clearSystem()
  }

  clearSystem() {
    this.systemSource?.disconnect()
    this.systemSource = null
    this.disconnect('system')
  }

  async enableMicrophone(deviceId: string, volume: number, onEnded: (label: string) => void, settings = { volume: 1, muted: false }) {
    if (this.microphones.has(deviceId)) return deviceId
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      video: false,
    })
    try {
      const track = stream.getAudioTracks()[0]
      const context = await this.resumeContext()
      if (!track || track.readyState !== 'live') throw new Error('The selected microphone did not provide audio.')
      const physicalId = track.getSettings().deviceId
      if (this.microphones.has(deviceId) || (physicalId && [...this.microphones.values()].some((mic) => mic.track.getSettings().deviceId === physicalId))) {
        throw new Error('This audio input is already added.')
      }
      const source = context.createMediaStreamSource(stream)
      this.inputs.microphone ??= this.createInput(context, this.destination!, volume)
      const input = this.createInput(context, this.inputs.microphone.gain, settings.muted ? 0 : settings.volume)
      source.connect(input.gain)
      this.microphones.set(deviceId, { track, source, ...input, ...settings })
      track.addEventListener('ended', () => {
        if (this.microphones.get(deviceId)?.track !== track) return
        this.disableMicrophone(deviceId)
        onEnded(track.label)
      }, { once: true })
      return deviceId
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop())
      throw error
    }
  }

  disableMicrophone(deviceId: string) {
    const microphone = this.microphones.get(deviceId)
    if (!microphone) return
    microphone.source.disconnect()
    microphone.gain.disconnect()
    microphone.meter.disconnect()
    microphone.track.stop()
    this.microphones.delete(deviceId)
    if (this.microphones.size) return
    this.setMonitoring(false)
    this.disconnect('microphone')
  }

  get microphoneActive() {
    return this.microphones.size > 0
  }

  get microphoneInputs() {
    return Array.from(this.microphones, ([id, { track, volume, muted }]) => ({ id, label: track.label, volume, muted }))
  }

  setMicrophoneMix(id: string, settings: { volume: number; muted: boolean }) {
    const input = this.microphones.get(id)
    if (!input) return
    input.volume = settings.volume
    input.muted = settings.muted
    input.gain.gain.setTargetAtTime(input.muted ? 0 : input.volume, input.gain.context.currentTime, .015)
  }

  getMicrophoneLevels(id: string) {
    const input = this.microphones.get(id)
    if (!input) return null
    input.meter.getFloatTimeDomainData(input.samples)
    let squares = 0
    let peak = 0
    for (const sample of input.samples) {
      squares += sample * sample
      peak = Math.max(peak, Math.abs(sample))
    }
    return { peak, rms: Math.sqrt(squares / input.samples.length) }
  }

  get monitoring() {
    return this.monitor
  }

  setMonitoring(enabled: boolean) {
    if (enabled === this.monitor) return
    const mic = this.inputs.microphone
    if (enabled && (!mic || !this.context || this.inputs.system)) throw new Error('Enable the microphone and turn off shared system audio before monitoring.')
    if (mic && this.context) {
      if (enabled) mic.gain.connect(this.context.destination)
      else mic.gain.disconnect(this.context.destination)
    }
    this.monitor = enabled
  }

  setLevel(channel: Channel, volume: number) {
    const input = this.inputs[channel]
    if (input) input.gain.gain.setTargetAtTime(volume, input.gain.context.currentTime, .015)
  }

  getLevel(channel: Channel) {
    const input = this.inputs[channel]
    if (!input) return null
    input.meter.getFloatTimeDomainData(input.samples)
    let sum = 0
    for (const sample of input.samples) sum += sample * sample
    return Math.min(1, Math.sqrt(sum / input.samples.length) * 4)
  }

  get recordingTracks() {
    return this.inputs.system || this.inputs.microphone ? this.destination?.stream.getAudioTracks() ?? [] : []
  }

  async close() {
    this.clearSystem()
    for (const id of this.microphones.keys()) this.disableMicrophone(id)
    const context = this.context
    this.context = null
    this.destination = null
    if (context && context.state !== 'closed') await context.close().catch(() => undefined)
  }
}
