import { normalizeUsername } from '../lib/username.ts'
import { supabase } from '../lib/supabase.ts'

export type UsernameAvailability =
  | { status: 'available' }
  | { status: 'taken' }
  | { status: 'error' }

/** This check improves feedback; the database unique index remains authoritative. */
export async function checkUsernameAvailability(username: string): Promise<UsernameAvailability> {
  if (!supabase) return { status: 'error' }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('username')
      .eq('username', normalizeUsername(username))
      .maybeSingle()

    if (error) return { status: 'error' }
    return data ? { status: 'taken' } : { status: 'available' }
  } catch {
    return { status: 'error' }
  }
}
