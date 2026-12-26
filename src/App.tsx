import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Calendar,
  ChevronRight,
  Coins,
  CreditCard,
  Flame,
  Gamepad2,
  Home,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  Swords,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api.ts';
import { logOutFirebase } from './lib/firebase.ts';
import { GAME_CATALOG, getGameBySlug } from './shared/catalog.ts';
import { generateMatchQuestions, getTodayIstDateKey } from './shared/gameEngine.ts';
import { loadLocalStore } from './shared/localPlayer.ts';
import { t } from './shared/i18n.ts';
import type {
  AuthUserDTO,
  Difficulty,
  GameCategory,
  GameDefinition,
  LanguageCode,
  MatchMode,
  PublicQuestion,
} from './shared/types.ts';
import { AuthModal } from './components/AuthModal.tsx';
import { MindupLogoMark } from './components/BrandLogo.tsx';
import { GameArena, type ActiveMatchContext } from './components/GameArena.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import {
  AdminView,
  DailyChallengeView,
  FriendsView,
  LeaderboardsView,
  NotificationsView,
  PlansView,
  ProfileRewardsView,
  SettingsView,
  TournamentsView,
} from './components/SecondaryViews.tsx';

type NavView =
  | 'home'
  | 'games'
  | 'multiplayer'
  | 'daily'
  | 'leaderboards'
  | 'friends'
  | 'tournaments'
  | 'profile'
  | 'notifications'
  | 'plans'
  | 'settings'
  | 'admin';

