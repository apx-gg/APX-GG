import type { CSSProperties, ReactNode } from 'react'
import { Edit2 } from 'lucide-react'
import { Avatar } from './Avatar.tsx'
import { DefaultProfileBanner } from './DefaultProfileBanner.tsx'
import { getBannerImageUrl } from '../lib/banner.ts'
import { getInitials } from '../lib/username.ts'
import { PROFILE_STUDIO_BACKGROUNDS, type ProfileStudioSettings } from '../services/profileStudio.ts'

type PreviewProfile = {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  banner_url: string | null
  bio: string | null
  created_at?: string
}

type Props = {
  profile: PreviewProfile
  appearance: ProfileStudioSettings
  mode: 'editor' | 'visitor'
  presence?: ReactNode
  badge?: ReactNode
  gameLabel?: string | null
  bannerUrlOverride?: string | null
  displayNameOverride?: string
  secondaryDisplayName?: string | null
  onSelectSection?: (section: 'appearance' | 'identity') => void
  showBiography?: boolean
}

export function ProfileIdentityPreview({ profile, appearance, mode, presence, badge, gameLabel, bannerUrlOverride, displayNameOverride, secondaryDisplayName, onSelectSection, showBiography = true }: Props) {
  const background = PROFILE_STUDIO_BACKGROUNDS.find((item) => item.id === appearance.background_id) ?? PROFILE_STUDIO_BACKGROUNDS[0]
  const bannerUrl = getBannerImageUrl(bannerUrlOverride ?? profile.banner_url)
  const displayName = displayNameOverride ?? profile.display_name
  const editable = mode === 'editor' && onSelectSection
  const editButton = (section: 'appearance' | 'identity', label: string) => editable
    ? <button type="button" className="apx-profile-edit-control" onClick={() => onSelectSection(section)} aria-label={label}><Edit2 size={13} /></button>
    : null

  return (
    <article className={`apx-profile-preview apx-profile-layout-${appearance.layout}`} style={{ '--profile-accent': appearance.accent_color, '--profile-background': background.value } as CSSProperties}>
      <div className="apx-profile-preview-banner">
        {bannerUrl ? <img src={bannerUrl} alt="" /> : <DefaultProfileBanner className="h-full w-full" />}
        <div className="apx-profile-banner-shade" style={{ opacity: appearance.banner_overlay / 100 }} />
        {editButton('appearance', 'Edit profile banner')}
      </div>
      <div className="apx-profile-preview-content">
        <div className="apx-profile-avatar-wrap">
          <Avatar initials={getInitials(displayName || profile.username || 'AP')} avatarUrl={profile.avatar_url} size="lg" apxFallback />
          {editButton('appearance', 'Edit profile picture')}
        </div>
        <div className="apx-profile-identity-row">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="apx-profile-display-name">{displayName || 'APX player'}</h2>
              {secondaryDisplayName ? <span className="text-[10px] text-muted">({secondaryDisplayName})</span> : null}
              {badge}
            </div>
            <p className="apx-profile-username">@{profile.username}</p>
          </div>
          {presence}
        </div>
        {gameLabel ? <span className="apx-profile-game-tag">{gameLabel}</span> : null}
        {profile.created_at ? <p className="mt-2 text-[9px] text-white/40">On APX since {new Date(profile.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p> : null}
        {showBiography && appearance.module_visibility.about && (profile.bio?.trim() || editable) ? (
          <div className={`apx-profile-bio${editable ? ' is-editable' : ''}`}>
            {editable ? <button type="button" className="apx-profile-bio-edit" onClick={() => onSelectSection('identity')} aria-label="Edit biography" /> : null}
            {profile.bio?.trim() ? <p>{profile.bio}</p> : <p className="apx-profile-empty-bio">Add a short introduction to your profile.</p>}
            {editable ? <span className="apx-profile-bio-hint">About me · Edit</span> : null}
          </div>
        ) : null}
      </div>
    </article>
  )
}
