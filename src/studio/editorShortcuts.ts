const settingsKey = 'apx-editor-shortcuts-v1'
export type EditorShortcut = 'marker' | 'snapping'
export const defaultEditorShortcuts = { marker: 'm', snapping: 'g' } satisfies Record<EditorShortcut, string>

export function readEditorShortcuts(): Record<EditorShortcut, string> {
  try {
    const value = JSON.parse(localStorage.getItem(settingsKey) ?? '{}')
    const allowed = (key: unknown): key is string => typeof key === 'string' && /^[a-rt-wx]$/.test(key)
    const marker = allowed(value.marker) ? value.marker : defaultEditorShortcuts.marker
    const snapping = allowed(value.snapping) ? value.snapping : defaultEditorShortcuts.snapping
    return marker === snapping ? { ...defaultEditorShortcuts } : { marker, snapping }
  } catch { return { ...defaultEditorShortcuts } }
}

export function saveEditorShortcut(action: EditorShortcut, key: string) {
  const current = readEditorShortcuts()
  if (!/^[a-rt-wx]$/.test(key)) throw new Error('Use a letter other than S, Y, or Z.')
  if (Object.entries(current).some(([id, value]) => id !== action && value === key)) throw new Error('That letter is already assigned in the Editor.')
  const next = { ...current, [action]: key }
  localStorage.setItem(settingsKey, JSON.stringify(next))
  return next
}