export default function App() {
  const [user, setUser] = useState<AuthUserDTO>(() => loadLocalStore().user);
  const [isCloudSignedIn, setIsCloudSignedIn] = useState(false);
  const [showLanding, setShowLanding] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'guest'>('login');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadLocalStore().user.profile.theme || 'dark');
  const [language, setLanguage] = useState<LanguageCode>(() => loadLocalStore().user.profile.preferredLanguage || 'en');
  const [view, setView] = useState<NavView>('home');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Library filtering
  const [catFilter, setCatFilter] = useState<'all' | GameCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGame, setSelectedGame] = useState<GameDefinition | null>(null);
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty>('medium');

  // Active gameplay / matchmaking
  const [activeMatch, setActiveMatch] = useState<ActiveMatchContext | null>(null);
  const [queueStatus, setQueueStatus] = useState<'idle' | 'waiting' | 'matched'>('idle');
  const [mpGameSlug, setMpGameSlug] = useState('quick-math');
  const [mpDifficulty, setMpDifficulty] = useState<Difficulty>('medium');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomPlayers, setRoomPlayers] = useState<
    Array<{ userId: string; displayName: string; score: number; answered: number; ready: boolean }>
  >([]);
  const [matchedMatchData, setMatchedMatchData] = useState<{
    matchId: string;
    gameSlug: string;
    difficulty: Difficulty;
    questions: PublicQuestion[];
    isRanked: boolean;
  } | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const labels = t(language);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Clean up socket on unmount or logout
  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);

  const ensureSocket = (): Socket | null => {
    const token = getAuthToken();
    if (!token) return null;
    if (socketRef.current && socketRef.current.connected) return socketRef.current;

    const sock = io({
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    sock.on('queue:waiting', () => {
      setQueueStatus('waiting');
      setMpError(null);
    });
    sock.on('queue:left', () => {
      setQueueStatus('idle');
    });
    sock.on('room:created', (data: { matchId: string; inviteCode: string; gameSlug: string; difficulty: Difficulty; questions: PublicQuestion[] }) => {
      setInviteCode(data.inviteCode);
      setMatchedMatchData({
        matchId: data.matchId,
        gameSlug: data.gameSlug,
        difficulty: data.difficulty,
        questions: data.questions,
        isRanked: false,
      });
      setQueueStatus('matched');
      setMpError(null);
    });
    sock.on(
      'queue:matched',
      (data: {
        matchId: string;
        gameSlug: string;
        difficulty: Difficulty;
        isRanked: boolean;
        inviteCode?: string;
        players: typeof roomPlayers;
        questions: PublicQuestion[];
      }) => {
        setQueueStatus('matched');
        setRoomPlayers(data.players);
        if (data.inviteCode) setInviteCode(data.inviteCode);
        setMatchedMatchData({
          matchId: data.matchId,
          gameSlug: data.gameSlug,
          difficulty: data.difficulty,
          questions: data.questions,
          isRanked: data.isRanked,
        });
      },
    );
    sock.on('score:update', (data: { players: typeof roomPlayers }) => {
      setRoomPlayers(data.players);
    });
    sock.on('match:start', (data: { matchId: string; startAtMs: number }) => {
      setMatchedMatchData((prev) => {
        if (!prev || prev.matchId !== data.matchId) return prev;
        setActiveMatch({
          matchId: prev.matchId,
          gameSlug: prev.gameSlug,
          difficulty: prev.difficulty,
          mode: prev.isRanked ? 'ranked_1v1' : 'private_1v1',
          questions: prev.questions,
          socket: sock,
          livePlayers: roomPlayers,
          startAtMs: data.startAtMs,
        });
        setQueueStatus('idle');
        return null;
      });
    });
    sock.on('error:event', (e: { message: string }) => {
      setMpError(e.message || 'Multiplayer error');
    });

    socketRef.current = sock;
    return sock;
  };

  const handleAuthenticated = (u: AuthUserDTO) => {
    setUser(u);
    setIsCloudSignedIn(true);
    setShowLanding(false);
    if (u.profile.theme) setTheme(u.profile.theme);
    if (u.profile.preferredLanguage) setLanguage(u.profile.preferredLanguage);
    setView('home');
  };

  const ensureCloudGuestToken = async (): Promise<boolean> => {
    if (getAuthToken()) return true;
    try {
      const res = await apiFetch<{ token: string; user: AuthUserDTO }>('/auth/guest', {
        method: 'POST',
        body: JSON.stringify({ displayName: user.displayName }),
      });
      setAuthToken(res.token);
      setUser(res.user);
      setIsCloudSignedIn(true);
      return true;
    } catch {
      return false;
    }
  };

  const handleSignOut = async () => {
    socketRef.current?.disconnect();
    socketRef.current = null;
    await logOutFirebase().catch(() => {});
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setIsCloudSignedIn(false);
    setUser(loadLocalStore().user);
    setActiveMatch(null);
  };

  const launchMatch = async (gameSlug: string, difficulty: Difficulty, mode: MatchMode) => {
    setMpError(null);
    const seed =
      mode === 'daily'
        ? `daily-${getTodayIstDateKey()}`
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const localPairs = generateMatchQuestions(gameSlug, difficulty, seed);

    try {
      const res = await apiFetch<{
        match: { id: string; gameSlug: string; difficulty: Difficulty; mode: MatchMode };
        questions: PublicQuestion[];
      }>('/matches', {
        method: 'POST',
        body: JSON.stringify({ gameSlug, difficulty, mode }),
      });
      setSelectedGame(null);
      setShowLanding(false);
      setActiveMatch({
        matchId: res.match.id,
        gameSlug: res.match.gameSlug,
        difficulty: res.match.difficulty,
        mode: res.match.mode,
        questions: res.questions,
      });
    } catch {
      // Zero-login instant fallback: works offline or on any serverless setup with zero errors
      setSelectedGame(null);
      setShowLanding(false);
      setActiveMatch({
        matchId: `local_${Date.now().toString(36)}`,
        gameSlug,
        difficulty,
        mode,
        questions: localPairs.map((p) => p.publicQuestion),
        localPairs,
        isLocalOnly: true,
      });
    }
  };

  const filteredGames = GAME_CATALOG.filter((g) => {
    const matchesCat = catFilter === 'all' || g.category === catFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQ =
      !q || g.name.toLowerCase().includes(q) || g.tagline.toLowerCase().includes(q) || g.category.includes(q);
    return matchesCat && matchesQ;
  });

  // Optional Landing Page view (never blocks users with a login wall)
  if (showLanding) {
    return (
      <>
        <LandingPage
          onOpenAuth={() => {
            setShowLanding(false);
            setView('home');
          }}
          onQuickGuestPlay={(slug) => {
            setShowLanding(false);
            if (slug) void launchMatch(slug, 'medium', 'solo');
            else setView('home');
          }}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        />
        <AuthModal
          open={authOpen}
          initialMode={authMode}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  // Active full-screen focus Arena
  if (activeMatch) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
        <GameArena
          match={activeMatch}
          user={user}
          onExit={() => setActiveMatch(null)}
          onUserUpdated={setUser}
          onReplay={(slug, diff, mode) => void launchMatch(slug, diff, mode)}
        />
      </div>
    );
  }

  const isAdminRole = ['SUPER_ADMIN', 'GAME_MANAGER', 'MODERATOR', 'ANALYST'].includes(user.role);
  const navItems: { id: NavView; label: string; icon: typeof Home }[] = [
    { id: 'home', label: labels.dashboard, icon: Home },
    { id: 'games', label: labels.games, icon: Gamepad2 },
    { id: 'multiplayer', label: labels.multiplayer, icon: Swords },
    { id: 'daily', label: labels.dailyChallenge, icon: Calendar },
    { id: 'leaderboards', label: labels.leaderboards, icon: Trophy },
    { id: 'tournaments', label: labels.tournaments, icon: Trophy },
    { id: 'friends', label: labels.friends, icon: Users },
    { id: 'profile', label: labels.profile, icon: User },
    { id: 'notifications', label: 'Alerts', icon: Bell },
    { id: 'plans', label: labels.plans, icon: CreditCard },
    { id: 'settings', label: labels.settings, icon: Settings },
    ...(isAdminRole ? [{ id: 'admin' as NavView, label: labels.admin, icon: Shield }] : []),
  ];

  return (
    <div className="min-h-screen flex bg-[#F5F7FA] dark:bg-[#090B10] text-slate-900 dark:text-slate-100 pb-16 lg:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-slate-200 dark:border-[#1E2433] bg-white dark:bg-[#0E1117] px-3 py-5 sticky top-0 h-screen">
        <button
          type="button"
          onClick={() => setView('home')}
          className="flex items-center gap-2.5 px-3 mb-7 text-left"
        >
          <MindupLogoMark className="w-8 h-8" />
          <span className="font-display font-extrabold text-xl tracking-tight">MINDUP</span>
        </button>

        <nav className="flex-1 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`relative w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[#090B10]'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#171C28] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-[#B6F500]"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4 shrink-0" />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs">
            <div className="font-semibold text-slate-900 dark:text-white truncate">{user.displayName}</div>
            <div className="text-slate-500 tabular-nums mt-0.5">
              Elo {user.globalElo} · Lv.{user.profile.level}
            </div>
          </div>
          {isCloudSignedIn ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#171C28] transition-colors"
            >
              <User className="w-3.5 h-3.5" />
              <span>About MINDUP</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-[#0E131F] border-r border-slate-200 dark:border-slate-800 p-4 flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <MindupLogoMark className="w-7 h-7" />
                <span className="font-display font-bold text-lg">MINDUP</span>
              </div>
              <button onClick={() => setMobileNavOpen(false)} className="p-1.5 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold ${
                      view === item.id ? 'bg-[#B6F500] text-[#090B10]' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            {isCloudSignedIn ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="mt-4 py-2 px-3 rounded-xl text-xs font-medium text-red-500 border border-red-500/20"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setShowLanding(true);
                }}
                className="mt-4 py-2 px-3 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              >
                About MINDUP
              </button>
            )}
          </div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Workspace Top Header */}
        <header className="sticky top-0 z-20 h-15 px-4 sm:px-6 border-b border-slate-200 dark:border-[#1E2433] bg-white/95 dark:bg-[#090B10]/95 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display font-extrabold text-base text-slate-900 dark:text-white truncate capitalize">
              {view === 'home' ? 'Arena Hub' : view}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs tabular-nums shrink-0 font-semibold">
            <span className="hidden sm:inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
              <Flame className="w-4 h-4 text-amber-500" /> {user.profile.dailyStreak}d
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
              <Coins className="w-4 h-4 text-[#65A30D] dark:text-[#B6F500]" /> {user.coins}
            </span>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A202D] text-slate-600 dark:text-slate-300"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void launchMatch('quick-math', 'medium', 'solo')}
              className="mindup-btn-lime px-4 py-1.5 rounded-xl font-display font-extrabold text-xs whitespace-nowrap"
            >
              {labels.quickPlay}
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={view}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
          {/* ARENA-FIRST HOME DASHBOARD */}
          {view === 'home' && (
            <div className="space-y-8">
              {/* Compact Player Rating Banner */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold text-[#65A30D] dark:text-[#B6F500] mb-1">
                    {labels.tagline}
                  </p>
                  <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Ready to duel, {user.displayName.split(' ')[0]}?
                  </h1>
                </div>
                <div className="flex items-center gap-6 tabular-nums">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">{labels.ratingLabel}</div>
                    <div className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
                      {user.globalElo}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">{labels.streakLabel}</div>
                    <div className="font-display text-2xl font-extrabold text-amber-500">
                      {user.profile.dailyStreak}d
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">{labels.levelLabel}</div>
                    <div className="font-display text-2xl font-extrabold text-violet-600 dark:text-violet-400">
                      Lv.{user.profile.level}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4 Big Tactile Arena Mode Launch Tiles */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => void launchMatch('quick-math', 'medium', 'solo')}
                  className="mindup-btn-lime text-left p-5 rounded-2xl flex flex-col justify-between min-h-[148px]"
                >
                  <Gamepad2 className="w-6 h-6" />
                  <div>
                    <div className="font-display text-xl font-extrabold leading-tight">Quick Math</div>
                    <div className="text-xs font-semibold opacity-80 mt-0.5">60s solo speed blitz</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setView('multiplayer')}
                  className="mindup-btn-violet text-left p-5 rounded-2xl flex flex-col justify-between min-h-[148px]"
                >
                  <Swords className="w-6 h-6" />
                  <div>
                    <div className="font-display text-xl font-extrabold leading-tight">1v1 Live Duel</div>
                    <div className="text-xs font-semibold opacity-85 mt-0.5">Elo-rated real matchmaking</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setView('daily')}
                  className="mindup-tile text-left p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] border-b-slate-300 dark:border-b-[#2B3447] hover:border-amber-500 flex flex-col justify-between min-h-[148px]"
                >
                  <Flame className="w-6 h-6 text-amber-500" />
                  <div>
                    <div className="font-display text-xl font-extrabold text-slate-900 dark:text-white leading-tight">
                      Daily Challenge
                    </div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                      Keep your {user.profile.dailyStreak}d streak alive
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void launchMatch('number-clash', 'medium', 'sparring')}
                  className="mindup-tile text-left p-5 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] border-b-slate-300 dark:border-b-[#2B3447] hover:border-blue-500 flex flex-col justify-between min-h-[148px]"
                >
                  <Trophy className="w-6 h-6 text-blue-500" />
                  <div>
                    <div className="font-display text-xl font-extrabold text-slate-900 dark:text-white leading-tight">
                      Bot Sparring
                    </div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                      Warm up in Number Clash
                    </div>
                  </div>
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                    All Brain Arenas
                  </h2>
                  <button
                    type="button"
                    onClick={() => setView('games')}
                    className="text-xs font-bold text-[#65A30D] dark:text-[#B6F500] hover:underline inline-flex items-center gap-0.5"
                  >
                    Filter library <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {GAME_CATALOG.map((g) => (
                    <button
                      key={g.slug}
                      type="button"
                      onClick={() => {
                        setSelectedGame(g);
                        setSelectedDifficulty('medium');
                      }}
                      className="mindup-tile text-left p-4 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] border-b-slate-300 dark:border-b-[#2B3447] hover:border-[#B6F500] flex flex-col justify-between"
                    >
                      <div>
                        <div className="text-[11px] font-bold text-slate-500 capitalize mb-1.5">
                          {g.category} · {g.defaultRounds} rds
                        </div>
                        <div className="font-display font-extrabold text-lg text-slate-900 dark:text-white">
                          {g.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                          {g.tagline}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* GAME LIBRARY */}
          {view === 'games' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Game Library</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    All 12 games are genuinely playable with 4 difficulty levels.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter games..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 w-fit">
                {(['all', 'arithmetic', 'logic', 'memory', 'reflex', 'strategy'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                      catFilter === cat
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredGames.map((g) => (
                  <div
                    key={g.slug}
                    className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col justify-between"
                  >
                    <div>
                      <div className="text-xs text-slate-500 capitalize mb-2">
                        {g.category} · {g.defaultRounds} rounds · {g.defaultDurationSec}s
                      </div>
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{g.name}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        {g.description}
                      </p>
                    </div>
                    <div className="mt-5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGame(g);
                          setSelectedDifficulty('medium');
                        }}
                        className="flex-1 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                      >
                        Play / Rules
                      </button>
                      <button
                        type="button"
                        onClick={() => void launchMatch(g.slug, 'medium', 'sparring')}
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Bot Duel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* LIVE 1v1 MULTIPLAYER LOBBY */}
          {view === 'multiplayer' && (
            <div className="max-w-3xl space-y-6">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Live 1v1 Arena</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Real Socket.IO matchmaking pairs connected players by Elo, or create a private invite code for a friend.
                </p>
              </div>

              {mpError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
                  {mpError}
                </div>
              )}

              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">Game</label>
                    <select
                      value={mpGameSlug}
                      onChange={(e) => setMpGameSlug(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                    >
                      {GAME_CATALOG.filter((g) => g.supportedModes.includes('ranked_1v1')).map((g) => (
                        <option key={g.slug} value={g.slug}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1.5">Difficulty</label>
                    <select
                      value={mpDifficulty}
                      onChange={(e) => setMpDifficulty(e.target.value as Difficulty)}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                    >
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                      <option value="expert">Expert</option>
                    </select>
                  </div>
                </div>

                {queueStatus === 'idle' && (
                  <div className="grid sm:grid-cols-3 gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const ok = await ensureCloudGuestToken();
                          if (!ok) {
                            void launchMatch(mpGameSlug, mpDifficulty, 'sparring');
                            return;
                          }
                          const sock = ensureSocket();
                          if (!sock) {
                            void launchMatch(mpGameSlug, mpDifficulty, 'sparring');
                            return;
                          }
                          sock.emit('queue:join', { gameSlug: mpGameSlug, difficulty: mpDifficulty });
                        })();
                      }}
                      className="py-3 rounded-xl mindup-btn-lime font-display font-extrabold text-sm"
                    >
                      Find 1v1 Opponent
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const ok = await ensureCloudGuestToken();
                          if (!ok) {
                            setMpError('Private invite rooms require a live WebSocket server. Launching instant 1v1 Bot Duel instead.');
                            return;
                          }
                          const sock = ensureSocket();
                          sock?.emit('room:create', { gameSlug: mpGameSlug, difficulty: mpDifficulty });
                        })();
                      }}
                      className="py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold"
                    >
                      Create Private Room
                    </button>
                    <button
                      type="button"
                      onClick={() => void launchMatch(mpGameSlug, mpDifficulty, 'sparring')}
                      className="py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                    >
                      Sparring Practice Bot
                    </button>
                  </div>
                )}

                {queueStatus === 'waiting' && (
                  <div className="p-5 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white">
                        Searching for a live opponent...
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Open a second tab to match immediately, or practice vs our Sparring Bot.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => socketRef.current?.emit('queue:leave')}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {queueStatus === 'matched' && matchedMatchData && (
                  <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-violet-500/40 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-slate-900 dark:text-white">
                          Room Ready · {getGameBySlug(matchedMatchData.gameSlug)?.name}
                        </div>
                        {inviteCode && (
                          <div className="text-xs text-slate-500 mt-0.5">
                            Share Invite Code:{' '}
                            <span className="font-mono font-bold text-violet-600 dark:text-violet-400">
                              {inviteCode}
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          socketRef.current?.emit('match:ready', { matchId: matchedMatchData.matchId })
                        }
                        className="px-5 py-2 rounded-xl bg-lime-500 text-slate-950 font-semibold text-sm"
                      >
                        I’m Ready
                      </button>
                    </div>
                    <div className="text-xs text-slate-500">
                      Players joined: {roomPlayers.map((p) => `${p.displayName}${p.ready ? ' (Ready)' : ''}`).join(' · ') || 'Waiting for opponent to join...'}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter 6-letter invite code"
                    maxLength={6}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-sm uppercase"
                  />
                  <button
                    type="button"
                    disabled={joinCodeInput.length < 4}
                    onClick={() => {
                      void (async () => {
                        const ok = await ensureCloudGuestToken();
                        if (!ok) {
                          setMpError('Private invite rooms require a live WebSocket server. Use Sparring Practice Bot for instant duels on Vercel.');
                          return;
                        }
                        const sock = ensureSocket();
                        sock?.emit('room:join', { inviteCode: joinCodeInput });
                      })();
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-sm font-semibold disabled:opacity-40"
                  >
                    Join Room
                  </button>
                </div>
              </div>
            </div>
          )}

          {view === 'daily' && (
            <DailyChallengeView onLaunchGame={(slug, diff, mode) => void launchMatch(slug, diff, mode)} />
          )}
          {view === 'leaderboards' && <LeaderboardsView currentUserId={user.id} />}
          {view === 'friends' && <FriendsView onChallengeRoom={() => setView('multiplayer')} />}
          {view === 'tournaments' && <TournamentsView currentUserId={user.id} />}
          {view === 'profile' && <ProfileRewardsView user={user} />}
          {view === 'notifications' && <NotificationsView />}
          {view === 'plans' && <PlansView user={user} onUserUpdated={setUser} />}
          {view === 'settings' && (
            <SettingsView
              user={user}
              theme={theme}
              language={language}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              onLanguageChange={setLanguage}
              onUserUpdated={setUser}
              onDeleted={() => void handleSignOut()}
            />
          )}
          {view === 'admin' && <AdminView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Game Instructions & Launcher Modal */}
      <AnimatePresence>
      {selectedGame && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B10]/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.93, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <div className="text-xs text-slate-500 capitalize mb-1">
                  {selectedGame.category} · {selectedGame.defaultRounds} rounds · {selectedGame.defaultDurationSec}s
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {selectedGame.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGame(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{selectedGame.description}</p>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 mb-5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">Rules</div>
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                {selectedGame.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>

            <div className="mb-5">
              <div className="text-xs font-medium text-slate-500 mb-2">Select Difficulty</div>
              <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
                {(['easy', 'medium', 'hard', 'expert'] as const).map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                      selectedDifficulty === diff
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {diff}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void launchMatch(selectedGame.slug, selectedDifficulty, 'solo')}
                className="mindup-btn-lime py-3 rounded-xl font-display font-extrabold text-sm"
              >
                {labels.soloMode}
              </button>
              <button
                type="button"
                onClick={() => void launchMatch(selectedGame.slug, selectedDifficulty, 'sparring')}
                className="mindup-key py-3 rounded-xl border border-slate-300 dark:border-[#2A3244] bg-white dark:bg-[#1B2230] font-display font-bold text-sm"
              >
                {labels.sparringMatch}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-15 border-t border-slate-200 dark:border-[#1E2433] bg-white/95 dark:bg-[#090B10]/95 backdrop-blur-md grid grid-cols-5"
        aria-label="Primary mobile navigation"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'games', label: 'Games', icon: Gamepad2 },
            { id: 'multiplayer', label: '1v1', icon: Swords },
            { id: 'leaderboards', label: 'Rank', icon: Trophy },
            { id: 'profile', label: 'Profile', icon: User },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                active
                  ? 'text-[#65A30D] dark:text-[#B6F500]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#B6F500]"
                />
              )}
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <AuthModal
        open={authOpen}
        initialMode={authMode}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
