import { supabase } from '../lib/supabase.ts'

function client() {
  if (!supabase) throw new Error('APX is not connected to Supabase. Check the local environment configuration.')
  return supabase
}

function explain(error: { code?: string; message: string }): never {
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883' || error.code === 'PGRST202') {
    throw new Error('APX Store and progression need the economy migration applied to this Supabase project.')
  }
  throw new Error(error.message)
}

export type EconomySnapshot = {
  points_balance: number; lifetime_points_earned: number; lifetime_points_spent: number
  total_xp: number; level: number; current_level_xp: number; next_level_xp: number | null
  xp_into_level: number; xp_for_level: number | null; current_streak: number; best_streak: number
  last_daily_claim: string | null; daily_claim_available: boolean
}
export type StoreItem = {
  item_id: string; name: string; description: string; category: string; rarity: string
  price_points: number; preview_asset_url: string; is_featured: boolean; is_permanent: boolean
}
export type InventoryItem = { id: string; item_id: string; acquired_at: string; catalog: StoreItem }
export type LedgerEntry = { id: string; amount: number; source: string; created_at: string; transaction_type?: string }
export type Achievement = { achievement_id: string; name: string; description: string; icon: string; category: string; rarity: string; hidden_until_unlocked: boolean; xp_reward: number; points_reward: number }
export type FeaturedAchievement = Pick<Achievement, 'achievement_id' | 'name' | 'description' | 'rarity'>
export type RewardConfig = { reward_code: string; title: string; currency: string; amount: number; period: string; enabled: boolean; max_per_user_period: number }

export async function isEconomyAdmin(): Promise<boolean> {
  const { data, error } = await client().rpc('is_apx_economy_admin')
  if (error) explain(error)
  return Boolean(data)
}

