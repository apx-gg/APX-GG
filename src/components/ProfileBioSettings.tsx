import { useState } from 'react'
import { LoaderCircle, Save } from 'lucide-react'
import { useAuth } from '../context/AuthContext.tsx'
import { supabase } from '../lib/supabase.ts'
import { card, field, primaryButton } from '../styles/ui.ts'

const MAX_BIO_LENGTH = 280

export function ProfileBioSettings() {
  const { user, profile, refreshProfile } = useAuth()
  const [bio, setBio] = useState(profile?.bio ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const hasBioChanges = bio.trim() !== (profile?.bio ?? '').trim()
  const canSave = hasBioChanges && (Boolean(bio.trim()) || Boolean(profile?.bio?.trim()))

  async function saveBio() {
    if (!user || !supabase) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const { data, error: saveError } = await supabase.from('profiles')
        .update({ bio: bio.trim() || null }).eq('id', user.id).select('id').maybeSingle()
      if (saveError) {
        if ((saveError.code === '42703' || saveError.code === 'PGRST204') && /bio/i.test(saveError.message)) {
          throw new Error('Profile bios are not configured yet. Apply the APX player bio migration first.')
        }
        throw saveError
      }
      if (!data) throw new Error('Your profile could not be updated. Refresh the page and try again.')
      await refreshProfile()
      setNotice('Bio saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not save your bio. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${card} p-3 sm:p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-[10px] font-medium tracking-[0.14em] text-accent-soft">PLAYER PROFILE</p><h2 className="mt-1 text-base font-semibold text-ink">Bio <span className="text-xs font-normal text-muted">Optional</span></h2></div>
        <span className="text-[10px] tabular-nums text-muted">{bio.length}/{MAX_BIO_LENGTH}</span>
      </div>
      <label className="sr-only" htmlFor="profile-bio">About you</label>
      <textarea
        id="profile-bio"
        className={`${field} mt-3 min-h-24 resize-y`}
        maxLength={MAX_BIO_LENGTH}
        rows={3}
        value={bio}
        placeholder="Tell other players a little about yourself, your playstyle, or what kind of teammates you’re looking for."
        onChange={(event) => setBio(event.target.value)}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] text-muted">Up to 280 characters. Leave it blank if you prefer.</p>
        <button type="button" className={`${primaryButton} disabled:cursor-not-allowed disabled:opacity-40`} disabled={busy || !canSave} onClick={() => void saveBio()}>
          {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Save size={14} />}{busy ? 'Saving…' : 'Save bio'}
        </button>
      </div>
      {error ? <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="mt-2 text-xs text-emerald-300">{notice}</p> : null}
    </section>
  )
}
