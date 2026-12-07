export type APXPreferences = {
  theme?: string
  accent?: string
  background?: string
  motion?: string
  contrast?: string
  textSize?: string
  density?: string
  outlineColor?: string
  notificationSound?: boolean
  appearOffline?: boolean
}

export type APXMaterial = 'glass' | 'standard' | 'performance'
export function setAPXMaterial(material: APXMaterial) {
  localStorage.setItem('apx-material', material)
  document.documentElement.dataset.apxMaterial = material
}

export function readAPXMaterial(): APXMaterial {
  const material = localStorage.getItem('apx-material')
  return material === 'glass' || material === 'performance' ? material : 'standard'
}

export function applyAPXPreferences(preferences: APXPreferences, systemReducedMotion = false) {
  const root = document.documentElement
  const motion = preferences.motion === 'off' || preferences.motion === 'reduced' ? preferences.motion : preferences.motion === 'full' ? 'full' : 'system'
  root.dataset.apxMotion = motion
  root.dataset.apxReducedMotion = String(motion === 'off' || motion === 'reduced' || (motion === 'system' && systemReducedMotion))
  root.dataset.apxTheme = preferences.theme ?? 'system'
  root.dataset.apxBackground = preferences.background ?? 'apx'
  root.dataset.apxContrast = preferences.contrast ?? 'standard'
  root.dataset.apxTextSize = preferences.textSize ?? 'default'
  root.dataset.apxDensity = preferences.density ?? 'balanced'
  root.dataset.apxOutlineColor = preferences.outlineColor === 'off' ? 'off' : (preferences.outlineColor ?? 'off')
  if (preferences.outlineColor && preferences.outlineColor !== 'off' && /^#[0-9a-f]{6}$/i.test(preferences.outlineColor)) {
    root.style.setProperty('--apx-outline-color', preferences.outlineColor)
  } else {
    root.style.removeProperty('--apx-outline-color')
  }
  if (preferences.accent && /^#[0-9a-f]{6}$/i.test(preferences.accent)) {
    root.style.setProperty('--apx-accent', preferences.accent)
    root.style.setProperty('--apx-accent-hover', `color-mix(in srgb, ${preferences.accent} 82%, white)`)
    root.style.setProperty('--apx-accent-deep', `color-mix(in srgb, ${preferences.accent} 72%, black)`)
    root.style.setProperty('--apx-accent-subtle', `color-mix(in srgb, ${preferences.accent} 12%, transparent)`)
  }
}
