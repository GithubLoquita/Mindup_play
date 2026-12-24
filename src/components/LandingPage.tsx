import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Brain, Check, Flame, Swords, Trophy, Zap } from 'lucide-react';
import { GAME_CATALOG, SUBSCRIPTION_PLANS } from '../shared/catalog.ts';
import { MindupLogoMark } from './BrandLogo.tsx';

const HERO_DEMO_PROMPTS = [
  { mode: 'Quick Math · Ranked 1v1', expr: '24 × 17 = 408', elo: '1,480' },
  { mode: 'Number Clash · Blitz', expr: '96 ÷ 8  =  6 × 2', elo: '1,512' },
  { mode: 'Number Sequence · Hard', expr: '3, 6, 12, 24, 48', elo: '1,546' },
];

interface LandingPageProps {
  onOpenAuth: (mode: 'login' | 'register' | 'guest') => void;
  onQuickGuestPlay: (gameSlug?: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const CATEGORY_ACCENT: Record<string, string> = {
  arithmetic: 'text-[#65A30D] dark:text-[#B6F500]',
  logic: 'text-violet-600 dark:text-violet-400',
  memory: 'text-blue-600 dark:text-blue-400',
  reflex: 'text-amber-600 dark:text-amber-400',
  strategy: 'text-emerald-600 dark:text-emerald-400',
};

export function LandingPage({ onOpenAuth, onQuickGuestPlay }: LandingPageProps) {
  const [demoIdx, setDemoIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setDemoIdx((i) => (i + 1) % HERO_DEMO_PROMPTS.length), 2600);
    return () => clearInterval(id);
  }, []);

