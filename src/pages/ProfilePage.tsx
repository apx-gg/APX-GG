import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Eye, LoaderCircle, Palette, RotateCcw, RotateCw, Save, ShieldAlert, Sparkles, Upload, UserRound } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { AVATAR_BUCKET } from '../lib/avatar.ts'
import { supabase } from '../lib/supabase.ts'
import { card, field, primaryButton, secondaryButton } from '../styles/ui.ts'
import { lazy, Suspense } from 'react'
import { Modal } from '../components/Modal.tsx'
import { normalizeUsername, validateUsername } from '../lib/username.ts'
import { checkUsernameAvailability } from '../services/auth.ts'
import { confirmUsernameChangeCheckout, DEFAULT_PROFILE_STUDIO_SETTINGS, loadProfileStudioSettings, loadUsernameChangeStatus, PROFILE_STUDIO_ACCENTS, PROFILE_STUDIO_BACKGROUNDS, PROFILE_STUDIO_LAYOUTS, saveProfileStudioDraft, startUsernameChangeCheckout, type ProfileModule, type ProfileStudioDraft, type ProfileStudioSettings, type UsernameChangeStatus } from '../services/profileStudio.ts'
import { loadProfileGames, type ProfileGame } from '../services/social.ts'
import { games } from '../data/library.ts'
import { loadFeaturedAchievements, type FeaturedAchievement } from '../services/economy.ts'
import { loadPublicTeam, type PublicTeamProfile } from '../services/teams.ts'
import { ProfileIdentityPreview } from '../components/ProfileIdentityPreview.tsx'
import { ProfileShowcaseModules } from '../components/ProfileShowcaseModules.tsx'
import { PresenceIndicator } from '../components/PresenceIndicator.tsx'
import { usePresence } from '../context/PresenceContext.tsx'

