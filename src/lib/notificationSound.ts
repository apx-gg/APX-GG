let context: AudioContext | null = null
let unlockListenersInstalled = false

function createContext(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext) return null
  context ??= new window.AudioContext()
  return context
}

export function primeNotificationSound(): void {
  const audio = createContext()
  if (audio?.state === 'suspended') void audio.resume().catch(() => undefined)
}

export function installNotificationSoundUnlock(): () => void {
  if (typeof window === 'undefined' || unlockListenersInstalled) return () => undefined
  unlockListenersInstalled = true
  const unlock = () => {
    primeNotificationSound()
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
    unlockListenersInstalled = false
  }
  window.addEventListener('pointerdown', unlock, { once: true, passive: true })
  window.addEventListener('keydown', unlock, { once: true })
  return () => {
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
    unlockListenersInstalled = false
  }
}

/** A quiet two-note ping generated locally; it sends no data and loads no asset. */
export function playNotificationPing(): void {
  const audio = createContext()
  if (!audio || audio.state !== 'running') return

  const startAt = audio.currentTime
  const notes = [
    { frequency: 740, start: startAt, duration: 0.12 },
    { frequency: 990, start: startAt + 0.1, duration: 0.16 },
  ]
  for (const note of notes) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(note.frequency, note.start)
    gain.gain.setValueAtTime(0.0001, note.start)
    gain.gain.exponentialRampToValueAtTime(0.055, note.start + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, note.start + note.duration)
    oscillator.connect(gain)
    gain.connect(audio.destination)
    oscillator.start(note.start)
    oscillator.stop(note.start + note.duration)
  }
}

/** A short, lower rising tone that is distinct from the notification ping. */
export function playVoiceJoinPing(): void {
  playVoiceTone([523, 659])
}

/** A short falling tone to distinguish a participant leaving from joining. */
export function playVoiceLeavePing(): void {
  playVoiceTone([659, 523])
}

/** Short control sounds are intentionally quieter than the notification ping. */
export function playVoiceMuteSound(muted: boolean): void {
  playVoiceTone(muted ? [440, 330] : [330, 440])
}

export function playVoiceDeafenSound(deafened: boolean): void {
  playVoiceTone(deafened ? [294, 220] : [220, 294])
}

export function playVoiceCallLeaveSound(): void {
  playVoiceTone([494, 370, 247])
}

function playVoiceTone(frequencies: number[]): void {
  const audio = createContext()
  if (!audio || audio.state !== 'running') return

  const startAt = audio.currentTime
  frequencies.forEach((frequency, index) => {
    const start = startAt + index * 0.09
    const duration = 0.12
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.028, start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(gain)
    gain.connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + duration)
  })
}