  const demo = HERO_DEMO_PROMPTS[demoIdx];

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900 dark:bg-[#090B10] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-[#1E2433] bg-[#F5F7FA]/95 dark:bg-[#090B10]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <MindupLogoMark className="w-8 h-8" />
            <span className="font-display font-extrabold text-xl tracking-tight text-slate-900 dark:text-white">
              MINDUP
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-600 dark:text-slate-400">
            <a href="#games" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Games
            </a>
            <a href="#arena" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              1v1 Arena
            </a>
            <a href="#tournaments" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Tournaments
            </a>
            <a href="#plans" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Plans
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="mindup-btn-lime px-5 py-2 rounded-xl text-sm font-bold whitespace-nowrap shrink-0"
          >
            Play Free
          </button>
        </div>
      </header>

      <main id="top">
        {/* Bold Competitive Hero */}
        <section className="max-w-6xl mx-auto px-5 pt-12 pb-12 lg:pt-18 lg:pb-16">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <p className="text-sm font-bold text-[#65A30D] dark:text-[#B6F500] mb-3 tracking-wide">
                Competitive Brain Sports · Built for Speed
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[62px] font-extrabold tracking-tight leading-[1.03] text-slate-900 dark:text-white text-balance mb-5">
                Think Fast. Duel Live. Rank Up.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mb-8">
                Battle opponents head-to-head in rapid mental math, memory snaps, pattern IQ, and logic sprints. Every duel updates your Elo rating in real time.
              </p>
              <div className="flex flex-wrap items-center gap-3.5">
                <motion.button
                  whileHover={{ y: -2 }}
                  whileTap={{ y: 2, scale: 0.98 }}
                  type="button"
                  onClick={() => onQuickGuestPlay()}
                  className="mindup-btn-lime px-7 py-3.5 rounded-xl font-display font-extrabold text-base inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <span>Start Playing Now</span>
                  <ArrowRight className="w-5 h-5" />
                </motion.button>
                <motion.button
                  whileHover={{ y: -2 }}
                  whileTap={{ y: 2, scale: 0.98 }}
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="mindup-key px-6 py-3.5 rounded-xl border border-slate-300 dark:border-[#2A3244] bg-white dark:bg-[#141923] text-slate-900 dark:text-white hover:border-violet-500 font-display font-bold text-base whitespace-nowrap"
                >
                  Sign Up Free
                </motion.button>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
              className="lg:col-span-6"
            >
              <div className="relative h-full min-h-[300px] sm:min-h-[380px] rounded-2xl overflow-hidden border border-slate-200 dark:border-[#232A38] bg-[#0F131C]">
                <img
                  src="/src/assets/images/mindup_hero_arena_1798081003120.jpg"
                  alt="MINDUP geometric prisms representing fast competitive thinking"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090B10]/90 via-[#090B10]/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between text-white">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={demoIdx}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.2 }}
                    >
                      <div className="text-xs font-semibold text-[#B6F500]">{demo.mode}</div>
                      <div className="font-display font-extrabold text-2xl mt-0.5 tabular-nums">
                        {demo.expr}
                      </div>
                    </motion.div>
                  </AnimatePresence>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Sample Elo</div>
                    <div className="font-mono text-xl font-bold text-white tabular-nums">{demo.elo}</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* 4-column Bold KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-12">
            <div className="p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <div className="font-display text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">12</div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">Playable game modes</div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <div className="font-display text-3xl font-extrabold text-[#65A30D] dark:text-[#B6F500] tabular-nums">1v1</div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">Live Socket.IO duels</div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <div className="font-display text-3xl font-extrabold text-violet-600 dark:text-violet-400 tabular-nums">4</div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">Difficulty tiers</div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <div className="font-display text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">IST</div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">Daily streaks & cups</div>
            </div>
          </div>
        </section>

        {/* Tactile 12-Game Arcade Grid */}
        <section id="games" className="max-w-6xl mx-auto px-5 py-14 border-t border-slate-200 dark:border-[#1E2433]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Choose Your Arena
              </h2>
              <p className="text-slate-600 dark:text-slate-400 mt-1.5 text-sm sm:text-base">
                Every card launches an instant playable engine with server-verified scoring.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onQuickGuestPlay()}
              className="text-sm font-bold text-[#65A30D] dark:text-[#B6F500] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Launch all 12 →
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {GAME_CATALOG.map((g) => (
              <button
                key={g.slug}
                type="button"
                onClick={() => onQuickGuestPlay(g.slug)}
                className="mindup-tile text-left p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] border-b-slate-300 dark:border-b-[#2B3447] hover:border-[#B6F500] dark:hover:border-[#B6F500] flex flex-col justify-between group"
              >
                <div>
                  <div className={`text-xs font-bold capitalize mb-2 ${CATEGORY_ACCENT[g.category] ?? 'text-slate-400'}`}>
                    {g.category} · {g.defaultRounds} rounds · {g.defaultDurationSec}s
                  </div>
                  <h3 className="font-display text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    {g.name}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {g.tagline}
                  </p>
                </div>
                <div className="mt-5 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white group-hover:text-[#65A30D] dark:group-hover:text-[#B6F500]">
                  <span>PLAY NOW</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Core Competitive Pillars */}
        <section id="arena" className="max-w-6xl mx-auto px-5 py-14 border-t border-slate-200 dark:border-[#1E2433]">
          <div className="grid md:grid-cols-3 gap-5">
            <div className="p-6 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <Swords className="w-6 h-6 text-[#65A30D] dark:text-[#B6F500] mb-4" />
              <h3 className="font-display text-xl font-extrabold text-slate-900 dark:text-white mb-2">
                Real-Time 1v1 Duels
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Queue instantly against matched opponents or share a 6-character room code for private friend battles.
              </p>
            </div>
            <div className="p-6 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <Flame className="w-6 h-6 text-amber-500 mb-4" />
              <h3 className="font-display text-xl font-extrabold text-slate-900 dark:text-white mb-2">
                Daily Streaks & XP
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Build daily momentum with IST-synced challenges, streak shields, coins, and level progression.
              </p>
            </div>
            <div className="p-6 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
              <Brain className="w-6 h-6 text-violet-600 dark:text-violet-400 mb-4" />
              <h3 className="font-display text-xl font-extrabold text-slate-900 dark:text-white mb-2">
                Pure Fair Play
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Every score, timer, and Elo delta is computed on our server — zero cheating, zero pay-to-win.
              </p>
            </div>
          </div>
        </section>

        {/* Tournaments Spotlight */}
        <section id="tournaments" className="max-w-6xl mx-auto px-5 py-14 border-t border-slate-200 dark:border-[#1E2433]">
          <div className="grid lg:grid-cols-12 gap-8 items-center rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] overflow-hidden">
            <div className="lg:col-span-5 h-56 lg:h-full">
              <img
                src="/src/assets/images/mindup_tournament_trophy_1798081003649.jpg"
                alt="MINDUP championship trophy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="lg:col-span-7 p-6 sm:p-10">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#65A30D] dark:text-[#B6F500] mb-3">
                <Trophy className="w-4 h-4" /> Open All-India Brackets
              </div>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-3">
                Weekly Free-Entry Cups
              </h2>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mb-6 text-sm sm:text-base">
                Compete in scheduled knockouts across Quick Math, Pattern IQ, and Number Clash for massive XP pools, coins, and top leaderboard placement.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="mindup-btn-violet px-6 py-3 rounded-xl font-display font-bold text-sm inline-flex items-center gap-2"
              >
                <Zap className="w-4 h-4" />
                <span>Join Next Tournament</span>
              </button>
            </div>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="max-w-6xl mx-auto px-5 py-14 border-t border-slate-200 dark:border-[#1E2433]">
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-2">
            Simple Plans
          </h2>
          <p className="text-slate-600 dark:text-slate-400 mb-8 text-sm sm:text-base">
            All 12 games and live 1v1 matchmaking stay free. Upgrade anytime for extra analytics and cosmetics.
          </p>
          <div className="grid md:grid-cols-3 gap-5">
            {SUBSCRIPTION_PLANS.map((plan) => (
              <div
                key={plan.plan}
                className={`p-6 rounded-2xl border flex flex-col justify-between bg-white dark:bg-[#141923] ${
                  plan.plan === 'PLUS'
                    ? 'border-[#B6F500]'
                    : 'border-slate-200 dark:border-[#232A38]'
                }`}
              >
                <div>
                  <div className="font-display text-xl font-extrabold text-slate-900 dark:text-white">
                    {plan.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{plan.audience}</div>
                  <div className="mt-5 mb-6 flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {plan.priceInr}
                    </span>
                    <span className="text-xs text-slate-500">{plan.cadence}</span>
                  </div>
                  <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#65A30D] dark:text-[#B6F500] shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className={`mt-7 w-full py-3 rounded-xl font-display font-bold text-sm ${
                    plan.plan === 'PLUS'
                      ? 'mindup-btn-lime'
                      : 'mindup-key border border-slate-300 dark:border-[#2A3244] text-slate-900 dark:text-white hover:border-violet-500'
                  }`}
                >
                  Choose {plan.name}
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-[#1E2433] py-8 px-5">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold">© 2026 MINDUP · Think Fast. Play Smart. Level Up.</span>
          <div className="flex items-center gap-5">
            <a href="#games" className="hover:text-slate-900 dark:hover:text-white">Games</a>
            <a href="#tournaments" className="hover:text-slate-900 dark:hover:text-white">Tournaments</a>
            <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="hover:text-slate-900 dark:hover:text-white">
              API Spec
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