const GameManager = lazy(() => import('../components/GameManager.tsx').then((module) => ({ default: module.GameManager })))
const PresenceSettings = lazy(() => import('../components/PresenceSettings.tsx').then((module) => ({ default: module.PresenceSettings })))
const ProfileBannerSettings = lazy(() => import('../components/ProfileBannerSettings.tsx').then((module) => ({ default: module.ProfileBannerSettings })))
const TeamBadgeSettings = lazy(() => import('../components/TeamBadgeSettings.tsx').then((module) => ({ default: module.TeamBadgeSettings })))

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
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, profile, profileLoading, refreshProfile } = useAuth()
  const { getPresence, getPresenceActivity } = usePresence()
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
  const [pendingImageAction, setPendingImageAction] = useState<(() => void) | null>(null)
  const [activeSection, setActiveSection] = useState<'overview' | 'identity' | 'appearance' | 'showcase' | 'gaming' | 'badges' | 'social' | 'privacy'>('overview')
  const [settings, setSettings] = useState<ProfileStudioSettings>(DEFAULT_PROFILE_STUDIO_SETTINGS)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [draft, setDraft] = useState<ProfileStudioDraft>({ ...DEFAULT_PROFILE_STUDIO_SETTINGS, username: '', display_name: '', bio: '' })
  const [savedDraft, setSavedDraft] = useState<ProfileStudioDraft | null>(null)
  const [past, setPast] = useState<ProfileStudioDraft[]>([])
  const [future, setFuture] = useState<ProfileStudioDraft[]>([])
  const [savingStudio, setSavingStudio] = useState(false)
  const [studioError, setStudioError] = useState<string | null>(null)
  const [studioNotice, setStudioNotice] = useState<string | null>(null)
  const [baseProfileUpdatedAt, setBaseProfileUpdatedAt] = useState<string | null>(null)
  const [remoteProfileChanged, setRemoteProfileChanged] = useState(false)
  const [usernameAvailability, setUsernameAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error'>('idle')
  const [usernameChangeStatus, setUsernameChangeStatus] = useState<UsernameChangeStatus | null>(null)
  const [usernameCheckoutBusy, setUsernameCheckoutBusy] = useState(false)
  const [profileGames, setProfileGames] = useState<ProfileGame[]>([])
  const [featuredAchievements, setFeaturedAchievements] = useState<FeaturedAchievement[]>([])
  const [teamBadge, setTeamBadge] = useState<PublicTeamProfile | null>(null)
  const textEditStartRef = useRef<ProfileStudioDraft | null>(null)
  const initializedProfileIdRef = useRef<string | null>(null)
  const currentAvatar = profile?.avatar_url ?? null
  const userId = user?.id
  const isDirty = Boolean(savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft))

  useEffect(() => {
    if (!userId) { setSettingsLoading(false); return }
    let active = true
    setSettingsLoading(true)
    void loadProfileStudioSettings(userId)
      .then((value) => { if (active) { setSettings(value); setSettingsError(null) } })
      .catch((cause) => { if (active) setSettingsError(cause instanceof Error ? cause.message : 'Profile appearance could not be loaded.') })
      .finally(() => { if (active) setSettingsLoading(false) })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (!profile || profileLoading || settingsLoading) return
    const value: ProfileStudioDraft = {
      ...settings,
      username: profile.username,
      display_name: profile.display_name,
      bio: profile.bio ?? '',
    }
    if (initializedProfileIdRef.current !== profile.id || !savedDraft) {
      initializedProfileIdRef.current = profile.id
      setBaseProfileUpdatedAt(profile.updated_at)
      setRemoteProfileChanged(false)
      setDraft(value)
      setSavedDraft(value)
      setPast([])
      setFuture([])
      return
    }
    if (profile.updated_at === baseProfileUpdatedAt) return
    if (isDirty) {
      setRemoteProfileChanged(true)
      setStudioError('Your saved profile changed on another device. Your local draft is preserved; load the latest profile before saving.')
      return
    }
    setBaseProfileUpdatedAt(profile.updated_at)
    setRemoteProfileChanged(false)
    setDraft(value)
    setSavedDraft(value)
  }, [profile, profile?.id, profile?.updated_at, profile?.username, profile?.display_name, profile?.bio, profileLoading, settings, settingsLoading, savedDraft, baseProfileUpdatedAt, isDirty])

  useEffect(() => {
    if (!userId) return
    let active = true
    void Promise.all([
      loadProfileGames(userId).then((rows) => { if (active) setProfileGames(rows) }).catch(() => { if (active) setProfileGames([]) }),
      loadFeaturedAchievements(userId).then((rows) => { if (active) setFeaturedAchievements(rows) }).catch(() => { if (active) setFeaturedAchievements([]) }),
    ])
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (!userId) { setUsernameChangeStatus(null); return }
    let active = true
    void loadUsernameChangeStatus()
      .then((status) => { if (active) setUsernameChangeStatus(status) })
      .catch((cause) => { if (active) setStudioError(cause instanceof Error ? cause.message : 'Username change eligibility could not be loaded.') })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    const checkoutResult = searchParams.get('username_checkout')
    const sessionId = searchParams.get('session_id')
    if (!userId || !checkoutResult) return
    if (checkoutResult === 'cancel') {
      setStudioNotice('Checkout was cancelled. No payment was taken.')
      const next = new URLSearchParams(searchParams)
      next.delete('username_checkout')
      next.delete('session_id')
      setSearchParams(next, { replace: true })
      return
    }
    if (checkoutResult !== 'success' || !sessionId) return

    let active = true
    setUsernameCheckoutBusy(true)
    setStudioError(null)
    void confirmUsernameChangeCheckout(sessionId)
      .then(async (confirmed) => {
        if (!active) return
        if (!confirmed) throw new Error('Stripe has not confirmed the username change payment yet.')
        const status = await loadUsernameChangeStatus()
        if (!active) return
        setUsernameChangeStatus(status)
        setStudioNotice('Your $1 username change is ready to use.')
        const next = new URLSearchParams(searchParams)
        next.delete('username_checkout')
        next.delete('session_id')
        setSearchParams(next, { replace: true })
      })
      .catch((cause) => {
        if (active) setStudioError(cause instanceof Error ? cause.message : 'Stripe could not confirm the username change payment.')
      })
      .finally(() => { if (active) setUsernameCheckoutBusy(false) })
    return () => { active = false }
  }, [userId, searchParams, setSearchParams])

  useEffect(() => {
    let active = true
    const teamId = profile?.team_badge_team_id
    setTeamBadge(null)
    if (!teamId) return () => { active = false }
    void loadPublicTeam(teamId).then((team) => { if (active && team?.visibility === 'public' && team.roster_visibility === 'public') setTeamBadge(team) }).catch(() => { if (active) setTeamBadge(null) })
    return () => { active = false }
  }, [profile?.team_badge_team_id])

  useEffect(() => {
    if (!savedDraft || !draft.username.trim()) { setUsernameAvailability('idle'); return }
    const username = normalizeUsername(draft.username)
    const validation = validateUsername(username)
    if (validation) { setUsernameAvailability('invalid'); return }
    if (username === savedDraft.username) { setUsernameAvailability('available'); return }
    setUsernameAvailability('checking')
    let active = true
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(username).then((result) => {
        if (active) setUsernameAvailability(result.status === 'available' ? 'available' : result.status === 'taken' ? 'taken' : 'error')
      }).catch(() => { if (active) setUsernameAvailability('error') })
    }, 350)
    return () => { active = false; window.clearTimeout(timer) }
  }, [draft.username, savedDraft])

  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  useEffect(() => {
    if (!userId) {
      policyAcknowledgedRef.current = false
      return
    }
    try {
      const accepted = localStorage.getItem(`apx-profile-image-policy:${userId}`) === 'accepted'
      policyAcknowledgedRef.current = accepted
    } catch {
      policyAcknowledgedRef.current = false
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

  function updateDraft(patch: Partial<ProfileStudioDraft>, remember = true) {
    if (remember) {
      setPast((items) => [...items.slice(-29), draft])
      setFuture([])
    }
    setDraft((current) => ({ ...current, ...patch }))
    setStudioError(null)
    setStudioNotice(null)
  }

  function beginTextEdit() { textEditStartRef.current = draft }
  function finishTextEdit() {
    const start = textEditStartRef.current
    textEditStartRef.current = null
    if (start && JSON.stringify(start) !== JSON.stringify(draft)) {
      setPast((items) => [...items.slice(-29), start])
      setFuture([])
    }
  }

  function undoDraft() {
    const previous = past.at(-1)
    if (!previous) return
    setFuture((items) => [draft, ...items].slice(0, 30))
    setPast((items) => items.slice(0, -1))
    setDraft(previous)
    setStudioNotice(null)
  }

  function redoDraft() {
    const next = future[0]
    if (!next) return
    setPast((items) => [...items.slice(-29), draft])
    setFuture((items) => items.slice(1))
    setDraft(next)
    setStudioNotice(null)
  }

  async function saveStudio() {
    if (!savedDraft || !user) return
    if (remoteProfileChanged) { setStudioError('Load the latest saved profile before publishing this draft.'); return }
    if (!baseProfileUpdatedAt) { setStudioError('Wait for your saved profile to finish loading.'); return }
    const username = normalizeUsername(draft.username)
    const usernameError = validateUsername(username)
    if (usernameError) { setUsernameAvailability('invalid'); setStudioError(usernameError); setActiveSection('identity'); return }
    if (usernameAvailability !== 'available') { setStudioError('Wait for the username availability check to finish.'); setActiveSection('identity'); return }
    if (!draft.display_name.trim()) { setStudioError('Add a display name before saving.'); setActiveSection('identity'); return }
    setSavingStudio(true)
    setStudioError(null)
    setStudioNotice(null)
    try {
      const normalizedDraft = { ...draft, username, display_name: draft.display_name.trim(), bio: draft.bio.trim() }
      const persistedProfileUpdatedAt = await saveProfileStudioDraft(normalizedDraft, baseProfileUpdatedAt)
      setBaseProfileUpdatedAt(persistedProfileUpdatedAt)
      const nextUsernameStatus = await loadUsernameChangeStatus().catch(() => null)
      if (nextUsernameStatus) setUsernameChangeStatus(nextUsernameStatus)
      await refreshProfile()
      const savedSettings: ProfileStudioSettings = {
        layout: normalizedDraft.layout,
        accent_color: normalizedDraft.accent_color,
        background_id: normalizedDraft.background_id,
        banner_overlay: normalizedDraft.banner_overlay,
        module_order: normalizedDraft.module_order,
        module_visibility: normalizedDraft.module_visibility,
      }
      setSettings(savedSettings)
      setSavedDraft(normalizedDraft)
      setDraft(normalizedDraft)
      setPast([])
      setFuture([])
      setSettingsError(null)
      setRemoteProfileChanged(false)
      setStudioNotice('Your profile is up to date.')
    } catch (cause) {
      setStudioError(cause instanceof Error ? cause.message : 'Your profile could not be saved. Your draft is still here.')
    } finally {
      setSavingStudio(false)
    }
  }

  async function purchaseUsernameChange() {
    setUsernameCheckoutBusy(true)
    setStudioError(null)
    setStudioNotice(null)
    try {
      const checkout = await startUsernameChangeCheckout()
      if (checkout.status === 'credit_available') {
        const status = await loadUsernameChangeStatus()
        setUsernameChangeStatus(status)
        setStudioNotice('Your paid username change is ready to use.')
        return
      }
      if (!checkout.url) throw new Error('APX did not return a secure Stripe Checkout link.')
      window.location.assign(checkout.url)
    } catch (cause) {
      setStudioError(cause instanceof Error ? cause.message : 'Username checkout could not be started.')
    } finally {
      setUsernameCheckoutBusy(false)
    }
  }

  async function reloadLatestProfile() {
    if (!user || !supabase) return
    setSavingStudio(true)
    setStudioError(null)
    try {
      await refreshProfile()
      const [{ data, error: profileError }, nextSettings] = await Promise.all([
        supabase.from('profiles').select('username,display_name,bio,updated_at').eq('id', user.id).single(),
        loadProfileStudioSettings(user.id),
      ])
      if (profileError) throw profileError
      const latest: ProfileStudioDraft = {
        ...nextSettings,
        username: data.username,
        display_name: data.display_name,
        bio: data.bio ?? '',
      }
      initializedProfileIdRef.current = user.id
      setSettings(nextSettings)
      setSettingsError(null)
      setBaseProfileUpdatedAt(data.updated_at)
      setRemoteProfileChanged(false)
      setDraft(latest)
      setSavedDraft(latest)
      setPast([])
      setFuture([])
      setStudioNotice('Loaded the latest saved profile. This device’s draft was discarded.')
    } catch (cause) {
      setStudioError(cause instanceof Error ? cause.message : 'Could not load the latest profile. Your draft is still here.')
    } finally {
      setSavingStudio(false)
    }
  }

  const activeGame = profileGames.find((game) => game.is_main) ?? profileGames[0]
  const activeGameName = activeGame ? games.find((game) => game.id === activeGame.game_id)?.name ?? null : null

  function moveModule(moduleId: ProfileModule, direction: -1 | 1) {
    const ordered = [...draft.module_order]
    const index = ordered.indexOf(moduleId)
    const destination = index + direction
    if (index < 0 || destination < 0 || destination >= ordered.length) return
    ;[ordered[index], ordered[destination]] = [ordered[destination], ordered[index]]
    updateDraft({ module_order: ordered })
  }

  const sectionNavigation = [
    { id: 'overview', label: 'Overview', icon: Sparkles },
    { id: 'identity', label: 'Identity', icon: UserRound },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'showcase', label: 'Showcase', icon: Eye },
    { id: 'gaming', label: 'Gaming', icon: Upload },
    { id: 'badges', label: 'Badges', icon: Check },
    { id: 'social', label: 'Social', icon: UserRound },
    { id: 'privacy', label: 'Privacy', icon: ShieldAlert },
  ] as const

  const moduleLabels: Record<ProfileModule, { label: string; detail: string }> = {
    about: { label: 'About me', detail: 'Your profile biography.' },
    favorite_games: { label: 'Favorite games', detail: 'Games selected in your player profile.' },
    team_badge: { label: 'Team badge', detail: 'Your equipped public team badge.' },
    achievements: { label: 'Achievements', detail: 'Earned achievements you have featured.' },
  }

  function renderInspector() {
    if (activeSection === 'overview') return <div className="space-y-4">
      <div><h2 className="text-base font-semibold">Your profile, at a glance</h2><p className="mt-1 text-xs leading-5 text-muted">Shape the identity other players see, then preview it live.</p></div>
      <div className="grid grid-cols-2 gap-2"><div className={`${card} p-3`}><p className="text-[10px] text-muted">GAMES</p><p className="mt-1 text-lg font-semibold">{profileGames.length}</p></div><div className={`${card} p-3`}><p className="text-[10px] text-muted">FEATURED BADGES</p><p className="mt-1 text-lg font-semibold">{featuredAchievements.length + (teamBadge ? 1 : 0)}</p></div></div>
      <div className="space-y-2">{sectionNavigation.filter((item) => item.id !== 'overview').slice(0, 4).map((item) => <button key={item.id} type="button" onClick={() => setActiveSection(item.id)} className="flex w-full items-center justify-between rounded-xl border border-line bg-background/60 p-3 text-left transition hover:border-white/15 hover:bg-white/[.04]"><span className="flex items-center gap-2 text-xs"><item.icon size={14} className="text-muted" />{item.label}</span><span className="text-[10px] text-muted">Open</span></button>)}</div>
      {settingsError ? <p role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-3 text-[11px] leading-5 text-amber-100">{settingsError}</p> : null}
    </div>

    if (activeSection === 'identity') return <div className="space-y-4">
      <div><h2 className="text-base font-semibold">Player identity</h2><p className="mt-1 text-xs text-muted">Edit the details shown on your APX profile.</p></div>
      <label className="block space-y-1.5 text-xs text-muted">Display name<input className={field} maxLength={50} value={draft.display_name} onFocus={beginTextEdit} onBlur={finishTextEdit} onChange={(event) => updateDraft({ display_name: event.target.value }, false)} /></label>
      <label className="block space-y-1.5 text-xs text-muted">Username<div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">@</span><input className={`${field} pl-8`} maxLength={20} value={draft.username} onFocus={beginTextEdit} onBlur={finishTextEdit} onChange={(event) => updateDraft({ username: event.target.value.toLowerCase() }, false)} /></div><span className={`text-[10px] ${usernameAvailability === 'taken' || usernameAvailability === 'invalid' || usernameAvailability === 'error' ? 'text-rose-300' : usernameAvailability === 'available' ? 'text-emerald-300' : 'text-muted'}`}>{usernameAvailability === 'checking' ? 'Checking availability…' : usernameAvailability === 'available' ? 'Username available' : usernameAvailability === 'taken' ? 'That username is already in use.' : usernameAvailability === 'invalid' ? 'Use 3–20 letters, numbers, or underscores.' : usernameAvailability === 'error' ? 'Could not check availability. Saving still checks uniqueness.' : '3–20 characters · letters, numbers, underscores'}</span></label>
      <div className="rounded-lg border border-line bg-background/50 p-3 text-[10px] leading-5 text-muted">
        {usernameChangeStatus ? usernameChangeStatus.free_change_available
          ? 'Your first username change is free. Each later change costs $1.'
          : usernameChangeStatus.paid_change_credits > 0
            ? `Free username change used · ${usernameChangeStatus.paid_change_credits} paid change${usernameChangeStatus.paid_change_credits === 1 ? '' : 's'} ready to use`
            : 'Your free username change has been used. Each additional change costs $1.'
          : 'Checking your username change eligibility…'}
        {usernameChangeStatus && !usernameChangeStatus.free_change_available && usernameChangeStatus.paid_change_credits === 0 ? <button type="button" className={`${secondaryButton} mt-2 w-full`} disabled={usernameCheckoutBusy} onClick={() => void purchaseUsernameChange()}>{usernameCheckoutBusy ? <LoaderCircle size={13} className="animate-spin" /> : null}{usernameCheckoutBusy ? 'Opening secure checkout…' : 'Get one username change · $1'}</button> : null}
      </div>
      <label className="block space-y-1.5 text-xs text-muted">About you<textarea className={`${field} min-h-28 resize-y`} maxLength={280} value={draft.bio} onFocus={beginTextEdit} onBlur={finishTextEdit} onChange={(event) => updateDraft({ bio: event.target.value }, false)} placeholder="A short introduction for other players." /><span className="flex justify-end tabular-nums text-[10px]">{draft.bio.length}/280</span></label>
      {draft.bio ? <button type="button" className={`${secondaryButton} w-full`} onClick={() => updateDraft({ bio: '' })}>Clear biography</button> : null}
      <p className="rounded-lg border border-line bg-background/50 p-3 text-[10px] leading-5 text-muted">Display names, usernames, and bios are public profile fields. Email, phone, legal name, and birthday are not shown here.</p>
    </div>

    if (activeSection === 'appearance') {
      const presets = [
        { label: 'APX Original', color: '#dc123b', background: 'crimson-eclipse', layout: 'classic' },
        { label: 'Midnight', color: '#a7a7ad', background: 'midnight', layout: 'minimal' },
        { label: 'Frost', color: '#4287f5', background: 'frost', layout: 'minimal' },
        { label: 'Phantom', color: '#d8e1ef', background: 'obsidian', layout: 'minimal' },
        { label: 'After Hours', color: '#9a6bff', background: 'deep-space', layout: 'creator' },
        { label: 'Competitive', color: '#39bd89', background: 'solid-black', layout: 'competitive' },
        { label: 'Creator', color: '#ef7293', background: 'aurora', layout: 'creator' },
      ] as const
      return <div className="space-y-4">
        <div><h2 className="text-base font-semibold">Appearance</h2><p className="mt-1 text-xs text-muted">Tune the look of your public player profile.</p></div>
        <div><p className="mb-2 text-[10px] font-medium text-muted">PROFILE LAYOUT</p><div className="grid grid-cols-2 gap-2">{PROFILE_STUDIO_LAYOUTS.map((layout) => <button key={layout.id} type="button" onClick={() => updateDraft({ layout: layout.id })} className={`rounded-xl border p-2.5 text-left transition ${draft.layout === layout.id ? 'border-accent/50 bg-accent/10' : 'border-line bg-background/50 hover:bg-white/[.04]'}`}><span className="block text-xs font-medium">{layout.label}</span><span className="mt-1 block text-[9px] leading-4 text-muted">{layout.description}</span></button>)}</div></div>
        <div><p className="mb-2 text-[10px] font-medium text-muted">ACCENT</p><div className="grid grid-cols-4 gap-2">{PROFILE_STUDIO_ACCENTS.map((accent) => <button key={accent.id} type="button" title={accent.label} aria-label={`Use ${accent.label}`} aria-pressed={draft.accent_color === accent.value} onClick={() => updateDraft({ accent_color: accent.value })} className={`grid h-9 place-items-center rounded-lg border ${draft.accent_color === accent.value ? 'border-white/70' : 'border-line'}`}><span className="h-4 w-4 rounded-full" style={{ backgroundColor: accent.value }} /></button>)}</div></div>
        <div><p className="mb-2 text-[10px] font-medium text-muted">BACKGROUND</p><div className="grid grid-cols-2 gap-2">{PROFILE_STUDIO_BACKGROUNDS.map((background) => <button key={background.id} type="button" onClick={() => updateDraft({ background_id: background.id })} className={`flex items-center gap-2 rounded-lg border p-2 text-left ${draft.background_id === background.id ? 'border-accent/50 bg-accent/10' : 'border-line bg-background/50'}`}><span className="h-7 w-8 shrink-0 rounded" style={{ background: background.value }} /><span className="text-[9px]">{background.label}</span></button>)}</div></div>
        <label className="block space-y-2 text-xs text-muted">Banner shade <span className="float-right tabular-nums">{draft.banner_overlay}%</span><input type="range" min="0" max="75" value={draft.banner_overlay} onFocus={beginTextEdit} onBlur={finishTextEdit} onChange={(event) => updateDraft({ banner_overlay: Number(event.target.value) }, false)} onPointerUp={finishTextEdit} onPointerDown={beginTextEdit} className="w-full accent-accent" /></label>
        <div><p className="mb-2 text-[10px] font-medium text-muted">PRESETS</p><div className="grid grid-cols-2 gap-2">{presets.map((preset) => <button key={preset.label} type="button" onClick={() => updateDraft({ accent_color: preset.color, background_id: preset.background as ProfileStudioDraft['background_id'], layout: preset.layout as ProfileStudioDraft['layout'] })} className="rounded-lg border border-line bg-background/50 p-2 text-left text-[10px] transition hover:border-white/20"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: preset.color }} />{preset.label}</button>)}</div></div>
        <div className="border-t border-line pt-4"><p className="mb-2 text-[10px] font-medium text-muted">BANNER & AVATAR</p><Suspense fallback={<p className="text-xs text-muted">Loading image controls…</p>}><ProfileBannerSettings onRequestImageChange={requestImageChange} onRequestAvatarChange={() => requestImageChange(openAvatarPicker)} onRemoveAvatar={() => void removePicture()} avatarBusy={busy} showFirstTimeImageInfo={false} /></Suspense></div>
        {source ? <div className="space-y-3 border-t border-line pt-4"><div><p className="text-sm font-medium">Crop profile picture</p><p className="mt-1 text-[10px] leading-4 text-muted">Drag the preview to reposition; scroll or use the slider to zoom. JPG, PNG, or WebP up to 5 MiB.</p></div><label className="block space-y-1.5 text-xs text-muted">Zoom<input className="w-full accent-accent" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label><label className="block space-y-1.5 text-xs text-muted">Horizontal position<input className="w-full accent-accent" type="range" min="0" max="100" value={positionX} onChange={(event) => setPositionX(Number(event.target.value))} /></label><label className="block space-y-1.5 text-xs text-muted">Vertical position<input className="w-full accent-accent" type="range" min="0" max="100" value={positionY} onChange={(event) => setPositionY(Number(event.target.value))} /></label><canvas ref={previewRef} className={`mx-auto aspect-square w-32 touch-none rounded-full border border-line bg-background object-cover ${draggingPicture ? 'cursor-grabbing' : 'cursor-grab'}`} aria-label="Drag to reposition the profile picture. Scroll over the preview to zoom." onPointerDown={startPictureDrag} onPointerMove={movePictureDrag} onPointerUp={finishPictureDrag} onPointerCancel={finishPictureDrag} onWheel={zoomPictureWithWheel} /><button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={() => void savePicture()}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />}{busy ? 'Saving…' : 'Save picture'}</button></div> : null}
      </div>
    }

    if (activeSection === 'showcase') return <div className="space-y-4"><div><h2 className="text-base font-semibold">Profile showcase</h2><p className="mt-1 text-xs text-muted">Choose what appears and arrange supported profile modules.</p></div>{draft.module_order.map((moduleId, index) => <div key={moduleId} className="flex items-center gap-2 rounded-xl border border-line bg-background/55 p-3"><input id={`profile-module-${moduleId}`} type="checkbox" checked={draft.module_visibility[moduleId]} onChange={(event) => updateDraft({ module_visibility: { ...draft.module_visibility, [moduleId]: event.target.checked } })} className="h-4 w-4 accent-accent" /><label htmlFor={`profile-module-${moduleId}`} className="min-w-0 flex-1 cursor-pointer"><span className="block text-xs font-medium">{moduleLabels[moduleId].label}</span><span className="mt-0.5 block text-[10px] text-muted">{moduleLabels[moduleId].detail}</span></label><button type="button" disabled={index === 0} onClick={() => moveModule(moduleId, -1)} aria-label={`Move ${moduleLabels[moduleId].label} up`} className="grid h-7 w-7 place-items-center rounded-md border border-line text-muted disabled:opacity-30"><ArrowUp size={13} /></button><button type="button" disabled={index === draft.module_order.length - 1} onClick={() => moveModule(moduleId, 1)} aria-label={`Move ${moduleLabels[moduleId].label} down`} className="grid h-7 w-7 place-items-center rounded-md border border-line text-muted disabled:opacity-30"><ArrowDown size={13} /></button></div>)}<p className="text-[10px] leading-5 text-muted">Modules use your real bio, selected games, public team badge, and earned achievements. Empty modules are hidden in visitor view.</p></div>

    if (activeSection === 'gaming') return <Suspense fallback={<p className="text-xs text-muted">Loading game controls…</p>}><GameManager /></Suspense>
    if (activeSection === 'badges') return <div className="space-y-4"><Suspense fallback={<p className="text-xs text-muted">Loading badge cabinet…</p>}><TeamBadgeSettings key={`${profile?.id ?? 'pending'}:${profile?.team_badge_team_id ?? ''}`} /></Suspense><section className={`${card} p-3`}><h3 className="text-sm font-semibold">Featured achievements</h3>{featuredAchievements.length ? <ul className="mt-3 space-y-2">{featuredAchievements.map((achievement) => <li key={achievement.achievement_id} className="rounded-lg border border-line bg-background/50 p-3"><p className="text-xs font-medium">{achievement.name}</p><p className="mt-1 text-[10px] leading-4 text-muted">{achievement.description}</p></li>)}</ul> : <p className="mt-2 text-[10px] leading-5 text-muted">Achievements you earn will be available here to feature. Badge ownership stays controlled by APX.</p>}</section></div>
    if (activeSection === 'privacy') return <div className="space-y-3"><Suspense fallback={<p className="text-xs text-muted">Loading privacy controls…</p>}><PresenceSettings /></Suspense><p className="rounded-xl border border-line bg-background/50 p-3 text-[10px] leading-5 text-muted">Presence and activity visibility use APX’s existing privacy setting. Per-field public/friends-only controls are not enabled in this project, so the Studio does not offer frontend-only privacy switches.</p></div>
    if (activeSection === 'social') return <div className="space-y-3"><div><h2 className="text-base font-semibold">Social links</h2><p className="mt-1 text-xs text-muted">External profile links are not connected to APX yet.</p></div><div className="rounded-xl border border-dashed border-line p-4 text-xs leading-5 text-muted">No social links are being shown. APX will only display an external account when a safe, validated link setting is available.</div></div>
    return <div className="space-y-3"><h2 className="text-base font-semibold">Your profile settings</h2><p className="text-xs leading-5 text-muted">Use the preview to select your banner, avatar, or biography. Changes you make here update the center preview immediately. Save once when you are ready to publish.</p><button type="button" className={secondaryButton} onClick={() => setActiveSection('identity')}>Edit identity</button><button type="button" className={secondaryButton} onClick={() => setActiveSection('appearance')}>Choose appearance</button><button type="button" className={secondaryButton} onClick={() => setActiveSection('showcase')}>Arrange showcase</button></div>
  }

  const previewProfile = profile ? { ...profile, username: draft.username || profile.username, display_name: draft.display_name || profile.display_name, bio: draft.bio } : null
  const currentTeamBadge = teamBadge ? <Link to={`/teams/${teamBadge.id}`} title={`${teamBadge.name} public team`} className="inline-flex h-6 items-center gap-1 rounded-md border border-line bg-black/25 px-1.5 text-[9px] font-semibold" style={{ color: teamBadge.accent_color }}>{teamBadge.avatar_url ? <img src={teamBadge.avatar_url} alt="" className="h-4 w-4 rounded-sm object-cover" /> : null}{teamBadge.tag}</Link> : null
  return (
    <div className="mx-auto max-w-[1680px] space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-line bg-card/70 p-4 sm:p-5">
        <div><p className="text-[10px] font-semibold tracking-[.18em] text-accent-soft">APX · PLAYER IDENTITY</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">Profile Studio</h1><p className="mt-1 text-xs text-muted">Make it yours.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {profile ? <><Link to={`/players/${encodeURIComponent(profile.username)}`} className={secondaryButton}><Eye size={14} />View public profile</Link><Link to={`/players/${encodeURIComponent(profile.username)}?preview=visitor`} target="_blank" rel="noreferrer" className={secondaryButton}>Preview as visitor</Link></> : null}
          <button type="button" className={secondaryButton} disabled={!past.length || savingStudio} onClick={undoDraft} aria-label="Undo profile change"><RotateCcw size={14} /></button>
          <button type="button" className={secondaryButton} disabled={!future.length || savingStudio} onClick={redoDraft} aria-label="Redo profile change"><RotateCw size={14} /></button>
          {remoteProfileChanged ? <button type="button" className={secondaryButton} disabled={savingStudio} onClick={() => void reloadLatestProfile()}>{savingStudio ? 'Loading…' : 'Discard draft and load latest'}</button> : null}
          <button type="button" className={primaryButton} disabled={!isDirty || savingStudio || usernameAvailability === 'checking' || remoteProfileChanged} onClick={() => void saveStudio()}>{savingStudio ? <LoaderCircle size={14} className="animate-spin" /> : <Save size={14} />}{savingStudio ? 'Saving…' : 'Save changes'}</button>
        </div>
        <div className="flex basis-full items-center justify-between gap-3 text-[10px]" aria-live="polite"><span className={isDirty ? 'text-amber-200' : 'text-muted'}>{isDirty ? 'Changes ready to publish.' : studioNotice || (savedDraft ? 'No unpublished changes.' : 'Loading your saved profile…')}</span>{isDirty ? <span className="text-muted">Unsaved changes</span> : null}</div>
      </header>

      <input ref={avatarInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onClick={(event) => { if (avatarPickerApprovedRef.current) avatarPickerApprovedRef.current = false; else { event.preventDefault(); requestImageChange(openAvatarPicker) } }} onChange={(event) => { selectFile(event.target.files?.[0]); event.currentTarget.value = '' }} />

      {profileLoading || settingsLoading || !savedDraft || !previewProfile ? <div className="grid gap-4 xl:grid-cols-[190px_minmax(0,1fr)_310px]"><div className="h-64 animate-pulse rounded-2xl border border-line bg-card" /><div className="h-[460px] animate-pulse rounded-2xl border border-line bg-card" /><div className="h-[460px] animate-pulse rounded-2xl border border-line bg-card" /></div> : <div className="grid items-start gap-3 xl:grid-cols-[180px_minmax(0,1fr)_320px] 2xl:grid-cols-[210px_minmax(0,1fr)_340px]">
        <nav aria-label="Profile Studio sections" className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-card/70 p-2 xl:sticky xl:top-4 xl:flex-col xl:overflow-visible">
          {sectionNavigation.map((item) => <button key={item.id} type="button" onClick={() => setActiveSection(item.id)} aria-current={activeSection === item.id ? 'page' : undefined} className={`flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-left text-xs transition ${activeSection === item.id ? 'bg-white/[.07] text-ink shadow-[inset_2px_0_0_var(--color-accent)]' : 'text-muted hover:bg-white/[.035] hover:text-ink'} xl:w-full`}><item.icon size={15} className={activeSection === item.id ? 'text-accent-soft' : ''} /><span>{item.label}</span></button>)}
        </nav>

        <main className="min-w-0 rounded-2xl border border-line bg-card/60 p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-3"><div><p className="text-[10px] font-medium tracking-[.14em] text-muted">LIVE PROFILE PREVIEW</p><p className="mt-1 text-[10px] text-muted">Select an element to edit it.</p></div><span className="rounded-full border border-line px-2.5 py-1 text-[9px] text-muted">{draft.layout}</span></div>
          {previewProfile ? <ProfileIdentityPreview profile={previewProfile} appearance={draft} mode="editor" showBiography={false} gameLabel={activeGameName} presence={<PresenceIndicator status={getPresence(user?.id ?? '')} activityLabel={getPresenceActivity(user?.id ?? '')} />} badge={currentTeamBadge} onSelectSection={(section) => setActiveSection(section)} /> : null}
          {previewProfile ? <div className="mt-3"><ProfileShowcaseModules bio={draft.bio} favoriteGames={profileGames} team={teamBadge} achievements={featuredAchievements} appearance={draft} mode="editor" onEditAbout={() => setActiveSection('identity')} /></div> : null}
          {!draft.module_order.some((id) => draft.module_visibility[id] && (id === 'about' || (id === 'favorite_games' && profileGames.length > 0) || (id === 'team_badge' && currentTeamBadge) || (id === 'achievements' && featuredAchievements.length > 0))) ? <div className="mt-3 rounded-xl border border-dashed border-line p-5 text-center"><p className="text-xs font-medium">Your showcase is ready</p><p className="mt-1 text-[10px] text-muted">Choose a supported module in Showcase to feature games, a public team badge, or earned achievements.</p><button type="button" className="mt-3 text-[10px] text-accent-soft hover:text-ink" onClick={() => setActiveSection('showcase')}>Customize showcase</button></div> : null}
        </main>

        <aside className="min-w-0 rounded-2xl border border-line bg-card/75 p-3 sm:p-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
          <div className="mb-4 flex items-center justify-between border-b border-line pb-3"><div><p className="text-[9px] font-medium tracking-[.14em] text-muted">CUSTOMIZE</p><h2 className="mt-1 text-sm font-semibold">{sectionNavigation.find((item) => item.id === activeSection)?.label}</h2></div><Sparkles size={15} className="text-muted" /></div>
          {renderInspector()}
        </aside>
      </div>}

      {settingsError ? <p role="alert" className="rounded-lg border border-amber-400/20 bg-amber-400/[.06] px-3 py-2 text-xs text-amber-100">{settingsError}</p> : null}
      {studioError ? <p role="alert" className="rounded-lg border border-rose-500/25 bg-rose-950/20 px-3 py-2 text-xs text-rose-200">{studioError}</p> : null}
      {studioNotice && !isDirty ? <p role="status" className="text-xs text-emerald-300">{studioNotice}</p> : null}
      {error ? <p role="alert" className="text-xs text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="text-xs text-emerald-300">{notice}</p> : null}

      {policyOpen ? (
        <Modal title="APX profile image policy" onClose={() => { setPolicyOpen(false); setPendingImageAction(null) }}>
          <div className="flex items-start gap-3 rounded-lg border border-line bg-background/70 p-3"><ShieldAlert size={18} className="mt-0.5 shrink-0 text-accent-soft" /><p className="text-sm leading-6 text-ink">APX does not condone racism, sexual harassment, or lewd images as profile pictures or banners. Prohibited uploads are subject to immediate flagging and may result in losing profile picture and banner privileges.</p></div>
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-muted"><input type="checkbox" checked={policyAccepted} onChange={(event) => setPolicyAccepted(event.target.checked)} className="h-4 w-4 accent-accent" />I understand</label>
          <button type="button" disabled={!policyAccepted} className={`${primaryButton} mt-4 w-full`} onClick={acceptImagePolicy}><Check size={15} />I understand and continue</button>
        </Modal>
      ) : null}
    </div>
  )
}
