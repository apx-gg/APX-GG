export type Profile = {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  banner_url: string | null
  bio: string | null
  team_badge_team_id?: string | null
  created_at: string
  updated_at: string
}
