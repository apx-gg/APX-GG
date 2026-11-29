import { useEffect, useRef, useState } from 'react'
import { ImagePlus, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { Avatar } from '../components/Avatar.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { AVATAR_BUCKET } from '../lib/avatar.ts'
import { supabase } from '../lib/supabase.ts'
import { card, primaryButton, secondaryButton } from '../styles/ui.ts'

const MAX_FILE_BYTES = 5 * 1024 * 1024
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const AVATAR_CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}
const PREVIEW_SIZE = 360

function isAbsoluteAvatarUrl(value: string): boolean {
  return /^(https?:\/\/|data:)/i.test(value)
}

function getOwnAvatarContentType(path: string, userId: string): string | null {
  const parts = path.split('/')
  if (parts.length !== 2 || parts[0] !== userId || parts.some((part) => !part || part === '.' || part === '..')) {
    return null
  }
  const extension = parts[1].split('.').pop()?.toLowerCase() ?? ''
  return AVATAR_CONTENT_TYPES[extension] ?? null
}

export function ProfilePage() {
  const { user, profile, refreshProfile } = useAuth()
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [positionX, setPositionX] = useState(50)
  const [positionY, setPositionY] = useState(50)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const currentAvatar = profile?.avatar_url ?? null

  useEffect(() => {
    if (!objectUrl) {
      return
    }
    let active = true
    const image = new Image()
    image.onload = () => { if (active) setSource(image) }
    image.onerror = () => { if (active) setError('This image could not be opened. Try another file.') }
    image.src = objectUrl
    return () => { active = false }
  }, [objectUrl])

  useEffect(() => {
    if (!source || !previewRef.current) return
    const canvas = previewRef.current
    canvas.width = PREVIEW_SIZE
    canvas.height = PREVIEW_SIZE
    const context = canvas.getContext('2d')
    if (!context) return
    const scale = Math.max(PREVIEW_SIZE / source.naturalWidth, PREVIEW_SIZE / source.naturalHeight) * zoom
    const width = source.naturalWidth * scale
    const height = source.naturalHeight * scale
    context.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE)
    context.drawImage(source, -(width - PREVIEW_SIZE) * positionX / 100, -(height - PREVIEW_SIZE) * positionY / 100, width, height)
  }, [source, positionX, positionY, zoom])

  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }, [objectUrl])

  function selectFile(file?: File) {
    setError(null)
    setNotice(null)
    if (!file) return
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Choose a JPG, PNG, or WebP image.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The image must be 5 MiB or smaller.')
      return
    }
    const nextUrl = URL.createObjectURL(file)
    setObjectUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous)
      return nextUrl
    })
    setPositionX(50)
    setPositionY(50)
    setZoom(1)
    setSource(null)
  }

  async function savePicture() {
    const canvas = previewRef.current
    if (!supabase || !user || !canvas || !source) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not prepare the cropped image.')), 'image/webp', 0.9)
      })
      if (blob.size > MAX_FILE_BYTES) throw new Error('The cropped image is larger than 5 MiB.')
      const path = `${user.id}/avatar-${crypto.randomUUID()}.webp`
      const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(path, blob, {
        contentType: 'image/webp',
        upsert: true,
        cacheControl: '3600',
      })
      if (uploadError) throw uploadError
      const { error: profileError } = await supabase.from('profiles').update({ avatar_url: path }).eq('id', user.id)
      if (profileError) throw profileError
      await refreshProfile()
      if (currentAvatar && !/^https?:\/\//i.test(currentAvatar)) {
        await supabase.storage.from(AVATAR_BUCKET).remove([currentAvatar])
      }
      setNotice('Profile picture updated.')
      setSource(null)
      setObjectUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return null })
    } catch (cause) {
      setError(cause instanceof Error && /bucket|policy|permission|object/i.test(cause.message)
        ? 'Picture upload is not configured yet. The APX profile picture Storage migration must be applied.'
        : cause instanceof Error ? cause.message : 'We could not save your picture. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function removePicture() {
    if (!supabase || !user || !currentAvatar) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const storage = supabase.storage.from(AVATAR_BUCKET)
      const isLegacyUrl = isAbsoluteAvatarUrl(currentAvatar)
      const contentType = isLegacyUrl ? null : getOwnAvatarContentType(currentAvatar, user.id)

      if (!isLegacyUrl && !contentType) {
        setError('This stored picture path is not a valid image in your own APX folder, so it was left untouched.')
        return
      }

      let backup: Blob | null = null
      if (!isLegacyUrl) {
        const { data, error: downloadError } = await storage.download(currentAvatar)
        if (downloadError || !data) {
          setError('We could not verify and back up your stored picture, so it was not deleted. Please try again.')
          return
        }
        backup = data

        const { error: removeError } = await storage.remove([currentAvatar])
        if (removeError) {
          setError('Storage could not delete your picture. Your profile still points to the existing image; please try again.')
          return
        }
      }

      const { data: updatedProfile, error: profileError } = await supabase
        .from('profiles')
        .update({ avatar_url: null })
        .eq('id', user.id)
        .select('id')
        .maybeSingle()

      if (profileError || !updatedProfile) {
        if (backup && contentType) {
          const { error: restoreError } = await storage.upload(currentAvatar, backup, {
            contentType,
            upsert: true,
            cacheControl: '3600',
          })
          if (!restoreError) {
            setError('We could not clear your profile setting. The picture was restored and remains in place.')
            return
          }

          // If restoring the removed object failed, make one last attempt to
          // clear its profile reference so the UI does not point at a missing file.
          const { data: fallbackProfile, error: fallbackError } = await supabase
            .from('profiles')
            .update({ avatar_url: null })
            .eq('id', user.id)
            .select('id')
            .maybeSingle()
          if (!fallbackError && fallbackProfile) {
            await refreshProfile()
            setNotice('Profile picture removed. The profile link was cleared after Storage deletion.')
            return
          }

          setError('Storage deleted the image, but APX could not update or restore its profile reference. Refresh your profile and contact support if the old picture remains.')
          return
        }

        setError('We could not update your profile, so no profile picture change was confirmed.')
        return
      }

      await refreshProfile()
      setNotice(isLegacyUrl
        ? 'Profile picture removed from APX. The legacy external image itself was not deleted.'
        : 'Profile picture removed.')
    } catch {
      setError('We could not complete profile picture removal. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="ACCOUNT" title="Profile settings" description="Manage the picture players see across APX.GG." />
      <section className={`${card} p-4 sm:p-6`}>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar initials={profile?.username.slice(0, 2).toUpperCase() ?? 'AP'} avatarUrl={profile?.avatar_url} apxFallback />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">{profile?.display_name}</p>
            <p className="mt-1 text-sm text-muted">@{profile?.username}</p>
            <p className="mt-2 text-xs text-muted">JPG, PNG, or WebP · up to 5 MiB</p>
          </div>
          {currentAvatar ? (
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => void removePicture()}>
              <Trash2 size={15} /> Remove picture
            </button>
          ) : null}
        </div>

        <div className="mt-6 border-t border-line pt-5">
          <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm text-ink transition-colors hover:border-accent-soft/50 hover:bg-white/[0.03]">
            <ImagePlus size={16} />
            {currentAvatar ? 'Choose a replacement' : 'Choose a profile picture'}
            <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => selectFile(event.target.files?.[0])} />
          </label>
        </div>

        {source ? (
          <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1fr)_220px] md:items-center">
            <div className="space-y-4">
              <label className="block space-y-2 text-sm text-ink">
                Zoom
                <input className="w-full accent-accent" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
              </label>
              <label className="block space-y-2 text-sm text-ink">
                Reposition horizontally
                <input className="w-full accent-accent" type="range" min="0" max="100" value={positionX} onChange={(event) => setPositionX(Number(event.target.value))} />
              </label>
              <label className="block space-y-2 text-sm text-ink">
                Reposition vertically
                <input className="w-full accent-accent" type="range" min="0" max="100" value={positionY} onChange={(event) => setPositionY(Number(event.target.value))} />
              </label>
            </div>
            <div className="space-y-3 text-center">
              <p className="text-xs text-muted">Preview</p>
              <canvas ref={previewRef} className="mx-auto aspect-square w-44 rounded-full border border-line bg-background object-cover" aria-label="Cropped profile picture preview" />
              <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={() => void savePicture()}>
                {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
                {busy ? 'Saving…' : 'Save picture'}
              </button>
            </div>
          </div>
        ) : null}

        {error ? <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p> : null}
        {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
        {!source && !currentAvatar ? <p className="mt-4 text-sm text-muted">Your APX avatar will use your initials until you add a picture.</p> : null}
      </section>
      <p className="mt-3 text-xs leading-5 text-muted">Your crop is processed in this browser and saved as a square WebP image. Profile pictures are visible to anyone who can view a shared APX profile.</p>
    </div>
  )
}