export async function loadEconomySnapshot(): Promise<EconomySnapshot> {
  const { data, error } = await client().rpc('apx_my_economy_snapshot')
  if (error) explain(error)
  return data as EconomySnapshot
}
export async function loadStoreCatalog(): Promise<StoreItem[]> {
  const { data, error } = await client().from('apx_store_catalog').select('item_id,name,description,category,rarity,price_points,preview_asset_url,is_featured,is_permanent').eq('is_enabled', true).eq('availability', 'available').order('sort_order')
  if (error) explain(error)
  return (data ?? []) as StoreItem[]
}
export async function loadInventory(): Promise<{ items: InventoryItem[]; equippedId: string | null }> {
  const db = client()
  const [{ data, error }, { data: equipped, error: equipError }] = await Promise.all([
    db.from('apx_user_inventory').select('id,item_id,acquired_at,catalog:apx_store_catalog(item_id,name,description,category,rarity,price_points,preview_asset_url,is_featured,is_permanent)').order('acquired_at', { ascending: false }),
    db.from('apx_equipped_cosmetics').select('item_id').eq('customization_type', 'profile_banner').maybeSingle(),
  ])
  if (error) explain(error)
  if (equipError) explain(equipError)
  return { items: ((data ?? []) as unknown as Array<InventoryItem & { catalog: StoreItem | StoreItem[] }>).map((row) => ({ ...row, catalog: Array.isArray(row.catalog) ? row.catalog[0] : row.catalog })), equippedId: equipped?.item_id ?? null }
}
export async function loadLedger(): Promise<{ currency: LedgerEntry[]; xp: LedgerEntry[] }> {
  const db = client()
  const [{ data: currency, error }, { data: xp, error: xpError }] = await Promise.all([
    db.from('apx_currency_ledger').select('id,amount,source,created_at,transaction_type').order('created_at', { ascending: false }).limit(12),
    db.from('apx_xp_ledger').select('id,amount,source,created_at').order('created_at', { ascending: false }).limit(12),
  ])
  if (error) explain(error)
  if (xpError) explain(xpError)
  return { currency: (currency ?? []) as LedgerEntry[], xp: (xp ?? []) as LedgerEntry[] }
}
export async function loadAchievements(): Promise<{ definitions: Achievement[]; unlocked: Set<string>; featured: string[] }> {
  const db = client()
  const [{ data, error }, { data: userAwards, error: awardError }] = await Promise.all([
    db.from('apx_achievements').select('achievement_id,name,description,icon,category,rarity,hidden_until_unlocked,xp_reward,points_reward').eq('enabled', true).order('category'),
    db.from('apx_user_achievements').select('achievement_id,featured_position').not('unlocked_at', 'is', null).order('featured_position', { ascending: true, nullsFirst: false }),
  ])
  if (error) explain(error)
  if (awardError) explain(awardError)
  return { definitions: (data ?? []) as Achievement[], unlocked: new Set((userAwards ?? []).map((row) => row.achievement_id)), featured: (userAwards ?? []).filter((row) => row.featured_position !== null).map((row) => row.achievement_id) }
}
export async function setFeaturedAchievements(ids: string[]) {
  const { error } = await client().rpc('apx_set_featured_achievements', { p_achievement_ids: ids })
  if (error) explain(error)
}
export async function loadFeaturedAchievements(userId: string): Promise<FeaturedAchievement[]> {
  const { data, error } = await client().from('apx_user_achievements').select('achievement_id,award:apx_achievements!inner(name,description,rarity,hidden_until_unlocked)').eq('user_id', userId).not('unlocked_at', 'is', null).not('featured_position', 'is', null).order('featured_position')
  if (error) explain(error)
  return ((data ?? []) as unknown as Array<{ achievement_id: string; award: { name: string; description: string; rarity: string; hidden_until_unlocked: boolean } | Array<{ name: string; description: string; rarity: string; hidden_until_unlocked: boolean }> }>).flatMap((row) => {
    const award = Array.isArray(row.award) ? row.award[0] : row.award
    return award && (!award.hidden_until_unlocked) ? [{ achievement_id: row.achievement_id, ...award }] : []
  })
}
export async function claimDailyReward() {
  const { data, error } = await client().rpc('apx_daily_checkin')
  if (error) explain(error)
  return data as { points_awarded: number; streak_bonus: number; points_balance: number; current_streak: number }
}
export async function purchaseStoreItem(itemId: string) {
  const { data, error } = await client().rpc('apx_purchase_store_item', { p_item_id: itemId, p_idempotency_key: crypto.randomUUID() })
  if (error) explain(error)
  return data as { points_balance: number; price_points: number }
}
export async function equipCosmetic(itemId: string | null) {
  const { error } = await client().rpc('apx_equip_cosmetic', { p_item_id: itemId })
  if (error) explain(error)
}
export async function loadAdminEconomyConfig(): Promise<{ rewards: RewardConfig[]; items: StoreItem[] }> {
  const db = client()
  const [{ data: rewards, error }, { data: items, error: itemError }] = await Promise.all([
    db.from('apx_economy_rewards').select('reward_code,title,currency,amount,period,enabled,max_per_user_period').order('reward_code'),
    db.from('apx_store_catalog').select('item_id,name,description,category,rarity,price_points,preview_asset_url,is_featured,is_permanent,is_enabled').order('sort_order'),
  ])
  if (error) explain(error)
  if (itemError) explain(itemError)
  return { rewards: (rewards ?? []) as RewardConfig[], items: (items ?? []) as StoreItem[] }
}
export async function adminSetRewardConfig(config: Pick<RewardConfig, 'reward_code' | 'amount' | 'enabled' | 'max_per_user_period'>, reason: string) {
  const { error } = await client().rpc('apx_admin_set_reward_config', { p_reward_code: config.reward_code, p_amount: config.amount, p_enabled: config.enabled, p_max_per_user_period: config.max_per_user_period, p_reason: reason })
  if (error) explain(error)
}
export async function adminSetStoreItem(itemId: string, pricePoints: number, enabled: boolean, reason: string) {
  const { error } = await client().rpc('apx_admin_set_store_item', { p_item_id: itemId, p_price_points: pricePoints, p_enabled: enabled, p_reason: reason })
  if (error) explain(error)
}
export async function adminIssueReward(userId: string, rewardCode: string, activityId: string | null, reason: string) {
  const { error } = await client().rpc('apx_admin_issue_reward', { p_user_id: userId, p_reward_code: rewardCode, p_activity_id: activityId, p_idempotency_key: crypto.randomUUID(), p_reason: reason })
  if (error) explain(error)
}
export async function adminUnlockAchievement(userId: string, achievementId: string, reason: string, sourceId: string | null) {
  const { error } = await client().rpc('apx_admin_unlock_achievement', { p_user_id: userId, p_achievement_id: achievementId, p_reason: reason, p_source_id: sourceId })
  if (error) explain(error)
}
export async function loadEquippedProfileBanner(userId: string): Promise<string | null> {
  const db = client()
  const { data, error } = await db.from('apx_equipped_cosmetics').select('item_id').eq('user_id', userId).eq('customization_type', 'profile_banner').maybeSingle()
  if (error) explain(error)
  if (!data?.item_id) return null
  const { data: item, error: itemError } = await db.from('apx_store_catalog').select('preview_asset_url').eq('item_id', data.item_id).maybeSingle()
  if (itemError) explain(itemError)
  return item?.preview_asset_url ?? null
}
