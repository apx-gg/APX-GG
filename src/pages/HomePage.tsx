import { Activity, ArrowRight, Compass, Newspaper, ScanSearch, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ActionCard } from '../components/ActionCard.tsx'
import { AnalysisList } from '../components/AnalysisList.tsx'
import { CommunityPost } from '../components/CommunityPost.tsx'
import { FeaturedAnalysis } from '../components/FeaturedAnalysis.tsx'
import { FriendsPanel } from '../components/FriendsPanel.tsx'
import { RoadmapHomeWidget } from '../components/RoadmapHomeWidget.tsx'
import { GameCard } from '../components/GameCard.tsx'
import { SectionHeading } from '../components/SectionHeading.tsx'
import { useAppState } from '../context/AppState.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { analyses, demoUser, gameById, games } from '../data/library.ts'
import { greeting } from '../lib/greeting.ts'
import { card, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

export function HomePage() {
  const { selectedGameId, openAnalysis, posts, openReport } = useAppState()
  const { profile } = useAuth()
  const displayName = profile?.display_name ?? demoUser.name
  const game = gameById(selectedGameId)
  const featured = analyses.find((item) => item.gameId === selectedGameId) ?? analyses[0]
  const recent = analyses.filter((item) => item.id !== featured?.id).slice(0, 3)

  return (
    <div className="space-y-4">
      <section className="grid gap-3 xl:grid-cols-[minmax(0,1.65fr)_minmax(250px,0.8fr)]">
        <div className="hero-panel relative isolate overflow-hidden rounded-xl border border-line p-5 sm:p-7">
          <div className="relative z-10 max-w-2xl">
            <p className="text-sm text-muted">{greeting()}, {displayName.split(' ')[0]}.</p>
            <p className="mt-4 text-[11px] font-semibold tracking-[0.2em] text-accent-soft">APX.GG · OVERCOME</p>
            <h1 className="mt-2 text-3xl font-semibold leading-[1.08] tracking-tight text-ink sm:text-5xl">
              Stop guessing.<br />Start <span className="text-accent-soft">improving.</span>
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-muted">Analyze. Learn. Overcome. Your next improvement starts here.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" className={primaryButton} onClick={() => openAnalysis()}>
                <Activity size={16} /> Analyze your gameplay <ArrowRight size={15} />
              </button>
              <Link to="/history" className={secondaryButton}>Explore sample reviews</Link>
            </div>
          </div>
          <div className="hero-orbit" aria-hidden="true" />
        </div>

        <aside className={`${card} relative overflow-hidden p-5`}>
          <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
          <div className="relative">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-medium tracking-[0.16em] text-accent-soft">CURRENT FOCUS</span>
              <span className="rounded-full border border-line px-2 py-1 text-[10px] text-muted">DEMO CONTENT</span>
            </div>
            <div className="mt-7 flex items-center gap-3">
              <span className="h-12 w-1 rounded-full" style={{ backgroundColor: game.accent }} />
              <div>
                <p className="text-[11px] text-muted">Selected game</p>
                <h2 className="mt-1 text-lg font-semibold text-ink">{game.name}</h2>
              </div>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted">{game.blurb}</p>
            <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
              <span className="text-xs text-muted">Mouse, keyboard, or controller</span>
              <span className="text-xs font-medium text-accent-soft">Analyze · Improve</span>
            </div>
          </div>
        </aside>
      </section>

      <RoadmapHomeWidget />

      <section className="grid gap-3 md:grid-cols-3" aria-label="APX core actions">
        <ActionCard icon={ScanSearch} title="Gameplay Analysis" description="Understand what happened, why it happened, and how to improve." label="Analyze Gameplay" onClick={() => openAnalysis()} />
        <ActionCard icon={Users} title="APX Social" description="Connect with players, share clips, and get feedback." label="Explore Community" to="/social" />
        <ActionCard icon={Newspaper} title="APX Intel" description="Stay informed about the games you play." label="Explore Updates" to="/intel" />
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <main className="min-w-0 space-y-4">
          {featured ? <FeaturedAnalysis analysis={featured} /> : null}

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(260px,0.9fr)]">
            <section className={`${card} p-4`}>
              <SectionHeading title="Recent sample reviews" to="/history" action="View all" />
              <p className="mb-3 text-[11px] text-muted">Hand-written examples · not your match history</p>
              <AnalysisList items={recent} />
            </section>
            <section className="improvement-panel rounded-xl border border-line p-4 sm:p-5">
              <div className="flex items-center gap-2 text-accent-soft">
                <Compass size={17} />
                <p className="text-[11px] font-semibold tracking-[0.13em]">PRACTICE THIS NEXT</p>
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">One clear adjustment</h2>
              <p className="mt-2 text-sm leading-6 text-muted">{featured?.insight ?? 'Choose a sample review to find a practice focus.'}</p>
              <p className="mt-4 border-t border-line pt-3 text-xs leading-5 text-muted">Demonstration insight · AI gameplay analysis is not connected.</p>
              {featured ? (
                <button type="button" className={`mt-4 inline-flex items-center gap-2 text-sm font-medium text-accent-soft hover:text-ink ${focusRing}`} onClick={() => openReport(featured.id)}>
                  Open sample report <ArrowRight size={15} />
                </button>
              ) : null}
            </section>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <section>
              <SectionHeading title="Your games" />
              <p className="mb-3 text-[11px] text-muted">Select a game to focus the dashboard examples.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {games.map((item) => <GameCard key={item.id} game={item} />)}
              </div>
            </section>
            <section>
              <SectionHeading title="Community activity" to="/social" action="Open social" />
              <p className="mb-3 text-[11px] text-muted">Fictional player examples · interactions stay in this session</p>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
                {posts.slice(0, 2).map((post) => <CommunityPost key={post.id} post={post} />)}
              </div>
            </section>
          </div>
        </main>
        <aside className="space-y-4">
          <FriendsPanel variant="rail" />
          <section className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-accent-soft">
              <Users size={16} />
              <h2 className="text-sm font-medium text-ink">Squad up</h2>
            </div>
            <p className="mt-3 text-sm leading-6 text-muted">Get another player’s perspective on a clip or round.</p>
            <Link to="/friends" className={`mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent-soft hover:text-ink ${focusRing}`}>
              Find players <ArrowRight size={15} />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  )
}
