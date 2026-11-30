import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import { ImagePlus, LoaderCircle, Pencil, Trash2, Upload } from 'lucide-react'
import { useAuth } from '../context/AuthContext.tsx'
import { getInitials } from '../lib/username.ts'
import { getBannerImageUrl, BANNER_BUCKET, isOwnBannerPath } from '../lib/banner.ts'
import { supabase } from '../lib/supabase.ts'
import { primaryButton, secondaryButton } from '../styles/ui.ts'
import { Avatar } from './Avatar.tsx'
import { PresenceQuickMenu } from './PresenceQuickMenu.tsx'
import { DefaultProfileBanner } from './DefaultProfileBanner.tsx'

const MAX_FILE_BYTES = 8 * 1024 * 1024
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const CANVAS_WIDTH = 1440
const CANVAS_HEIGHT = 420

type Props = {
  onRequestImageChange: (openPicker: () => void) => void
  onRequestAvatarChange: () => void
  onRemoveAvatar: () => void
  avatarBusy: boolean
  showFirstTimeImageInfo: boolean
}

export function ProfileBannerSettings({ onRequestImageChange, onRequestAvatarChange, onRemoveAvatar, avatarBusy, showFirstTimeImageInfo }: Props) {
  const { user, profile, refreshProfile } = useAuth()
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [positionX, setPositionX] = useState(50)
  const [positionY, setPositionY] = useState(50)
  const [busy, setBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [draggingBanner, setDraggingBanner] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const pickerApprovedRef = useRef(false)
  const bannerPath = profile?.banner_url ?? null
  const bannerUrl = getBannerImageUrl(bannerPath)
  const avatarBusyState = avatarBusy

  useEffect(() => {
    if (!objectUrl) return
    let active = true
    const nextImage = new Image()
    nextImage.onload = () => { if (active) setImage(nextImage) }
    nextImage.onerror = () => { if (active) setError('This image could not be opened. Try another file.') }
    nextImage.src = objectUrl
    return () => { active = false }
  }, [objectUrl])

  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }, [objectUrl])

  useEffect(() => {
    if (!image || !previewRef.current) return
    const canvas = previewRef.current
    canvas.width = CANVAS_WIDTH
    canvas.height = CANVAS_HEIGHT
    const context = canvas.getContext('2d')
    if (!context) return
    const scale = Math.max(CANVAS_WIDTH / image.naturalWidth, CANVAS_HEIGHT / image.naturalHeight) * zoom
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    context.fillStyle = '#000000'
    context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    context.drawImage(image, -(width - CANVAS_WIDTH) * positionX / 100, -(height - CANVAS_HEIGHT) * positionY / 100, width, height)
  }, [image, positionX, positionY, zoom])

  function chooseImage(file?: File) {
    setError(null)
    setNotice(null)
    if (!file) return
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Choose a JPG, PNG, or WebP image.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The banner image must be 8 MiB or smaller.')
      return
    }
    const nextUrl = URL.createObjectURL(file)
    setObjectUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous)
      return nextUrl
    })
    setImage(null)
    setZoom(1)
    setPositionX(50)
    setPositionY(50)
  }

  async function adjustCurrentBanner() {
    if (!supabase || !user || !bannerPath) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (!isOwnBannerPath(bannerPath, user.id)) {
        throw new Error('This banner cannot be edited from APX because it is not stored in your own banner folder.')
      }
      const { data, error: downloadError } = await supabase.storage.from(BANNER_BUCKET).download(bannerPath)
      if (downloadError || !data) throw downloadError ?? new Error('The current banner could not be loaded.')
      const nextUrl = URL.createObjectURL(data)
      setObjectUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return nextUrl
      })
      setImage(null)
      setZoom(1)
      setPositionX(50)
      setPositionY(50)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The current banner could not be loaded.')
    } finally {
      setBusy(false)
    }
  }

  function requestBannerPicker() {
    onRequestImageChange(() => {
      pickerApprovedRef.current = true
      inputRef.current?.click()
    })
  }

  function startBannerDrag(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStartRef.current = { x: event.clientX, y: event.clientY }
    setDraggingBanner(true)
  }

  function moveBannerDrag(event: ReactPointerEvent<HTMLCanvasElement>) {
    const previous = dragStartRef.current
    const canvas = previewRef.current
    if (!previous || !image || !canvas) return
    const rect = canvas.getBoundingClientRect()
    const scale = Math.max(CANVAS_WIDTH / image.naturalWidth, CANVAS_HEIGHT / image.naturalHeight) * zoom
    const overflowX = image.naturalWidth * scale - CANVAS_WIDTH
    const overflowY = image.naturalHeight * scale - CANVAS_HEIGHT
    const deltaX = (event.clientX - previous.x) * CANVAS_WIDTH / rect.width
    const deltaY = (event.clientY - previous.y) * CANVAS_HEIGHT / rect.height
    if (Math.abs(overflowX) > 0.5) setPositionX((value) => Math.max(0, Math.min(100, value - deltaX / overflowX * 100)))
    if (Math.abs(overflowY) > 0.5) setPositionY((value) => Math.max(0, Math.min(100, value - deltaY / overflowY * 100)))
    dragStartRef.current = { x: event.clientX, y: event.clientY }
  }

  function finishBannerDrag() {
    dragStartRef.current = null
    setDraggingBanner(false)
  }

  function zoomBannerWithWheel(event: ReactWheelEvent<HTMLCanvasElement>) {
    event.preventDefault()
    setZoom((value) => Math.max(0.25, Math.min(3, value * (event.deltaY < 0 ? 1.06 : 0.94))))
  }

  async function saveBanner() {
    const canvas = previewRef.current
    if (!supabase || !user || !canvas || !image) return
    setBusy(true)
    setError(null)
    setNotice(null)
    let uploadedPath: string | null = null
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not prepare the banner image.')), 'image/webp', 0.9)
      })
      if (blob.size > MAX_FILE_BYTES) throw new Error('The cropped banner is larger than 8 MiB.')
      uploadedPath = `${user.id}/banner-${crypto.randomUUID()}.webp`
      const { error: uploadError } = await supabase.storage.from(BANNER_BUCKET).upload(uploadedPath, blob, {
        contentType: 'image/webp', upsert: false, cacheControl: '3600',
      })
      if (uploadError) throw uploadError
      const { data: saved, error: profileError } = await supabase.from('profiles')
        .update({ banner_url: uploadedPath }).eq('id', user.id).select('id').maybeSingle()
      if (profileError || !saved) {
        await supabase.storage.from(BANNER_BUCKET).remove([uploadedPath])
        uploadedPath = null
        throw profileError ?? new Error('Your profile could not be updated.')
      }

      await refreshProfile()
      let oldBannerCleanupFailed = false
      if (bannerPath && isOwnBannerPath(bannerPath, user.id)) {
        const { error: oldImageError } = await supabase.storage.from(BANNER_BUCKET).remove([bannerPath])
        oldBannerCleanupFailed = Boolean(oldImageError)
      }
      setNotice(oldBannerCleanupFailed
        ? 'Banner updated. APX could not remove the previous image; you can try replacing it again later.'
        : 'Profile banner updated.')
      setImage(null)
      setObjectUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return null })
    } catch (cause) {
      if (uploadedPath) await supabase.storage.from(BANNER_BUCKET).remove([uploadedPath])
      setError(cause instanceof Error && /bucket|policy|permission|object/i.test(cause.message)
        ? 'Banner uploads are not configured yet. Review and apply the APX profile banner migration.'
        : cause instanceof Error ? cause.message : 'We could not save the banner. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function removeBanner() {
    if (!supabase || !user || !bannerPath) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const storage = supabase.storage.from(BANNER_BUCKET)
      const isExternalUrl = /^https?:\/\//i.test(bannerPath)
      let backup: Blob | null = null
      if (!isExternalUrl) {
        if (!isOwnBannerPath(bannerPath, user.id)) {
          setError('This banner path is not in your APX folder, so it was left untouched.')
          return
        }
        const { data, error: downloadError } = await storage.download(bannerPath)
        if (downloadError || !data) {
          setError('APX could not verify the banner file, so it was not deleted. Please try again.')
          return
        }
        backup = data
        const { error: deleteError } = await storage.remove([bannerPath])
        if (deleteError) {
          setError('Storage could not delete your banner. Your profile still points to the existing image.')
          return
        }
      }

      const { data: saved, error: profileError } = await supabase.from('profiles')
        .update({ banner_url: null }).eq('id', user.id).select('id').maybeSingle()
      if (profileError || !saved) {
        if (backup) {
          const { error: restoreError } = await storage.upload(bannerPath, backup, { contentType: 'image/webp', upsert: true })
          if (!restoreError) {
            setError('The profile could not be updated. The banner was restored and remains in place.')
            return
          }
        }
        setError('The banner file was removed, but APX could not clear its profile reference. Refresh and try again.')
        return
      }
      await refreshProfile()
      setNotice(isExternalUrl ? 'The external banner was removed from your APX profile.' : 'Profile banner removed.')
    } catch {
      setError('We could not remove the banner. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const displayName = profile?.display_name ?? 'APX player'

  return (
    <div>
      <div className="relative">
        {bannerUrl && !image ? (
          <img src={bannerUrl} alt="Your profile banner" className="aspect-[3.4/1] w-full rounded-lg border border-line object-cover" />
        ) : image ? (
          <canvas
            ref={previewRef}
            className={`aspect-[3.4/1] w-full touch-none rounded-lg border border-line bg-black ${draggingBanner ? 'cursor-grabbing' : 'cursor-grab'}`}
            aria-label="Drag to reposition the banner. Scroll over the preview to zoom."
            onPointerDown={startBannerDrag}
            onPointerMove={moveBannerDrag}
            onPointerUp={finishBannerDrag}
            onPointerCancel={finishBannerDrag}
            onWheel={zoomBannerWithWheel}
          />
        ) : (
          <DefaultProfileBanner className="aspect-[3.4/1] rounded-lg border border-line" />
        )}

        <div ref={menuRef} className="absolute right-2 top-2 z-10">
          <button type="button" aria-label="Edit profile images" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-black/35 text-white/90 shadow backdrop-blur-sm transition hover:bg-black/60 hover:text-white">
            <Pencil size={15} />
          </button>
          {menuOpen ? (
            <div className="absolute right-0 mt-2 w-48 overflow-hidden rounded-lg border border-line bg-card p-1 shadow-xl">
              {bannerPath ? <button type="button" disabled={busy} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-ink hover:bg-white/5 disabled:opacity-50" onClick={() => { setMenuOpen(false); onRequestImageChange(() => { void adjustCurrentBanner() }) }}><Pencil size={14} />Adjust current banner</button> : null}
              <button type="button" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-ink hover:bg-white/5" onClick={() => { setMenuOpen(false); requestBannerPicker() }}><ImagePlus size={14} />Change banner</button>
              <button type="button" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-ink hover:bg-white/5" onClick={() => { setMenuOpen(false); onRequestAvatarChange() }}><ImagePlus size={14} />Change profile picture</button>
              {bannerPath ? <button type="button" disabled={busy} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-muted hover:bg-white/5 hover:text-ink disabled:opacity-50" onClick={() => { setMenuOpen(false); void removeBanner() }}><Trash2 size={14} />Remove banner</button> : null}
            </div>
          ) : null}
        </div>

        <div className="absolute bottom-0 left-3 translate-y-1/3 rounded-full border-4 border-card shadow-lg sm:left-5">
          <Avatar initials={getInitials(profile?.display_name || profile?.username || 'AP')} avatarUrl={profile?.avatar_url} size="lg" apxFallback />
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3 pl-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">@{profile?.username}</p>
          <div className="flex flex-wrap items-center gap-x-1.5">
            <p className="truncate text-sm font-medium text-ink">{displayName}</p>
            <PresenceQuickMenu />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!image ? <button type="button" disabled={busy || avatarBusyState} className="text-[11px] text-accent-soft hover:text-ink disabled:opacity-50" onClick={onRequestAvatarChange}>Edit picture</button> : null}
          {profile?.avatar_url ? <button type="button" disabled={busy || avatarBusyState} className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink disabled:opacity-50" onClick={onRemoveAvatar}><Trash2 size={12} />Remove picture</button> : null}
        </div>
      </div>

      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onClick={(event) => {
          if (pickerApprovedRef.current) pickerApprovedRef.current = false
          else {
            event.preventDefault()
            requestBannerPicker()
          }
        }}
        onChange={(event) => { chooseImage(event.target.files?.[0]); event.currentTarget.value = '' }}
      />

      {image ? (
        <div className="mt-4 space-y-3">
          <label className="block max-w-lg space-y-1 text-[11px] text-muted">Zoom<input className="block w-full accent-accent" type="range" min="0.25" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
          <p className="text-[11px] leading-4 text-muted">Drag the image to reposition it. Scroll over the preview or use the zoom control. Empty space stays black when you zoom out.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primaryButton} disabled={busy} onClick={() => void saveBanner()}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />}{busy ? 'Saving…' : 'Save banner'}</button>
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setImage(null); setObjectUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return null }) }}>Cancel</button>
          </div>
        </div>
      ) : null}

      {showFirstTimeImageInfo ? <p className="mt-3 text-[10px] leading-4 text-muted">Profile pictures: JPG, PNG, or WebP up to 5 MiB. Banners: up to 8 MiB. Crops are processed in this browser and saved as WebP.</p> : null}
      {error ? <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="mt-2 text-xs text-emerald-300">{notice}</p> : null}
    </div>
  )
}
