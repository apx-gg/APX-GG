type Channel = 'system' | 'microphone'
type Input = { source: MediaStreamAudioSourceNode; gain: GainNode; meter: AnalyserNode; samples: Float32Array<ArrayBuffer> }

export class StudioCaptureMixer {
  private context: AudioContext | null = null
  private destination: MediaStreamAudioDestinationNode | null = null
  private inputs: Partial<Record<Channel, Input>> = {}
  private microphone: MediaStream | null = null
  private monitor = false

  private disconnect(channel: Channel) {
    const input = this.inputs[channel]
    if (!input) return
    input.source.disconnect()
    input.gain.disconnect()
    input.meter.disconnect()
    delete this.inputs[channel]
  }

  private async attach(channel: Channel, stream: MediaStream, volume: number) {
    if (!this.context) {
      this.context = new AudioContext()
      this.destination = this.context.createMediaStreamDestination()
    }
    const context = this.context
    await context.resume()
    if (this.context !== context || !this.destination) throw new Error('The recording mixer was closed.')
    const source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
    const gain = context.createGain()
    gain.gain.value = volume
    const meter = context.createAnalyser()
    meter.fftSize = 512
    source.connect(gain)
    gain.connect(meter)
    meter.connect(this.destination)
    this.disconnect(channel)
    this.inputs[channel] = { source, gain, meter, samples: new Float32Array(meter.fftSize) }
  }

  async setSystem(stream: MediaStream, volume: number) {
    if (stream.getAudioTracks().length) {
      this.setMonitoring(false)
      await this.attach('system', stream, volume)
    } else this.disconnect('system')
  }

  clearSystem() {
    this.disconnect('system')
  }

  async enableMicrophone(deviceId: string, volume: number, onEnded: () => void) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      video: false,
    })
    try {
      const track = stream.getAudioTracks()[0]
      if (!track || track.readyState !== 'live') throw new Error('The selected microphone did not provide audio.')
      await this.attach('microphone', stream, volume)
      this.microphone?.getTracks().forEach((previous) => previous.stop())
      this.microphone = stream
      this.monitor = false
      track.addEventListener('ended', () => {
        if (this.microphone !== stream) return
        this.disableMicrophone()
        onEnded()
      }, { once: true })
      return deviceId
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop())
      throw error
    }
  }

  disableMicrophone() {
    this.setMonitoring(false)
    this.disconnect('microphone')
    this.microphone?.getTracks().forEach((track) => track.stop())
    this.microphone = null
  }

  get microphoneActive() {
    return Boolean(this.microphone?.getAudioTracks().some((track) => track.readyState === 'live'))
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
    this.disableMicrophone()
    const context = this.context
    this.context = null
    this.destination = null
    if (context && context.state !== 'closed') await context.close().catch(() => undefined)
  }
}
