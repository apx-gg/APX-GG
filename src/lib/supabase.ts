import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const keepSignedInKey = 'apx.auth.keep-signed-in'
const authStorageKey = `sb-${new URL(supabaseUrl || 'http://localhost').hostname.split('.')[0]}-auth-token`

function authStorage() {
  return localStorage.getItem(keepSignedInKey) === 'false' ? sessionStorage : localStorage
}

const sessionStorageAdapter = {
  getItem: (key: string) => authStorage().getItem(key),
  setItem: (key: string, value: string) => authStorage().setItem(key, value),
  removeItem: (key: string) => authStorage().removeItem(key),
}

const missingVariables = [
  !supabaseUrl && 'VITE_SUPABASE_URL',
  !supabasePublishableKey && 'VITE_SUPABASE_PUBLISHABLE_KEY',
].filter((name): name is string => Boolean(name))

if (missingVariables.length > 0) {
  console.error(
    `Supabase is not configured. Add ${missingVariables.join(', ')} to .env.local, then restart Vite.`,
  )
}

/** Null until both required environment variables are present. */
export const supabase: SupabaseClient | null =
  missingVariables.length === 0
    ? createClient(supabaseUrl!, supabasePublishableKey!, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: authStorageKey,
          storage: sessionStorageAdapter,
        },
      })
    : null

export const isSupabaseConfigured = missingVariables.length === 0

export function getKeepSignedIn() {
  return localStorage.getItem(keepSignedInKey) !== 'false'
}

export function setKeepSignedIn(keepSignedIn: boolean) {
  const previousStorage = authStorage()
  localStorage.setItem(keepSignedInKey, String(keepSignedIn))
  const nextStorage = authStorage()
  if (previousStorage !== nextStorage) {
    previousStorage.removeItem(authStorageKey)
  }
}
