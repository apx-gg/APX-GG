import { useEffect, useState, type ReactNode } from 'react'
import {
  Apple,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Gamepad2,
  Globe,
  Headphones,
  Menu,
  MessageCircle,
  MessageSquare,
  Monitor,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import type { LucideIcon } from 'lucide-react'
import apxMark from '../assets/apx-mark.png'
import { Avatar } from '../components/Avatar.tsx'
import { supabase } from '../lib/supabase.ts'
import { APX_DESKTOP_DOWNLOADS } from './downloads.ts'
import './public-site.css'

type WebsitePage = 'landing' | 'download'

type Feature = {
  icon: LucideIcon
  number: string
  title: string
  description: string
}

type PublicAccount = { username: string; displayName: string; avatarUrl: string | null }

const liveFeatures: Feature[] = [
  { icon: Users, number: '01', title: 'APX Social', description: 'Find your people, share what you play, and build your gaming circle.' },
  { icon: UserRound, number: '02', title: 'Player profiles', description: 'Make your APX identity yours with a profile built around how you play.' },
  { icon: Users, number: '03', title: 'Friends', description: 'Send requests, see who is around, and keep your squad close.' },
  { icon: MessageSquare, number: '04', title: 'Direct messages', description: 'One-to-one and group conversations with replies, reactions, and more.' },
  { icon: Headphones, number: '05', title: 'Voice communication', description: 'Jump into LiveKit voice calls and stay connected with your team.' },
  { icon: Bell, number: '06', title: 'Notifications', description: 'Keep up with friend requests, messages, and APX updates.' },
  { icon: MessageCircle, number: '07', title: 'Feedback Center', description: 'Send ideas and bug reports directly to the APX team.' },
  { icon: ShieldCheck, number: '08', title: 'Developer Center', description: 'A private workspace for the APX development team.' },
]

const plannedFeatures = ['Gameplay analysis', 'APX Intel', 'Communities', 'Teams & recruitment']
const montageSource = import.meta.env.VITE_APX_MONTAGE_SRC?.trim()
const montagePoster = '/media/apx-montage-poster.svg'

function BrandMark({ className = '' }: { className?: string }) {
  return (
    <a className={`public-brand ${className}`} href="/" aria-label="APX home">
      <span className="public-brand-mark">
        <img src={apxMark} alt="APX" />
        <svg aria-hidden="true" viewBox="0 0 671 177" preserveAspectRatio="none">
          <path fill="var(--public-crimson)" d="M438 11H492L664 166H606Z" />
          <path fill="var(--public-crimson)" d="M432 166H488L659 11H605Z" />
        </svg>
      </span>
    </a>
  )
}

function CinematicBackdrop() {
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return (
    <div className="public-cinema" aria-hidden="true">
      {montageSource && !reducedMotion ? (
        <video autoPlay muted loop playsInline preload="none" poster={montagePoster}>
          <source src={montageSource} type="video/mp4" />
        </video>
      ) : (
        <img src={montagePoster} alt="" fetchPriority="high" />
      )}
      <span className="public-cinema-shade" />
      <span className="public-cinema-grain" />
    </div>
  )
}

function SiteHeader({ page }: { page: WebsitePage }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [account, setAccount] = useState<PublicAccount | null>(null)
  const featureHref = page === 'landing' ? '#features' : '/#features'

  useEffect(() => {
    const client = supabase
    if (!client) return

    let active = true
    let requestVersion = 0
    const updateAccount = async (session: Session | null) => {
      const version = ++requestVersion
      const user = session?.user
      if (!user) {
        if (active) setAccount(null)
        return
      }

      const metadata = user.user_metadata
      const fallback: PublicAccount = {
        username: typeof metadata.username === 'string' ? metadata.username : 'APX',
        displayName: typeof metadata.display_name === 'string' ? metadata.display_name : 'APX player',
        avatarUrl: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null,
      }
      if (active) setAccount(fallback)

      const { data, error } = await client
        .from('profiles')
        .select('username,display_name,avatar_url')
        .eq('id', user.id)
        .maybeSingle()
      if (!active || version !== requestVersion || error || !data) return
      setAccount({
        username: data.username,
        displayName: data.display_name,
        avatarUrl: data.avatar_url,
      })
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      void updateAccount(session)
    })
    void client.auth.getSession().then(({ data }) => updateAccount(data.session))

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <header className="public-header">
      <div className="public-header-inner">
        <BrandMark />
        <nav className={`public-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
          <a href={featureHref} onClick={closeMenu}>Features</a>
          <a href="/download" onClick={closeMenu}>Download</a>
          <a className="public-nav-web" href="/app" onClick={closeMenu}>Open APX Web <ArrowUpRight size={14} /></a>
        </nav>
        <div className={`public-account-actions${account ? ' is-signed-in' : ''}`}>
          {account ? (
            <a className="public-account-avatar-link" href="/app/profile" aria-label={`Open APX profile for ${account.username}`} title={account.displayName}>
              <Avatar initials={account.username.slice(0, 1).toUpperCase()} size="sm" avatarUrl={account.avatarUrl} />
            </a>
          ) : (
            <>
              <a className="public-account-link" href="/app/login">Log in</a>
              <a className="public-account-signup" href="/app/register">Sign up</a>
            </>
          )}
        </div>
        <a className="public-header-cta" href="/download">Get APX <ArrowRight size={15} /></a>
        <button
          className="public-menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          aria-controls="public-mobile-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <div id="public-mobile-navigation" className={`public-mobile-nav${menuOpen ? ' is-open' : ''}`}>
        <a href={featureHref} onClick={closeMenu}>Features</a>
        <a href="/download" onClick={closeMenu}>Download APX</a>
        <a href="/app" onClick={closeMenu}>Open APX Web <ArrowUpRight size={14} /></a>
        {account ? <a href="/app/profile" onClick={closeMenu}>My APX profile</a> : <>
          <a href="/app/login" onClick={closeMenu}>Log in</a>
          <a href="/app/register" onClick={closeMenu}>Sign up</a>
        </>}
      </div>
    </header>
  )
}

function PageShell({ page, children }: { page: WebsitePage; children: ReactNode }) {
  useEffect(() => {
    document.title = page === 'download' ? 'Download APX Desktop' : 'APX — Built by Gamers. For Gamers.'
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (description) {
      description.content = page === 'download'
        ? 'Get APX for Windows and macOS when desktop downloads are ready, or open APX Web now.'
        : 'Meet APX: your game, your people, your APX. Connect through profiles, friends, messages, and voice.'
    }
  }, [page])

  return (
    <div className="public-site">
      <SiteHeader page={page} />
      {children}
      <footer className="public-footer">
        <BrandMark />
        <p>BUILT BY GAMERS. FOR GAMERS.</p>
        <a href="/app">Open APX Web <ArrowUpRight size={14} /></a>
        <span>© {new Date().getFullYear()} APX</span>
      </footer>
    </div>
  )
}

function FeatureCard({ feature }: { feature: Feature }) {
  const Icon = feature.icon
  return (
    <article className="public-feature-card">
      <div className="public-feature-top"><span>{feature.number}</span><Icon size={19} strokeWidth={1.7} /></div>
      <h3>{feature.title}</h3>
      <p>{feature.description}</p>
    </article>
  )
}

function LandingPage() {
  return (
    <>
      <main>
        <section className="public-hero">
          <CinematicBackdrop />
          <div className="public-hero-inner">
            <div className="public-hero-copy">
              <p className="public-eyebrow"><span /> BUILT BY GAMERS. FOR GAMERS.</p>
              <h1>YOUR GAME.<br />YOUR PEOPLE.<br /><span>YOUR APX.</span></h1>
              <p className="public-hero-description">The place to find your people, stay connected, and make every session feel like your own.</p>
              <div className="public-hero-actions">
                <a className="public-button public-button-primary" href="/download">Download APX <ArrowDownToLine size={17} /></a>
                <a className="public-button public-button-secondary" href="/app">Open APX Web <ArrowUpRight size={16} /></a>
              </div>
              <div className="public-hero-footnote"><span>OVERCOME.</span><span>PLAY TOGETHER. GO FURTHER.</span></div>
            </div>
            <div className="public-hero-index" aria-hidden="true"><span>APX / 001</span><i /></div>
          </div>
          <a className="public-scroll-cue" href="#features"><span /> EXPLORE APX</a>
        </section>

        <section id="features" className="public-features public-section">
          <div className="public-section-heading">
            <div>
              <p className="public-eyebrow"><span /> THE APX ECOSYSTEM</p>
              <h2>Built for the moments<br /><em>between matches.</em></h2>
            </div>
            <p className="public-section-intro">Your squad, your conversations, your corner of gaming. APX brings the social side of play together in one place.</p>
          </div>
          <div className="public-feature-grid">
            {liveFeatures.map((feature) => <FeatureCard key={feature.number} feature={feature} />)}
          </div>
          <div className="public-feature-note"><span className="public-live-dot" /> AVAILABLE NOW <span className="public-feature-note-divider">/</span> APX SOCIAL IS LIVE</div>
        </section>

        <section className="public-planned public-section" aria-labelledby="planned-heading">
          <div className="public-planned-heading">
            <p className="public-eyebrow"><span /> THE ROAD AHEAD</p>
            <h2 id="planned-heading">More to overcome.</h2>
            <p>We’re building the wider APX ecosystem with gamers at every step.</p>
          </div>
          <div className="public-planned-list">
            {plannedFeatures.map((feature, index) => (
              <div className="public-planned-item" key={feature}><span>0{index + 1}</span><strong>{feature}</strong><small>PLANNED</small></div>
            ))}
          </div>
        </section>

        <section className="public-final-cta">
          <div className="public-final-cta-mark" aria-hidden="true">APX</div>
          <p className="public-eyebrow"><span /> YOUR NEXT SESSION STARTS HERE</p>
          <h2>YOUR GAME.<br />YOUR PEOPLE.<br /><span>YOUR APX.</span></h2>
          <div className="public-hero-actions">
            <a className="public-button public-button-primary" href="/download">Download APX <ArrowDownToLine size={17} /></a>
            <a className="public-button public-button-secondary" href="/app">Open APX Web <ArrowUpRight size={16} /></a>
          </div>
        </section>
      </main>
    </>
  )
}

function DownloadCard({
  platform,
  edition,
  format,
  url,
  children,
}: {
  platform: 'Windows' | 'macOS'
  edition: string
  format: '.exe' | '.dmg'
  url: string | null
  children: ReactNode
}) {
  const Icon = platform === 'Windows' ? Monitor : Apple
  return (
    <article className="public-download-card">
      <div className="public-download-icon"><Icon size={25} strokeWidth={1.6} /></div>
      <div className="public-download-card-heading"><div><h2>{platform}</h2><p>APX Desktop for {platform} · {edition}</p></div><span>{format}</span></div>
      <p className="public-download-detail">{children}</p>
      {url
        ? <a className="public-button public-button-primary public-download-action" href={url}>Download for {platform} <ArrowDownToLine size={16} /></a>
        : <div className="public-coming-soon">TEMPORARILY UNAVAILABLE <span>macOS installers are being signed and notarized before release.</span></div>}
    </article>
  )
}

function DownloadPage() {
  return (
    <main className="public-download-page">
      <section className="public-download-intro">
        <p className="public-eyebrow"><span /> APX DESKTOP BETA · v0.2.0</p>
        <h1>Your squad.<br /><em>One launch away.</em></h1>
        <p>Get the APX Desktop beta for Windows. Signed and notarized macOS installers are in progress. APX Web is available now, too.</p>
      </section>
      <section className="public-download-grid" aria-label="Desktop downloads">
        <DownloadCard platform="Windows" edition="x64 · Windows 10 and 11" format=".exe" url={APX_DESKTOP_DOWNLOADS.windows}>APX Desktop beta installer for 64-bit Windows.</DownloadCard>
        <DownloadCard platform="macOS" edition="Apple silicon" format=".dmg" url={APX_DESKTOP_DOWNLOADS.macosArm64}>APX Desktop beta for Apple silicon Macs.</DownloadCard>
        <DownloadCard platform="macOS" edition="Intel" format=".dmg" url={APX_DESKTOP_DOWNLOADS.macosX64}>APX Desktop beta for Intel Macs.</DownloadCard>
      </section>
      <section className="public-web-option">
        <div className="public-web-option-icon"><Globe size={21} /></div>
        <div><p className="public-eyebrow">READY TO PLAY NOW</p><h2>Open APX Web</h2><p>Use the APX experience already available in your browser.</p></div>
        <a className="public-button public-button-secondary" href="/app">Open APX Web <ArrowUpRight size={16} /></a>
      </section>
      <section className="public-download-footnote"><Gamepad2 size={17} /><p>BUILT BY GAMERS. FOR GAMERS.<br /><span>Choose the installer that matches your computer.</span></p></section>
    </main>
  )
}

export function PublicSite({ initialPage = 'landing' }: { initialPage?: WebsitePage }) {
  return (
    <PageShell page={initialPage}>
      {initialPage === 'download' ? <DownloadPage /> : <LandingPage />}
    </PageShell>
  )
}
