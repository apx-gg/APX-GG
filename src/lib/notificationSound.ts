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
