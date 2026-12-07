import { useSyncExternalStore } from 'react'

export type NavigationMode = 'always-visible' | 'focus-mode' | 'normal'
const key = 'apx-workspace-navigation'
const change = 'apx-workspace-navigation-changed'
const memory = new Map<string, NavigationMode>()

function accountKey(accountId?: string) {
  return accountId ? `${key}:${accountId}` : key
}

function read(accountId?: string): NavigationMode {
  const scopedKey = accountKey(accountId)
  const pending = memory.get(scopedKey)
  if (pending) return pending
  try {
    const value = localStorage.getItem(scopedKey) ??
      (accountId && !localStorage.getItem(`${key}:migrated`) ? localStorage.getItem(key) : null)
    if (value === 'normal' || value === 'expanded') return 'normal'
    if (value === 'always-visible' || value === 'compact') return 'always-visible'
    if (value === 'focus-mode' || value === 'immersive') return 'focus-mode'
  } catch { /* Use the in-memory preference. */ }
  return 'focus-mode'
}

function subscribe(listener: () => void) {
  window.addEventListener(change, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(change, listener)
    window.removeEventListener('storage', listener)
  }
}

export function setNavigationMode(mode: NavigationMode, accountId?: string) {
  const scopedKey = accountKey(accountId)
  try {
    localStorage.setItem(scopedKey, mode)
    memory.delete(scopedKey)
  } catch { memory.set(scopedKey, mode) }
  window.dispatchEvent(new Event(change))
}

export function useNavigationMode(accountId?: string) {
  return useSyncExternalStore(subscribe, () => read(accountId), () => 'focus-mode' as const)
}

export function migrateNavigationMode(accountId: string) {
  try {
    if (localStorage.getItem(`${key}:migrated`)) return
    if (!localStorage.getItem(accountKey(accountId)) && localStorage.getItem(key)) {
      setNavigationMode(read(accountId), accountId)
    }
    localStorage.setItem(`${key}:migrated`, 'true')
  } catch { /* A storage failure leaves the preference available for this session. */ }
}
