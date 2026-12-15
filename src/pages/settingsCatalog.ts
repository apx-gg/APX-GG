export const settingsGroups = [
  { title: 'Your account', entries: [
    { id: 'account', title: 'My account', terms: 'username email profile verification password' },
    { id: 'security', title: 'Security', terms: 'password authenticator 2fa mfa totp recovery' },
    { id: 'privacy', title: 'Privacy', terms: 'presence appear offline' },
  ] },
  { title: 'Your experience', entries: [
    { id: 'appearance', title: 'Appearance', terms: 'material glass theme dark light accent background outline density' },
    { id: 'navigation', title: 'Navigation', terms: 'focus mode expanded sidebar always visible rail' },
    { id: 'notifications', title: 'Notifications', terms: 'DND do not disturb sound messages safety warnings' },
    { id: 'accessibility', title: 'Accessibility', terms: 'motion contrast text size' },
  ] },
  { title: 'Gaming and performance', entries: [
    { id: 'rig', title: 'My Rig', terms: 'hardware cpu gpu ram displays storage monitor' },
    { id: 'resources', title: 'Resource and Performance', terms: 'resource monitor CPU GPU memory profiles gaming priority' },
    { id: 'performance', title: 'Performance', terms: 'fps optimization creator gameplay automatic' },
    { id: 'overlay', title: 'Overlay', terms: 'speaker placement monitor streamer privacy' },
    { id: 'keybinds', title: 'Keybinds', terms: 'hotkey shortcut keyboard replay recording highlight' },
  ] },
  { title: 'Studio', entries: [
    { id: 'recording', title: 'Recording', terms: 'fps bitrate microphone audio encoder codec mp4 resolution foundation' },
    { id: 'replay', title: 'Replay and highlights', terms: 'buffer duration moments clips shortcut' },
    { id: 'storage', title: 'Storage', terms: 'destination folder disk free space recordings' },
  ] },
  { title: 'Application', entries: [
    { id: 'desktop', title: 'Desktop', terms: 'version platform diagnostics help introduction' },
    { id: 'updates', title: 'Updates', terms: 'automatic download restart update version release notes stable channel' },
  ] },
] as const

export const settingsEntries = settingsGroups.flatMap(({ entries }) => [...entries])

export const searchableSettings = [
  { id: 'email', category: 'account', title: 'Email address', description: 'View your masked email and verification status.', terms: 'profile account', desktop: false },
  { id: 'material', category: 'appearance', title: 'Material', description: 'Choose Glass, Standard or Performance surfaces.', terms: 'transparency theme performance', desktop: false },
  { id: 'dnd', category: 'notifications', title: 'Do Not Disturb', description: 'Choose when notifications can interrupt you.', terms: 'dnd quiet gaming', desktop: false },
  { id: 'highlight-notice', category: 'notifications', title: 'Highlight confirmations', description: 'Choose where Studio shows successful marks.', terms: 'highlight popup notification', desktop: true },
  { id: 'overlay-layout', category: 'overlay', title: 'Edit overlay layout', description: 'Preview the overlay on a display while editing.', terms: 'position opacity scale monitor live preview', desktop: true },
  { id: 'highlight-key', category: 'keybinds', title: 'Mark Highlight shortcut', description: 'Change the global shortcut for recording marks.', terms: 'keyboard hotkey highlights', desktop: true },
  { id: 'replay-key', category: 'keybinds', title: 'Save Replay shortcut', description: 'Change the global key for saving the replay buffer.', terms: 'keyboard hotkey replay', desktop: true },
  { id: 'gameplay-mode', category: 'performance', title: 'Gameplay Mode', description: 'Limit new waveform work while gaming.', terms: 'cpu performance workload gaming', desktop: true },
  { id: 'recording-engine', category: 'recording', title: 'Capture engine and output', description: 'Configure the recording engine, quality and supported audio.', terms: 'encoder microphone fps bitrate', desktop: true },
  { id: 'replay-duration', category: 'replay', title: 'Replay duration', description: 'Set how much recent footage Studio keeps.', terms: 'buffer moments clips', desktop: true },
  { id: 'recording-folder', category: 'storage', title: 'Recording destination', description: 'Choose the folder and check volume capacity.', terms: 'storage drive disk space folder', desktop: true },
] as const

export function findSettingFields(query: string, desktopAvailable: boolean) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return searchableSettings.filter((entry) => (!entry.desktop || desktopAvailable) &&
    words.every((word) => `${entry.title} ${entry.description} ${entry.terms}`.toLowerCase().includes(word)))
}

export function findSettings(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return settingsEntries.filter((entry) => words.every((word) => `${entry.title} ${entry.terms}`.toLowerCase().includes(word)))
}
