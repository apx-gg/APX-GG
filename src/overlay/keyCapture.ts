export function captureAccelerator(event: {
  key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat?: boolean
}) {
  const { key } = event
  if (event.repeat || ['Control', 'Meta', 'Shift', 'Alt', 'AltGraph'].includes(key)) return null
  const names: Record<string, string> = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }
  const trigger = names[key] ?? (/^[a-z0-9]$/i.test(key) ? key.toUpperCase()
    : /^(F([1-9]|1[0-9]|2[0-4])|PageUp|PageDown|Home|End|Insert|Delete|Escape|Backspace|Enter|Tab)$/.test(key) ? key : '')
  const modifiers = [event.ctrlKey && 'Control', event.metaKey && 'Command', event.altKey && 'Alt', event.shiftKey && 'Shift'].filter(Boolean)
  return trigger && (modifiers.length > 0 || /^F\d+$/.test(trigger)) ? [...modifiers, trigger].join('+') : null
}
