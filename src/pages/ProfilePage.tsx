import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, ShieldAlert, Upload } from 'lucide-react'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { AVATAR_BUCKET } from '../lib/avatar.ts'
import { supabase } from '../lib/supabase.ts'
import { card, primaryButton } from '../styles/ui.ts'
import { GameManager } from '../components/GameManager.tsx'
import { PresenceSettings } from '../components/PresenceSettings.tsx'
import { ProfileBannerSettings } from '../components/ProfileBannerSettings.tsx'
import { Modal } from '../components/Modal.tsx'
import { ProfileBioSettings } from '../components/ProfileBioSettings.tsx'
import { TeamBadgeSettings } from '../components/TeamBadgeSettings.tsx'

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
  const { user, profile, profileLoading, refreshProfile } = useAuth()
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [positionX, setPositionX] = useState(50)
  const [positionY, setPositionY] = useState(50)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const [draggingPicture, setDraggingPicture] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const avatarPickerApprovedRef = useRef(false)
  const policyAcknowledgedRef = useRef(false)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [policyAccepted, setPolicyAccepted] = useState(false)
  const [policyAcknowledged, setPolicyAcknowledged] = useState(false)
  const [pendingImageAction, setPendingImageAction] = useState<(() => void) | null>(null)
  const currentAvatar = profile?.avatar_url ?? null
  const userId = user?.id

  useEffect(() => {
    if (!userId) {
      policyAcknowledgedRef.current = false
      setPolicyAcknowledged(false)
      return
    }
    try {
      const accepted = localStorage.getItem(`apx-profile-image-policy:${userId}`) === 'accepted'
      policyAcknowledgedRef.current = accepted
      setPolicyAcknowledged(accepted)
    } catch {
      policyAcknowledgedRef.current = false
      setPolicyAcknowledged(false)
    }
  }, [userId])

  function openAvatarPicker() {
    avatarPickerApprovedRef.current = true
    avatarInputRef.current?.click()
  }

  function requestImageChange(openPicker: () => void) {
    if (!user) return
    if (policyAcknowledgedRef.current) {
      openPicker()
      return
    }
    try {
      if (localStorage.getItem(`apx-profile-image-policy:${user.id}`) === 'accepted') {
        policyAcknowledgedRef.current = true
        setPolicyAcknowledged(true)
        openPicker()
        return
      }
    } catch {
      // If browser storage is disabled, this browser session can still acknowledge.
    }
    setPolicyAccepted(false)
    setPendingImageAction(() => openPicker)
    setPolicyOpen(true)
  }

  function acceptImagePolicy() {
    if (!user || !policyAccepted) return
    try {
      localStorage.setItem(`apx-profile-image-policy:${user.id}`, 'accepted')
    } catch {
      // Keep the acknowledgment for this page session if storage is unavailable.
    }
    policyAcknowledgedRef.current = true
    setPolicyAcknowledged(true)
    const openPicker = pendingImageAction
    setPendingImageAction(null)
    setPolicyOpen(false)
    openPicker?.()
  }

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

  function startPictureDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStartRef.current = { x: event.clientX, y: event.clientY }
    setDraggingPicture(true)
  }

  function movePictureDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    const previous = dragStartRef.current
    const canvas = previewRef.current
    if (!previous || !source || !canvas) return
    const rect = canvas.getBoundingClientRect()
    const scale = Math.max(PREVIEW_SIZE / source.naturalWidth, PREVIEW_SIZE / source.naturalHeight) * zoom
    const overflowX = Math.max(0, source.naturalWidth * scale - PREVIEW_SIZE)
    const overflowY = Math.max(0, source.naturalHeight * scale - PREVIEW_SIZE)
    const deltaX = (event.clientX - previous.x) * PREVIEW_SIZE / rect.width
    const deltaY = (event.clientY - previous.y) * PREVIEW_SIZE / rect.height
    if (overflowX > 0) setPositionX((value) => Math.max(0, Math.min(100, value - deltaX / overflowX * 100)))
    if (overflowY > 0) setPositionY((value) => Math.max(0, Math.min(100, value - deltaY / overflowY * 100)))
    dragStartRef.current = { x: event.clientX, y: event.clientY }
  }

  function finishPictureDrag() {
    dragStartRef.current = null
    setDraggingPicture(false)
  }

  function zoomPictureWithWheel(event: React.WheelEvent<HTMLCanvasElement>) {
    event.preventDefault()
    setZoom((value) => Math.max(1, Math.min(3, value * (event.deltaY < 0 ? 1.06 : 0.94))))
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
    <div className="mx-auto max-w-4xl space-y-3">
      <PageHeader eyebrow="ACCOUNT" title="Profile settings" description="Shape how players see you across APX.GG." />
      <section className={`${card} p-3 sm:p-4`}>
        <ProfileBannerSettings
          onRequestImageChange={requestImageChange}
          onRequestAvatarChange={() => requestImageChange(openAvatarPicker)}
          onRemoveAvatar={() => void removePicture()}
          avatarBusy={busy}
          showFirstTimeImageInfo={!policyAcknowledged}
        />
        <input
          ref={avatarInputRef}
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onClick={(event) => {
            if (avatarPickerApprovedRef.current) avatarPickerApprovedRef.current = false
            else {
              event.preventDefault()
              requestImageChange(openAvatarPicker)
            }
          }}
          onChange={(event) => { selectFile(event.target.files?.[0]); event.currentTarget.value = '' }}
        />

        {source ? (
          <div className="mt-4 border-t border-line pt-4">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_200px] md:items-center">
            <div className="space-y-4">
              <label className="block space-y-2 text-sm text-ink">
                Zoom · scroll over the preview to adjust
                <input className="w-full accent-accent" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
              </label>
              <label className="block space-y-2 text-sm text-ink">
                Horizontal position · drag the image to move it
                <input className="w-full accent-accent" type="range" min="0" max="100" value={positionX} onChange={(event) => setPositionX(Number(event.target.value))} />
              </label>
              <label className="block space-y-2 text-sm text-ink">
                Reposition vertically
                <input className="w-full accent-accent" type="range" min="0" max="100" value={positionY} onChange={(event) => setPositionY(Number(event.target.value))} />
              </label>
            </div>
            <div className="space-y-3 text-center">
              <p className="text-xs text-muted">Preview</p>
              <canvas
                ref={previewRef}
                className={`mx-auto aspect-square w-44 touch-none rounded-full border border-line bg-background object-cover ${draggingPicture ? 'cursor-grabbing' : 'cursor-grab'}`}
                aria-label="Drag to reposition the profile picture. Scroll over the preview to zoom."
                onPointerDown={startPictureDrag}
                onPointerMove={movePictureDrag}
                onPointerUp={finishPictureDrag}
                onPointerCancel={finishPictureDrag}
                onWheel={zoomPictureWithWheel}
              />
              <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={() => void savePicture()}>
                {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
                {busy ? 'Saving…' : 'Save picture'}
              </button>
            </div>
          </div>
          </div>
        ) : null}

        {error ? <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p> : null}
        {notice ? <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p> : null}
      </section>
      <ProfileBioSettings key={`${profile?.id ?? 'pending'}:${profileLoading}`} />
      <TeamBadgeSettings key={`${profile?.id ?? 'pending'}:${profile?.team_badge_team_id ?? ''}`} />
      {policyOpen ? (
        <Modal title="APX profile image policy" onClose={() => { setPolicyOpen(false); setPendingImageAction(null) }}>
          <div className="flex items-start gap-3 rounded-lg border border-line bg-background/70 p-3">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-accent-soft" />
            <p className="text-sm leading-6 text-ink">APX does not condone racism, sexual harassment, or lewd images as profile pictures or banners. Prohibited uploads are subject to immediate flagging and may result in losing profile picture and banner privileges.</p>
          </div>
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={policyAccepted} onChange={(event) => setPolicyAccepted(event.target.checked)} className="h-4 w-4 accent-accent" />
            I understand
          </label>
          <button type="button" disabled={!policyAccepted} className={`${primaryButton} mt-4 w-full`} onClick={acceptImagePolicy}><Check size={15} />I understand and continue</button>
        </Modal>
      ) : null}
      <GameManager />
      <PresenceSettings />
    </div>
  )
}
