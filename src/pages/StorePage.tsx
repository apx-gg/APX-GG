import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, Coins, LoaderCircle, PackageOpen, ShoppingBag, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { Modal } from '../components/Modal.tsx'
import { card, primaryButton, secondaryButton } from '../styles/ui.ts'
import { claimDailyReward, equipCosmetic, loadEconomySnapshot, loadInventory, loadStoreCatalog, purchaseStoreItem, type EconomySnapshot, type InventoryItem, type StoreItem } from '../services/economy.ts'

type Tab = 'store' | 'inventory'
const rarityTone: Record<string, string> = { common: 'text-muted', uncommon: 'text-emerald-300', rare: 'text-sky-300', epic: 'text-violet-300', legendary: 'text-amber-300' }

export function StorePage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<Tab>('store')
  const [snapshot, setSnapshot] = useState<EconomySnapshot | null>(null)
  const [catalog, setCatalog] = useState<StoreItem[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [equippedId, setEquippedId] = useState<string | null>(null)
  const [selected, setSelected] = useState<StoreItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  async function refresh() {
    const [nextSnapshot, nextCatalog, nextInventory] = await Promise.all([loadEconomySnapshot(), loadStoreCatalog(), loadInventory()])
    setSnapshot(nextSnapshot); setCatalog(nextCatalog); setInventory(nextInventory.items); setEquippedId(nextInventory.equippedId)
  }
  useEffect(() => { let active = true; setLoading(true); void refresh().catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'The APX Store could not be loaded.') }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [user?.id])
  const filtered = useMemo(() => catalog.filter((item) => `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase())), [catalog, query])

  async function doClaim() {
    setBusy(true); setError(null); setNotice(null)
    try { const reward = await claimDailyReward(); await refresh(); setNotice(`+${reward.points_awarded} APX Points added. You’re on a ${reward.current_streak}-day streak.`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Daily reward could not be claimed.') } finally { setBusy(false) }
  }
  async function doPurchase() {
    if (!selected) return
    setBusy(true); setError(null)
    try { await purchaseStoreItem(selected.item_id); setNotice(`${selected.name} added to your inventory.`); setSelected(null); await refresh(); setTab('inventory') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Purchase could not be completed.') } finally { setBusy(false) }
  }
  async function doEquip(item: InventoryItem) {
    setBusy(true); setError(null)
    try { await equipCosmetic(equippedId === item.item_id ? null : item.item_id); setEquippedId(equippedId === item.item_id ? null : item.item_id); setNotice(equippedId === item.item_id ? 'Profile banner removed.' : `${item.catalog.name} equipped on your profile.`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Cosmetic could not be equipped.') } finally { setBusy(false) }
  }

  return <div className="mx-auto max-w-6xl space-y-5">
    <section className={`${card} relative isolate overflow-hidden p-5 sm:p-8`}>
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_82%_8%,rgba(193,18,47,.3),transparent_48%),linear-gradient(115deg,rgba(193,18,47,.08),transparent_52%)]" />
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="max-w-2xl"><p className="flex items-center gap-2 text-[10px] font-semibold tracking-[.2em] text-accent-soft"><ShoppingBag size={14}/> APX STORE</p><h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-5xl">Make your profile<br className="hidden sm:block"/> feel like yours.</h1><p className="mt-4 max-w-xl text-sm leading-6 text-muted">Earn APX Points, unlock profile cosmetics, and show your style across APX.</p></div>
        <div className="min-w-48 rounded-xl border border-white/10 bg-black/25 p-4"><p className="text-[10px] font-semibold tracking-[.15em] text-muted">YOUR BALANCE</p><p className="mt-2 flex items-center gap-2 text-2xl font-semibold text-ink"><Coins size={20} className="text-accent-soft"/>{snapshot?.points_balance ?? '—'} <span className="text-xs font-medium text-muted">APX Points</span></p><Link className="mt-2 inline-flex text-xs text-accent-soft hover:text-ink" to="/progression">View progression →</Link></div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 sm:p-4"><div><p className="text-sm font-semibold text-ink">Daily drop <span className="ml-2 text-xs font-normal text-muted">{snapshot?.current_streak ?? 0} day streak</span></p><p className="mt-1 text-xs text-muted">Check in today to collect points and keep your streak alive.</p></div><button disabled={busy || loading || !snapshot?.daily_claim_available} onClick={() => void doClaim()} className={primaryButton}>{busy ? <LoaderCircle size={15} className="animate-spin"/> : <Sparkles size={15}/>} {snapshot?.daily_claim_available ? 'Claim daily reward' : 'Claimed today'}</button></div>
    </section>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3"><div className="flex gap-2"><button onClick={() => setTab('store')} className={`${tab === 'store' ? primaryButton : secondaryButton}`}>Store</button><button onClick={() => setTab('inventory')} className={`${tab === 'inventory' ? primaryButton : secondaryButton}`}>My inventory <span className="ml-1 opacity-70">{inventory.length}</span></button></div>{tab === 'store' && <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cosmetics" aria-label="Search cosmetics" className="w-full max-w-xs rounded-lg border border-line bg-black/25 px-3 py-2 text-sm text-ink outline-none focus:border-accent/60"/>}</div>
    {notice && <p role="status" className="rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-sm text-emerald-200">{notice}</p>}{error && <p role="alert" className="rounded-lg border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-rose-200">{error}</p>}
    {loading ? <div className="flex items-center gap-2 py-12 text-sm text-muted"><LoaderCircle size={17} className="animate-spin"/> Loading your APX Store…</div> : tab === 'store' ? <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="APX profile cosmetics">{filtered.map((item) => <article key={item.item_id} className={`${card} group overflow-hidden p-3`}><div className="relative aspect-[2.4/1] overflow-hidden rounded-lg bg-black/40"><img src={item.preview_asset_url} alt={`${item.name} banner preview`} className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"/>{item.is_featured && <span className="absolute left-2 top-2 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 text-[9px] font-semibold tracking-[.12em] text-ink">FEATURED</span>}</div><div className="p-2 pt-4"><div className="flex items-start justify-between gap-3"><div><p className={`text-[9px] font-semibold uppercase tracking-[.15em] ${rarityTone[item.rarity] ?? 'text-muted'}`}>{item.rarity} · Profile banner</p><h2 className="mt-1 text-base font-semibold text-ink">{item.name}</h2></div><p className="flex shrink-0 items-center gap-1 text-sm font-semibold text-ink"><Coins size={14} className="text-accent-soft"/>{item.price_points}</p></div><p className="mt-2 min-h-10 text-xs leading-5 text-muted">{item.description}</p><button onClick={() => setSelected(item)} disabled={inventory.some((owned) => owned.item_id === item.item_id)} className={`${secondaryButton} mt-4 w-full justify-center`}>{inventory.some((owned) => owned.item_id === item.item_id) ? <><Check size={14}/> Owned</> : 'View item'}</button></div></article>)}{filtered.length === 0 && <div className={`${card} col-span-full p-8 text-center text-sm text-muted`}>{catalog.length ? 'No cosmetics match that search.' : 'The Store catalog is being stocked. Check back soon.'}</div>}</section> : <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{inventory.map((item) => <article key={item.id} className={`${card} overflow-hidden p-3`}><img src={item.catalog.preview_asset_url} alt={`${item.catalog.name} banner`} className="aspect-[2.4/1] w-full rounded-lg object-cover"/><div className="flex items-center justify-between gap-3 p-2 pt-4"><div><h2 className="text-sm font-semibold text-ink">{item.catalog.name}</h2><p className="mt-1 text-[10px] uppercase tracking-wider text-muted">Profile banner</p></div><button disabled={busy} onClick={() => void doEquip(item)} className={equippedId === item.item_id ? secondaryButton : primaryButton}>{equippedId === item.item_id ? <><Check size={14}/> Equipped</> : 'Equip'}</button></div></article>)}{!inventory.length && <div className={`${card} col-span-full flex flex-col items-center p-10 text-center`}><PackageOpen className="text-muted"/><p className="mt-3 text-sm font-semibold text-ink">Your collection starts here</p><p className="mt-1 text-xs text-muted">Pick up a profile banner to personalize your player card.</p><button className={`${secondaryButton} mt-4`} onClick={() => setTab('store')}>Browse the store</button></div>}</section>}
    <section className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs leading-5 text-muted">APX Points are earned in APX and can only be used for in-app cosmetics.</p><Link to="/awards" className="inline-flex items-center gap-2 text-xs font-semibold text-accent-soft hover:text-ink">See your awards <ArrowUpRight size={14}/></Link></section>
    {selected && <Modal title={selected.name} onClose={() => setSelected(null)}><img src={selected.preview_asset_url} alt={`${selected.name} preview`} className="aspect-[2.2/1] w-full rounded-lg object-cover"/><p className="mt-4 text-sm leading-6 text-muted">{selected.description}</p><div className="mt-4 flex justify-between border-t border-line pt-4 text-sm"><span className="text-muted">Price</span><span className="flex items-center gap-1 font-semibold text-ink"><Coins size={15} className="text-accent-soft"/>{selected.price_points} APX Points</span></div><p className="mt-2 text-xs text-muted">Your balance: {snapshot?.points_balance ?? 0} APX Points</p><button disabled={busy || (snapshot?.points_balance ?? 0) < selected.price_points} onClick={() => void doPurchase()} className={`${primaryButton} mt-5 w-full justify-center`}>{busy ? <LoaderCircle size={15} className="animate-spin"/> : <ArrowDownLeft size={15}/>} {(snapshot?.points_balance ?? 0) < selected.price_points ? 'Not enough points' : 'Unlock cosmetic'}</button></Modal>}
  </div>
}
