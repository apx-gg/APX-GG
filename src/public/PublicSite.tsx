import { useEffect, useState, type ReactNode } from 'react'
import {
  Apple,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Bell,
  ChevronDown,
  Compass,
  Gamepad2,
  Globe,
  Menu,
  MessageSquare,
  Monitor,
  Pause,
  Play,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
  UsersRound,
  X,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import type { LucideIcon } from 'lucide-react'
import apxMark from '../assets/apx-mark.png'
import { Avatar } from '../components/Avatar.tsx'
import { supabase } from '../lib/supabase.ts'
import { APX_APP_VERSION } from '../lib/version.ts'
import { APX_DESKTOP_DOWNLOADS } from './downloads.ts'
import { formatWindowsInstallerSize, loadLatestVerifiedWindowsRelease, type VerifiedWindowsRelease } from './windowsRelease.ts'
import './public-site.css'

type WebsitePage = 'landing' | 'download'
type Platform = 'Windows' | 'macOS'

type PublicAccount = { username: string; displayName: string; avatarUrl: string | null }
type HeroFeature = { label: string; href?: string; icon: LucideIcon; comingSoon?: boolean }
const COPYRIGHT_YEAR = new Date().getFullYear()
const CURRENT_DESKTOP_VERSION = APX_APP_VERSION.replace(/^v/, '')

function detectPreferredPlatform(): Platform | null {
  if (typeof navigator === 'undefined') return null
  const userAgent = navigator.userAgent.toLowerCase()
  if (userAgent.includes('windows')) return 'Windows'
  if (userAgent.includes('macintosh') || userAgent.includes('mac os')) return 'macOS'
  return null
}

function detectPreferredDownloadPlatform(): Platform | 'Mobile' | null {
  if (typeof navigator === 'undefined') return null
  const userAgent = navigator.userAgent.toLowerCase()
  if (/iphone|ipad|ipod|android|mobile/.test(userAgent) || (navigator.maxTouchPoints > 1 && userAgent.includes('macintosh'))) return 'Mobile'
  if (userAgent.includes('windows')) return 'Windows'
  if (userAgent.includes('macintosh') || userAgent.includes('mac os')) return 'macOS'
  return null
}

type ProductPillar = {
  name: string
  headline: string
  description: string
  icon: LucideIcon
  status: 'Available' | 'Coming soon' | 'Roadmap'
  href?: string
  action?: string
}

const heroFeatures: HeroFeature[] = [
  { label: 'Friends', href: '/app/friends', icon: Users },
  { label: 'Messages', href: '/app/messages', icon: MessageSquare },
  { label: 'Communities', icon: Compass, comingSoon: true },
  { label: 'Performance', icon: ScanSearch, comingSoon: true },
]

const heroSlides = [
  { chapter: '01 / THE INTRODUCTION', firstLine: 'GAMING.', secondLine: 'RECONNECTED.', description: 'Your friends, your teams, your communities. Finally under one roof.' },
  { chapter: '02 / THE SOCIAL EXPERIENCE', firstLine: 'THE GAME ENDS.', secondLine: 'THE CONNECTION DOESN’T.', description: 'Stay connected long after the final round.' },
  { chapter: '03 / THE COMPETITIVE EXPERIENCE', firstLine: 'PLAY WITH PURPOSE.', secondLine: 'COMPETE WITH CONFIDENCE.', description: 'Find your team. Refine your game. Raise your standard.' },
  { chapter: '04 / THE PERSONAL EXPERIENCE', firstLine: 'NO TWO GAMERS', secondLine: 'ARE THE SAME.', description: 'Your platform shouldn’t be either.' },
  { chapter: '05 / THE COMMUNITY', firstLine: 'WE BUILD IT.', secondLine: 'YOU DEFINE IT.', description: 'A platform shaped by the people who actually play.' },
  { chapter: '06 / THE SIGNATURE', firstLine: 'WELCOME. TO.', secondLine: 'APX.', description: 'Built by gamers. For gamers.' },
]

const productPillars: ProductPillar[] = [
  {
    name: 'APX Social',
    headline: 'Keep your gaming circle close.',
    description: 'Connect through player profiles, friends, direct messages, group conversations, and voice calls.',
    icon: Users,
    status: 'Available',
    href: '/app/social',
    action: 'Open APX Social',
  },
  {
    name: 'APX Communities',
    headline: 'A home for the games you share.',
    description: 'Community spaces are part of the APX roadmap and are not available yet.',
    icon: Compass,
    status: 'Coming soon',
  },
  {
    name: 'APX Teams',
    headline: 'Bring your roster together.',
    description: 'Create a team workspace, manage your roster, plan scrims, and keep team conversations in one place.',
    icon: UsersRound,
    status: 'Available',
    href: '/app/teams',
    action: 'Explore APX Teams',
  },
  {
    name: 'APX Performance',
    headline: 'Make every session count.',
    description: 'Gameplay analysis, clips, and match history are planned for a future APX release.',
    icon: Gamepad2,
    status: 'Coming soon',
  },
  {
    name: 'APX Intel',
    headline: 'Stay close to what is changing.',
    description: 'A dedicated home for game updates and player-focused information is on the roadmap.',
    icon: Bell,
    status: 'Coming soon',
  },
  {
    name: 'APX Studio',
    headline: 'A future part of the APX ecosystem.',
    description: 'APX Studio is on the roadmap. More details will be shared when the product is ready.',
    icon: ShieldCheck,
    status: 'Roadmap',
  },
]

function BrandMark({ className = '' }: { className?: string }) {
  return (
    <a className={`public-brand ${className}`} href="/" aria-label="APX home">
      <span className="public-brand-mark">
        <img src={apxMark} alt="APX" />
        <svg aria-hidden="true" viewBox="0 0 671 177" preserveAspectRatio="none">
          <path fill="var(--apx-crimson)" d="M438 11H492L664 166H606Z" />
          <path fill="var(--apx-crimson)" d="M432 166H488L659 11H605Z" />
        </svg>
      </span>
    </a>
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
      setAccount({ username: data.username, displayName: data.display_name, avatarUrl: data.avatar_url })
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
        <nav className="public-nav" aria-label="Main navigation">
          <a href={featureHref}>Features</a>
          <a href="/download" aria-current={page === 'download' ? 'page' : undefined}>Download</a>
          <a href="/app">APX Web</a>
        </nav>
        <div className="public-header-actions">
          {account ? (
            <a className="public-account-avatar-link" href="/app/profile" aria-label={`Open APX profile for ${account.username}`} title={account.displayName}>
              <Avatar initials={account.username.slice(0, 1).toUpperCase()} size="sm" avatarUrl={account.avatarUrl} />
            </a>
          ) : <a className="public-login-link" href="/app/login">Log in</a>}
          <a className="public-header-cta" href="/download">Get APX <ArrowRight size={15} aria-hidden="true" /></a>
        </div>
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
      <nav id="public-mobile-navigation" className={`public-mobile-nav${menuOpen ? ' is-open' : ''}`} aria-label="Mobile navigation" aria-hidden={!menuOpen}>
        <a href={featureHref} onClick={closeMenu}>Features</a>
        <a href="/download" onClick={closeMenu}>Download APX</a>
        <a href="/app" onClick={closeMenu}>Open APX Web</a>
        {account
          ? <a href="/app/profile" onClick={closeMenu}>My APX profile</a>
          : <a href="/app/login" onClick={closeMenu}>Log in</a>}
        <a className="public-mobile-signup" href="/app/register" onClick={closeMenu}>Create your account</a>
      </nav>
    </header>
  )
}

function PageShell({ page, children }: { page: WebsitePage; children: ReactNode }) {
  useEffect(() => {
    document.title = page === 'download' ? 'Download APX Desktop' : 'APX — Your next session has a home.'
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (description) {
      description.content = page === 'download'
        ? 'Download the APX Desktop beta for Windows, check macOS availability, or open APX Web.'
        : 'Meet APX: connect with friends, keep conversations going, and bring your gaming circle into one place.'
    }
  }, [page])

  return (
    <div className="public-site">
      <SiteHeader page={page} />
      {children}
      <Footer />
    </div>
  )
}

function Footer() {
  return (
    <footer className="public-footer">
      <div className="public-footer-brand">
        <BrandMark />
        <p>Built by gamers. For gamers.</p>
      </div>
      <nav className="public-footer-links" aria-label="Footer navigation">
        <a href="/#features">Features</a>
        <a href="/download">Downloads</a>
        <a href="/app/whats-new">What’s New</a>
        <a href="/app/whats-new?view=report">Feedback</a>
        <a href="/app">APX Web</a>
      </nav>
      <span>© {COPYRIGHT_YEAR} APX</span>
    </footer>
  )
}

function Hero() {
  const [currentSlide, setCurrentSlide] = useState(0)
  const [isExiting, setIsExiting] = useState(false)
  const [isEntering, setIsEntering] = useState(false)
  const [rotationPaused, setRotationPaused] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const slide = heroSlides[currentSlide]

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (rotationPaused || reducedMotion) return

    let cycleTimer: number | undefined
    let transitionTimer: number | undefined
    let entranceTimer: number | undefined
    const scheduleNext = () => {
      cycleTimer = window.setTimeout(() => {
        cycleTimer = undefined
        if (document.hidden) {
          scheduleNext()
          return
        }

        setIsExiting(true)
        transitionTimer = window.setTimeout(() => {
          transitionTimer = undefined
          setCurrentSlide((active) => (active + 1) % heroSlides.length)
          setIsExiting(false)
          setIsEntering(true)
          entranceTimer = window.setTimeout(() => {
            entranceTimer = undefined
            setIsEntering(false)
          }, 2100)
          scheduleNext()
        }, 420)
      }, 6200)
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (cycleTimer !== undefined) window.clearTimeout(cycleTimer)
        cycleTimer = undefined
      } else if (cycleTimer === undefined && transitionTimer === undefined) {
        scheduleNext()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    scheduleNext()
    return () => {
      if (cycleTimer !== undefined) window.clearTimeout(cycleTimer)
      if (transitionTimer !== undefined) window.clearTimeout(transitionTimer)
      if (entranceTimer !== undefined) window.clearTimeout(entranceTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [reducedMotion, rotationPaused])

  return (
    <section className="public-hero" aria-labelledby="public-hero-heading">
      <div className="public-hero-atmosphere" aria-hidden="true"><div className="public-eclipse" /></div>
      <div className="public-hero-content">
        <p className={`public-eyebrow public-hero-eyebrow${isExiting ? ' is-exiting' : ''}${isEntering ? ' is-entering' : ''}`}><span className="public-hero-chapter">{slide.chapter}</span></p>
        <div className={`public-hero-message${isExiting ? ' is-exiting' : ''}${isEntering ? ' is-entering' : ''}`} aria-live="off">
          <h1 id="public-hero-heading"><span className="public-hero-line-primary">{slide.firstLine}</span><br /><span className="public-hero-line-accent">{slide.secondLine}</span></h1>
          <p className="public-hero-description">{slide.description}</p>
        </div>
        <div className="public-hero-actions">
          <a className="public-button public-button-primary" href="/app/register">Create Your Account <ArrowRight size={17} aria-hidden="true" /></a>
          <a className="public-button public-button-secondary" href="#features">Explore APX <ArrowUpRight size={16} aria-hidden="true" /></a>
        </div>
        <nav className="public-feature-strip" aria-label="Explore APX features">
          {heroFeatures.map(({ label, href, icon: Icon, comingSoon }) => {
            const content = <><Icon size={16} strokeWidth={1.7} aria-hidden="true" /><span>{label}{comingSoon ? <small>Coming soon</small> : null}</span></>
            return href
              ? <a className="public-feature-item" key={label} href={href}>{content}</a>
              : <span className="public-feature-item is-upcoming" key={label}>{content}</span>
          })}
        </nav>
      </div>
      <div className="public-hero-bottom">
        <button
          className="public-hero-pause"
          type="button"
          disabled={reducedMotion}
          aria-label={reducedMotion ? 'Text rotation disabled by reduced motion setting' : rotationPaused ? 'Resume headline rotation' : 'Pause headline rotation'}
          aria-pressed={rotationPaused}
          title={reducedMotion ? 'Text rotation is disabled by your reduced motion setting' : undefined}
          onClick={() => setRotationPaused((paused) => !paused)}
        >
          {rotationPaused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          <span>{reducedMotion ? 'Motion off' : rotationPaused ? 'Play' : 'Pause'}</span>
        </button>
        <a className="public-scroll-cue" href="#features" aria-label="Explore APX features">EXPLORE <ChevronDown size={16} aria-hidden="true" /></a>
        <span className="public-hero-sequence-count" aria-hidden="true">{String(currentSlide + 1).padStart(2, '0')} / 06</span>
      </div>
    </section>
  )
}

function ProductShowcase() {
  return (
    <section id="features" className="public-pillars public-section" aria-labelledby="pillars-heading">
      <header className="public-section-heading">
        <div>
          <p className="public-eyebrow">The APX ecosystem</p>
          <h2 id="pillars-heading">More than a place to play.</h2>
        </div>
        <p>Everything that makes gaming better, brought together.</p>
      </header>
      <div className="public-pillar-list">
        {productPillars.map(({ name, headline, description, icon: Icon, status, href, action }, index) => (
          <article className={`public-pillar${index % 2 ? ' is-reversed' : ''}`} key={name}>
            <div className="public-pillar-visual" aria-hidden="true">
              <span className="public-pillar-kicker">{name}</span>
              <Icon className="public-pillar-icon" size={64} strokeWidth={1.15} />
              <span className={`public-pillar-status is-${status.toLowerCase().replaceAll(' ', '-')}`}>
                <i />{status}
              </span>
            </div>
            <div className="public-pillar-copy">
              <p className="public-eyebrow">{status === 'Available' ? 'Available in APX' : 'On the APX roadmap'}</p>
              <h3>{headline}</h3>
              <p>{description}</p>
              {href && action ? <a className="public-text-link" href={href}>{action}<ArrowRight size={15} aria-hidden="true" /></a> : <span className="public-status-note">{status}</span>}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function PlatformLinks() {
  const [preferredPlatform] = useState<Platform | null>(detectPreferredPlatform)

  const options: { name: string; detail: string; href: string; icon: LucideIcon; priority: Platform | 'Web'; available: boolean }[] = [
    { name: 'Windows', detail: 'Desktop beta · x64', href: '/download', icon: Monitor, priority: 'Windows', available: true },
    { name: 'macOS', detail: 'Desktop installers in progress', href: '/download', icon: Apple, priority: 'macOS', available: false },
    { name: 'APX Web', detail: 'Available in your browser', href: '/app', icon: Globe, priority: 'Web', available: true },
  ]
  const orderedOptions = [...options].sort((a, b) => Number(b.priority === preferredPlatform) - Number(a.priority === preferredPlatform))

  return (
    <section id="download" className="public-download-section" aria-labelledby="download-heading">
      <div className="public-download-section-inner">
        <header className="public-section-heading">
          <div>
            <p className="public-eyebrow">Find your way into APX</p>
            <h2 id="download-heading">Your game. Your people.<br /><em>Your APX.</em></h2>
          </div>
          <p>Choose the way you want to connect. Desktop availability is clearly marked, and APX Web is ready now.</p>
        </header>
        <div className="public-platform-options">
          {orderedOptions.map(({ name, detail, href, icon: Icon, priority, available }) => {
            const isPreferred = priority === preferredPlatform
            return (
              <a className={`public-platform-option${isPreferred ? ' is-prioritized' : ''}`} href={href} key={name}>
                <Icon size={20} strokeWidth={1.65} aria-hidden="true" />
                <span><strong>{name}</strong><small>{detail}</small></span>
                {isPreferred ? <small className="public-recommended">For your device</small> : null}
                {available ? <ArrowUpRight size={16} aria-hidden="true" /> : <span className="public-coming-label">In progress</span>}
              </a>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function CommunitySection() {
  return (
    <section className="public-community public-section" aria-labelledby="community-heading">
      <div>
        <p className="public-eyebrow">Built around the community</p>
        <h2 id="community-heading">APX is shaped by the people who use it.</h2>
      </div>
      <div className="public-community-copy">
        <p>Every conversation, every idea, and every piece of feedback helps define what comes next.</p>
        <a className="public-button public-button-secondary" href="/app/whats-new?view=suggestions">Share an idea <ArrowUpRight size={15} aria-hidden="true" /></a>
        <a className="public-community-secondary-link" href="/app/whats-new?view=report">Report a problem</a>
      </div>
    </section>
  )
}

function FinalCallToAction() {
  return (
    <section className="public-final-cta" aria-labelledby="final-cta-heading">
      <BrandMark className="public-final-brand" />
      <h2 id="final-cta-heading">Make yourself at home.</h2>
      <div className="public-final-actions">
        <a className="public-button public-button-primary" href="/download">Get APX <ArrowRight size={16} aria-hidden="true" /></a>
        <a className="public-text-link" href="/app">Open APX Web <ArrowUpRight size={15} aria-hidden="true" /></a>
      </div>
    </section>
  )
}

function LandingPage() {
  return (
    <main>
      <Hero />
      <ProductShowcase />
      <PlatformLinks />
      <CommunitySection />
      <FinalCallToAction />
    </main>
  )
}

function DownloadCard({
  platform,
  edition,
  format,
  url,
  availabilityNote,
  children,
}: {
  platform: Platform
  edition: string
  format: '.exe' | '.dmg'
  url: string | null
  availabilityNote?: string
  children: ReactNode
}) {
  const Icon = platform === 'Windows' ? Monitor : Apple
  return (
    <article className="public-download-card">
      <div className="public-download-card-top">
        <span className="public-download-icon"><Icon size={23} strokeWidth={1.6} aria-hidden="true" /></span>
      </div>
      <div className="public-download-card-heading"><div><h2>{platform}</h2><p>APX Desktop for {platform} · {edition}</p></div><span>{format}</span></div>
      <p className="public-download-detail">{children}</p>
      {url
        ? <>
          <a className="public-button public-button-primary public-download-action" href={url} rel="noreferrer">Download for {platform} <ArrowDownToLine size={16} aria-hidden="true" /></a>
          {availabilityNote ? <p className="public-download-security-note"><ShieldAlert size={14} aria-hidden="true" />{availabilityNote}</p> : null}
        </>
        : <div className="public-coming-soon"><span className="public-coming-dot" />Installer temporarily unavailable.<small>Please check back soon.</small></div>}
    </article>
  )
}

function WindowsDownloadFeature({ release, loading }: { release: VerifiedWindowsRelease | null; loading: boolean }) {
  const currentRelease = release?.version === CURRENT_DESKTOP_VERSION ? release : null
  const version = currentRelease?.version ?? CURRENT_DESKTOP_VERSION

  return (
    <section className={`public-windows-featured-download${currentRelease ? ' is-verified' : ''}`} aria-labelledby="public-windows-download-title">
      <div className="public-windows-download-copy">
        <p className="public-eyebrow">APX DESKTOP <span>·</span> WINDOWS X64</p>
        <span className={`public-windows-download-status${currentRelease ? ' is-verified' : ''}`}>
          {currentRelease ? 'VERIFIED RELEASE' : loading ? 'CHECKING SIGNED RELEASE' : 'SIGNED RELEASE PENDING'}
        </span>
        <h2 id="public-windows-download-title">Download APX Desktop</h2>
        <p className="public-windows-download-description">
          {currentRelease
            ? 'The signed APX Desktop beta is ready for Windows 10 and 11.'
            : loading
              ? 'We’re checking for the current signed Windows release.'
              : `APX Desktop ${CURRENT_DESKTOP_VERSION} is the current release. Its signed Windows installer is not published yet.`}
        </p>
        <div className="public-windows-download-meta" aria-label="Installer details">
          <span><Monitor size={14} aria-hidden="true" />Windows 10 &amp; 11</span><span>x64</span><span>v{version}</span>{currentRelease ? <span>{formatWindowsInstallerSize(currentRelease.sizeBytes)}</span> : null}
        </div>
        {currentRelease
          ? <a className="public-button public-button-primary public-windows-download-button" href={currentRelease.downloadUrl} rel="noreferrer">Download Windows installer <ArrowDownToLine size={17} aria-hidden="true" /></a>
          : <span className="public-windows-download-pending">The v{CURRENT_DESKTOP_VERSION} installer will appear here when published.</span>}
        {currentRelease
          ? <div className="public-windows-release-details">
            <p>Verified publisher · {currentRelease.publisher}</p>
            <p>{currentRelease.version} · {formatWindowsInstallerSize(currentRelease.sizeBytes)} · Published {new Date(currentRelease.releaseDate).toLocaleDateString()}</p>
            <p className="public-windows-release-hash">SHA-256 · {currentRelease.sha256}</p>
            <div><a href={currentRelease.checksumsUrl} rel="noreferrer">Checksums</a><a href={currentRelease.releaseUrl} rel="noreferrer">Release notes</a></div>
          </div>
          : <p className="public-windows-download-note"><ShieldAlert size={15} aria-hidden="true" /> We won’t label an older installer as v{CURRENT_DESKTOP_VERSION}.</p>}
      </div>
      <div className="public-windows-download-art" aria-hidden="true">
        <div className="public-windows-download-art-grid" />
        <span className="public-windows-download-art-kicker">BUILT FOR YOUR SETUP</span>
        <span className="public-windows-download-art-logo">
          <img src={apxMark} alt="" />
          <svg aria-hidden="true" viewBox="0 0 671 177" preserveAspectRatio="none">
            <path fill="var(--apx-crimson)" d="M438 11H492L664 166H606Z" />
            <path fill="var(--apx-crimson)" d="M432 166H488L659 11H605Z" />
          </svg>
        </span>
        <span className="public-windows-download-art-version">APX DESKTOP <i /> {version}</span>
      </div>
    </section>
  )
}

function MobileAccessCard({ preferred = false }: { preferred?: boolean }) {
  return (
    <article className={`public-download-card public-mobile-download-card${preferred ? ' is-prioritized' : ''}`}>
      <div className="public-download-card-top">
        <span className="public-download-icon"><Smartphone size={23} strokeWidth={1.6} aria-hidden="true" /></span>
        {preferred ? <span className="public-recommended">For your device</span> : null}
      </div>
      <div className="public-download-card-heading"><div><h2>Mobile</h2><p>APX Web · mobile browser</p></div><span>WEB</span></div>
      <p className="public-download-detail">Open APX in your phone’s browser. Native iOS and Android installers aren’t available yet.</p>
      <a className="public-button public-button-primary public-mobile-download-action" href="/app">Open APX Web <ArrowUpRight size={15} aria-hidden="true" /></a>
    </article>
  )
}

function DownloadPage() {
  const [preferredPlatform] = useState<Platform | 'Mobile' | null>(detectPreferredDownloadPlatform)
  const [windowsRelease, setWindowsRelease] = useState<VerifiedWindowsRelease | null | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    void loadLatestVerifiedWindowsRelease(controller.signal)
      .then(setWindowsRelease)
      .catch(() => setWindowsRelease(null))
    return () => controller.abort()
  }, [])
  const cards = [
    { key: 'mac-arm', platform: 'macOS' as const, edition: 'Apple silicon', format: '.dmg' as const, url: APX_DESKTOP_DOWNLOADS.macosArm64, availabilityNote: 'Unsigned and not notarized. macOS may require a security confirmation on first launch.', detail: 'APX Desktop beta for Apple silicon Macs.' },
    { key: 'mac-intel', platform: 'macOS' as const, edition: 'Intel', format: '.dmg' as const, url: APX_DESKTOP_DOWNLOADS.macosX64, availabilityNote: 'Unsigned and not notarized. macOS may require a security confirmation on first launch.', detail: 'APX Desktop beta for Intel Macs.' },
  ]
  const orderedCards = [...cards].sort((a, b) => Number(b.platform === preferredPlatform) - Number(a.platform === preferredPlatform))

  return (
    <main className="public-download-page">
      <section className="public-download-intro">
        <p className="public-eyebrow">DOWNLOAD APX</p>
        <h1>Get APX.<br /><em>Find your people.</em></h1>
        <p>{windowsRelease
          ? 'Install APX Desktop on Windows or macOS, or start now in your browser.'
          : 'The APX Desktop betas are ready for Windows and macOS. You can also start now in your browser.'}</p>
      </section>
      <WindowsDownloadFeature release={windowsRelease ?? null} loading={windowsRelease === undefined} />
      <section className="public-download-security" aria-labelledby="public-windows-beta-heading">
        <span className="public-download-security-icon"><ShieldAlert size={19} aria-hidden="true" /></span>
        <div>
          <p className="public-eyebrow">UNSIGNED · BETA TESTING ONLY · WINDOWS X64</p>
          <h2 id="public-windows-beta-heading">APX Studio Editor {APX_DESKTOP_DOWNLOADS.windowsBeta.version}</h2>
          <p>This installer uses Compatibility capture. Native Experimental capture is available in development builds only.</p>
          <p>Sign in to GitHub with an account that has access to the APX repository. Keep Windows security protections enabled.</p>
          <a className="public-button public-button-secondary" href={APX_DESKTOP_DOWNLOADS.windowsBeta.installerUrl} rel="noreferrer">Download unsigned Windows beta <ArrowDownToLine size={16} aria-hidden="true" /></a>
          <p><a href={APX_DESKTOP_DOWNLOADS.windowsBeta.releaseUrl} rel="noreferrer">Beta release notes and SHA-256</a></p>
        </div>
      </section>
      <section className="public-download-options" aria-labelledby="public-download-options-heading">
        <header className="public-download-options-heading">
          <div><p className="public-eyebrow">MORE WAYS TO PLAY</p><h2 id="public-download-options-heading">Choose your setup</h2></div>
          <p>APX Web works on desktop and mobile. macOS installers are unsigned beta builds.</p>
        </header>
        <div className={`public-download-grid${preferredPlatform === 'Mobile' ? ' is-mobile-first' : ''}`} aria-label="APX downloads">
        {orderedCards.map((card) => <DownloadCard
          key={card.key}
          platform={card.platform}
          edition={card.edition}
          format={card.format}
          url={card.url}
          availabilityNote={card.availabilityNote}
        >{card.detail}</DownloadCard>)}
        <MobileAccessCard preferred={preferredPlatform === 'Mobile'} />
        </div>
      </section>
      <section className="public-web-option">
        <span className="public-web-option-icon"><Globe size={20} aria-hidden="true" /></span>
        <div><p className="public-eyebrow">Ready to play now</p><h2>Open APX Web</h2><p>Use APX in your browser today.</p></div>
        <a className="public-button public-button-secondary" href="/app">Open APX Web <ArrowUpRight size={16} aria-hidden="true" /></a>
      </section>
      <section className="public-download-security" aria-labelledby="public-download-security-heading">
        <span className="public-download-security-icon"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div>
          <p className="public-eyebrow">Windows security</p>
          <h2 id="public-download-security-heading">Windows release signing is in progress.</h2>
          <p>The available test build is unsigned. Production releases will be listed here after their publisher signature, timestamp, and checksum are verified. Keep Windows security protections enabled.</p>
          <a href="https://www.microsoft.com/en-us/wdsi/filesubmission" rel="noreferrer">Report a suspected Microsoft false positive <ArrowUpRight size={13} aria-hidden="true" /></a>
        </div>
      </section>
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
