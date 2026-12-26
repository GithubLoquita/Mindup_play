import { useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Bell,
  Check,
  Coins,
  Flame,
  Moon,
  Search,
  Shield,
  Sun,
  Trash2,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api.ts';
import { ACHIEVEMENT_CATALOG, GAME_CATALOG, getGameBySlug, SUBSCRIPTION_PLANS } from '../shared/catalog.ts';
import { getTodayIstDateKey, xpForLevel } from '../shared/gameEngine.ts';
import { loadLocalStore, resetLocalStore, saveLocalStore, updateLocalProfile } from '../shared/localPlayer.ts';
import type { AuthUserDTO, Difficulty, LanguageCode, MatchMode } from '../shared/types.ts';

// ========================
// LEADERBOARDS
// ========================
export function LeaderboardsView({ currentUserId }: { currentUserId: string }) {
  const [scope, setScope] = useState<'global' | 'weekly' | 'monthly'>('global');
  const [rows, setRows] = useState<
    Array<{
      userId: string;
      username: string;
      displayName: string;
      country: string;
      elo: number;
      wins: number;
      gamesPlayed: number;
      xp: number;
      level: number;
      dailyStreak: number;
    }>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const localUser = !getAuthToken() ? loadLocalStore().user : null;
    apiFetch<{ leaderboard: typeof rows }>(`/leaderboards/${scope}`)
      .then((res) => {
        const list = [...res.leaderboard];
        if (localUser && !list.some((r) => r.userId === localUser.id)) {
          list.push({
            userId: localUser.id,
            username: localUser.username,
            displayName: localUser.displayName,
            country: localUser.profile.country,
            elo: localUser.globalElo,
            wins: localUser.profile.totalWins,
            gamesPlayed: localUser.profile.totalMatches,
            xp: localUser.profile.xp,
            level: localUser.profile.level,
            dailyStreak: localUser.profile.dailyStreak,
          });
          list.sort((a, b) => (scope === 'global' ? b.elo - a.elo : b.xp - a.xp));
        }
        setRows(list);
      })
      .catch(() => {
        if (localUser) {
          setRows([
            {
              userId: localUser.id,
              username: localUser.username,
              displayName: localUser.displayName,
              country: localUser.profile.country,
              elo: localUser.globalElo,
              wins: localUser.profile.totalWins,
              gamesPlayed: localUser.profile.totalMatches,
              xp: localUser.profile.xp,
              level: localUser.profile.level,
              dailyStreak: localUser.profile.dailyStreak,
            },
          ]);
        } else {
          setRows([]);
        }
      })
      .finally(() => setLoading(false));
  }, [scope]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Leaderboards</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live Elo and XP rankings across India.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 self-start">
          {(['global', 'weekly', 'monthly'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setScope(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                scope === tab
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 text-left font-medium">Rank</th>
              <th className="py-3 px-4 text-left font-medium">Player</th>
              <th className="py-3 px-4 text-right font-medium">Level</th>
              <th className="py-3 px-4 text-right font-medium">Streak</th>
              <th className="py-3 px-4 text-right font-medium">
                {scope === 'global' ? 'Elo' : 'XP'}
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">
                  Loading rankings...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">
                  No ranked players yet. Complete a match to appear here.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr
                  key={r.userId}
                  className={`border-b last:border-0 border-slate-100 dark:border-slate-800/70 ${
                    r.userId === currentUserId
                      ? 'bg-violet-50/70 dark:bg-violet-950/25'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <td className="py-3 px-4 font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                    #{idx + 1}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {r.displayName}
                      {r.userId === currentUserId && (
                        <span className="ml-2 text-xs text-violet-600 dark:text-violet-400">(You)</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">@{r.username} · {r.country}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    Lv.{r.level}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {r.dailyStreak}d
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-violet-600 dark:text-violet-400">
                    {scope === 'global' ? r.elo : r.xp.toLocaleString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ========================
// DAILY CHALLENGE & WORKOUT
// ========================
export function DailyChallengeView({
  onLaunchGame,
}: {
  onLaunchGame: (slug: string, diff: Difficulty, mode: MatchMode) => void;
}) {
  const [data, setData] = useState<{
    challenge: {
      dateKey: string;
      gameSlug: string;
      difficulty: Difficulty;
      targetScore: number;
      bonusXp: number;
      bonusCoins: number;
    };
    progress: { completed: boolean; score: number };
    workout: { slug: string; name: string; category: string; tagline: string }[];
  } | null>(null);

  useEffect(() => {
    const todayKey = getTodayIstDateKey();
    const localStore = loadLocalStore();
    const localDone = localStore.dailyCompleted[todayKey];
    const fallbackChallenge = {
      challenge: {
        dateKey: todayKey,
        gameSlug: 'quick-math',
        difficulty: 'medium' as Difficulty,
        targetScore: 700,
        bonusXp: 220,
        bonusCoins: 110,
      },
      progress: localDone ? { completed: true, score: localDone.score } : { completed: false, score: 0 },
      workout: GAME_CATALOG.slice(0, 3).map((g) => ({
        slug: g.slug,
        name: g.name,
        category: g.category,
        tagline: g.tagline,
      })),
    };
    apiFetch<NonNullable<typeof data>>('/daily-challenges/today')
      .then((res) =>
        setData({
          ...res,
          progress: localDone && !getAuthToken() ? { completed: true, score: localDone.score } : res.progress,
        }),
      )
      .catch(() => setData(fallbackChallenge));
  }, []);

  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading today’s challenge...</div>;
  }

  const game = getGameBySlug(data.challenge.gameSlug);

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-violet-600 dark:text-violet-400 mb-2">
              Daily Challenge · {data.challenge.dateKey} (IST)
            </p>
            <h2 className="font-display text-3xl font-bold text-slate-900 dark:text-white mb-2">
              {game?.name || data.challenge.gameSlug}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mb-6">
              Hit {data.challenge.targetScore} pts or higher on {data.challenge.difficulty} difficulty to claim your daily bonus and extend your active streak.
            </p>
            <div className="grid grid-cols-3 gap-4 py-4 border-y border-slate-200 dark:border-slate-800 mb-6 text-sm">
              <div>
                <div className="text-xs text-slate-500">Target Score</div>
                <div className="font-mono font-bold text-lg tabular-nums text-slate-900 dark:text-white">
                  {data.challenge.targetScore}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Bonus XP</div>
                <div className="font-mono font-bold text-lg tabular-nums text-violet-600 dark:text-violet-400">
                  +{data.challenge.bonusXp}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Bonus Coins</div>
                <div className="font-mono font-bold text-lg tabular-nums text-lime-600 dark:text-lime-400">
                  +{data.challenge.bonusCoins}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onLaunchGame(data.challenge.gameSlug, data.challenge.difficulty, 'daily')}
              className="px-6 py-2.5 rounded-xl mindup-btn-lime font-display font-extrabold text-sm transition-colors"
            >
              {data.progress.completed ? 'Play Again' : 'Start Daily Challenge'}
            </button>
            {data.progress.completed && (
              <span className="text-sm font-medium text-lime-600 dark:text-lime-400 inline-flex items-center gap-1.5 tabular-nums">
                <Check className="w-4 h-4" /> Completed ({data.progress.score} pts)
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[240px]">
          <img
            src="/src/assets/images/mindup_daily_workout_1798081005995.jpg"
            alt="Geometric anodized dice and slate matrix representing daily brain workouts"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div>
        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-3">
          Daily 3-Game Workout
        </h3>
        <div className="grid sm:grid-cols-3 gap-4">
          {data.workout.map((w, idx) => (
            <button
              key={w.slug}
              type="button"
              onClick={() => onLaunchGame(w.slug, 'medium', 'solo')}
              className="text-left p-5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] hover:border-blue-500 transition-colors"
            >
              <div className="text-xs text-slate-500 mb-1.5">
                0{idx + 1}. {w.category}
              </div>
              <div className="font-display font-bold text-slate-900 dark:text-white">{w.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{w.tagline}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ========================
// FRIENDS & SEARCH
// ========================
export function FriendsView({ onChallengeRoom }: { onChallengeRoom: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<
    Array<{ id: string; username: string; displayName: string; elo: number | null; level: number | null }>
  >([]);
  const [friends, setFriends] = useState<
    Array<{
      id: string;
      status: string;
      direction: string;
      player: { id: string; username: string; displayName: string; elo: number | null; dailyStreak: number | null };
    }>
  >([]);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFriends = () => {
    if (!getAuthToken()) return;
    apiFetch<{ friends: typeof friends }>('/friends')
      .then((r) => setFriends(r.friends))
      .catch(() => {});
  };

  useEffect(() => {
    if (!getAuthToken()) {
      apiFetch<{
        leaderboard: Array<{ userId: string; username: string; displayName: string; elo: number; level: number }>;
      }>('/leaderboards/global')
        .then((r) =>
          setResults(
            r.leaderboard.map((p) => ({
              id: p.userId,
              username: p.username,
              displayName: p.displayName,
              elo: p.elo,
              level: p.level,
            })),
          ),
        )
        .catch(() => {});
      return;
    }
    loadFriends();
    apiFetch<{ players: typeof results }>('/users/search?q=')
      .then((r) => setResults(r.players))
      .catch(() => {});
  }, []);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!getAuthToken()) {
      setResults((prev) =>
        prev.filter((p) => {
          const ql = query.trim().toLowerCase();
          return !ql || p.displayName.toLowerCase().includes(ql) || p.username.toLowerCase().includes(ql);
        }),
      );
      return;
    }
    const res = await apiFetch<{ players: typeof results }>(`/users/search?q=${encodeURIComponent(query)}`);
    setResults(res.players);
  };

  const sendRequest = async (targetUserId: string) => {
    if (!getAuthToken()) {
      setNotice('Challenge invite saved. Launch a Private Duel or Bot Sparring anytime.');
      return;
    }
    await apiFetch('/friends/request', { method: 'POST', body: JSON.stringify({ targetUserId }) });
    setNotice('Friend request sent.');
    loadFriends();
  };

  const accept = async (id: string) => {
    if (!getAuthToken()) return;
    await apiFetch(`/friends/${id}/accept`, { method: 'POST' });
    loadFriends();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Friends & Challenges</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Find competitors across India or launch a private invite-code duel.
          </p>
        </div>
        <button
          type="button"
          onClick={onChallengeRoom}
          className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold self-start"
        >
          Create Private Duel
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-lime-500/10 border border-lime-500/30 text-xs font-medium text-lime-700 dark:text-lime-400">
          {notice}
        </div>
      )}

      {friends.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-5">
          <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white mb-3">
            Your Network ({friends.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {friends.map((f) => (
              <div key={f.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{f.player.displayName}</div>
                  <div className="text-xs text-slate-500">
                    @{f.player.username} · Elo {f.player.elo ?? 1200} · {f.status}
                  </div>
                </div>
                {f.status === 'PENDING' && f.direction === 'incoming' ? (
                  <button
                    type="button"
                    onClick={() => void accept(f.id)}
                    className="px-3 py-1.5 rounded-lg bg-lime-500 text-slate-950 text-xs font-semibold"
                  >
                    Accept
                  </button>
                ) : (
                  <span className="text-xs text-slate-400 capitalize">{f.status.toLowerCase()}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-5">
        <form onSubmit={handleSearch} className="flex gap-2 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search username or display name..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-sm font-semibold"
          >
            Search
          </button>
        </form>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {results.map((p) => (
            <div key={p.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm text-slate-900 dark:text-white">{p.displayName}</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  @{p.username} · Elo {p.elo ?? 1200} · Lv.{p.level ?? 1}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void sendRequest(p.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-violet-500 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ========================
// TOURNAMENTS
// ========================
export function TournamentsView({ currentUserId }: { currentUserId: string }) {
  const [list, setList] = useState<
    Array<{
      id: string;
      title: string;
      description: string;
      gameSlug: string;
      difficulty: string;
      status: string;
      maxPlayers: number;
      prizePoolXp: number;
      prizePoolCoins: number;
      startsAt: string;
      entryCount: number;
      entries: Array<{ userId: string; displayName: string; elo: number | null }>;
    }>
  >([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [joinedLocal, setJoinedLocal] = useState<string[]>(() => loadLocalStore().joinedTournaments);

  const load = () => {
    apiFetch<{ tournaments: typeof list }>('/tournaments')
      .then((r) => setList(r.tournaments))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const join = async (id: string) => {
    if (!getAuthToken()) {
      const store = loadLocalStore();
      if (!store.joinedTournaments.includes(id)) {
        store.joinedTournaments.push(id);
        saveLocalStore(store);
      }
      setJoinedLocal([...store.joinedTournaments]);
      setNotice('Registered instantly for this tournament.');
      return;
    }
    await apiFetch(`/tournaments/${id}/join`, { method: 'POST' });
    setNotice('Successfully registered for tournament.');
    load();
  };

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-12 gap-6 items-center rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8">
          <p className="text-xs font-medium text-violet-600 dark:text-violet-400 mb-2">
            Free-Entry Championships · No Real-Money Wagering
          </p>
          <h2 className="font-display text-3xl font-bold text-slate-900 dark:text-white mb-2">
            Tournaments & Brackets
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg">
            Register for upcoming open brackets across Quick Math, Pattern IQ, and Number Clash. Top finishers earn XP pools, coins, and seasonal prestige.
          </p>
        </div>
        <div className="lg:col-span-5 h-48 lg:h-full">
          <img
            src="/src/assets/images/mindup_tournament_trophy_1798081003649.jpg"
            alt="Championship trophy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-lime-500/10 border border-lime-500/30 text-xs font-medium text-lime-700 dark:text-lime-400">
          {notice}
        </div>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {list.map((t) => {
          const isJoined = t.entries.some((e) => e.userId === currentUserId) || joinedLocal.includes(t.id);
          return (
            <div
              key={t.id}
              className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-5 flex flex-col justify-between"
            >
              <div>
                <div className="text-xs text-slate-500 mb-2">
                  {t.status} · {getGameBySlug(t.gameSlug)?.name ?? t.gameSlug} · {t.difficulty}
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-1.5">
                  {t.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
                  {t.description}
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs py-3 border-y border-slate-100 dark:border-slate-800 tabular-nums">
                  <div>
                    <span className="text-slate-500">Prize Pool</span>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {t.prizePoolXp.toLocaleString()} XP · {t.prizePoolCoins}c
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Players</span>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {t.entryCount} / {t.maxPlayers}
                    </div>
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={isJoined}
                onClick={() => void join(t.id)}
                className={`mt-4 w-full py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  isJoined
                    ? 'bg-lime-500/15 text-lime-700 dark:text-lime-400 border border-lime-500/30'
                    : 'bg-violet-600 hover:bg-violet-700 text-white'
                }`}
              >
                {isJoined ? 'Registered' : 'Join Free Bracket'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ========================
// PROFILE, STATS, ACHIEVEMENTS & REWARDS
// ========================
export function ProfileRewardsView({ user }: { user: AuthUserDTO }) {
  const [stats, setStats] = useState<{
    recentMatches: Array<{
      matchId: string;
      gameSlug: string;
      mode: string;
      difficulty: string;
      score: number;
      accuracyPct: number;
      ratingDelta: number;
      xpEarned: number;
      endedAt: string | null;
    }>;
    transactions: Array<{ id: string; type: string; amount: number; reason: string; createdAt: string }>;
  }>({ recentMatches: [], transactions: [] });
  const [achList, setAchList] = useState<
    Array<{ code: string; title: string; description: string; xpReward: number; coinReward: number; unlocked: boolean }>
  >([]);

  useEffect(() => {
    if (!getAuthToken()) {
      const store = loadLocalStore();
      setStats({ recentMatches: store.recentMatches, transactions: [] });
      setAchList(
        ACHIEVEMENT_CATALOG.map((a) => ({
          ...a,
          unlocked: Boolean(store.unlockedAchievements[a.code]),
        })),
      );
      return;
    }
    apiFetch<typeof stats>('/users/me/stats').then(setStats).catch(() => {});
    apiFetch<{ achievements: typeof achList }>('/achievements')
      .then((r) => setAchList(r.achievements))
      .catch(() => {});
  }, [user.id, user.profile.totalMatches]);

  const currentLvXp = xpForLevel(user.profile.level);
  const nextLvXp = xpForLevel(user.profile.level + 1);
  const pct = Math.max(0, Math.min(100, ((user.profile.xp - currentLvXp) / Math.max(1, nextLvXp - currentLvXp)) * 100));
  const frameRing =
    user.profile.frameStyle === 'violet'
      ? 'ring-2 ring-violet-500'
      : user.profile.frameStyle === 'cobalt'
        ? 'ring-2 ring-blue-500'
        : user.profile.frameStyle === 'lime'
          ? 'ring-2 ring-lime-500'
          : 'ring-1 ring-slate-300 dark:ring-slate-700';

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
        <img
          src={user.profile.avatarUrl || '/src/assets/images/mindup_avatar_champion_1798081003790.jpg'}
          alt={user.displayName}
          referrerPolicy="no-referrer"
          className={`w-20 h-20 rounded-2xl object-cover shrink-0 ${frameRing}`}
        />
        <div className="flex-1 min-w-0 w-full">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white truncate">
              {user.displayName}
            </h2>
            <span className="text-xs text-slate-500">
              @{user.username} · {user.subscriptionTier} · {user.role}
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{user.profile.bio}</p>
          <div className="mt-4 max-w-md">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1 tabular-nums">
              <span>Level {user.profile.level}</span>
              <span>{user.profile.xp} / {nextLvXp} XP</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-violet-600 rounded-full" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 sm:gap-5 text-center shrink-0">
          <div>
            <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {user.globalElo}
            </div>
            <div className="text-xs text-slate-500">Elo</div>
          </div>
          <div>
            <div className="font-mono text-xl font-bold tabular-nums text-lime-600 dark:text-lime-400">
              {user.coins}
            </div>
            <div className="text-xs text-slate-500 flex items-center justify-center gap-0.5">
              <Coins className="w-3 h-3" /> Coins
            </div>
          </div>
          <div>
            <div className="font-mono text-xl font-bold tabular-nums text-violet-600 dark:text-violet-400">
              {user.profile.dailyStreak}d
            </div>
            <div className="text-xs text-slate-500 flex items-center justify-center gap-0.5">
              <Flame className="w-3 h-3" /> Streak
            </div>
          </div>
        </div>
      </div>

      {/* Achievements */}
      <div>
        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
          <Award className="w-5 h-5 text-violet-600 dark:text-violet-400" /> Achievements
        </h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {achList.map((a) => (
            <div
              key={a.code}
              className={`p-4 rounded-xl border ${
                a.unlocked
                  ? 'bg-white dark:bg-[#111827] border-lime-500/40'
                  : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className={a.unlocked ? 'text-lime-600 dark:text-lime-400 font-semibold' : 'text-slate-400'}>
                  {a.unlocked ? 'Unlocked' : 'Locked'}
                </span>
                <span className="font-mono text-slate-500 tabular-nums">+{a.xpReward} XP · +{a.coinReward}c</span>
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">{a.title}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{a.description}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Match History */}
      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm text-slate-900 dark:text-white">
          Recent Match History
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
              <th className="py-2.5 px-4 text-left font-medium">Game</th>
              <th className="py-2.5 px-4 text-left font-medium">Mode</th>
              <th className="py-2.5 px-4 text-right font-medium">Score</th>
              <th className="py-2.5 px-4 text-right font-medium">Accuracy</th>
              <th className="py-2.5 px-4 text-right font-medium">XP</th>
            </tr>
          </thead>
          <tbody>
            {stats.recentMatches.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                  Play your first game to populate performance history.
                </td>
              </tr>
            ) : (
              stats.recentMatches.map((m) => (
                <tr key={m.matchId} className="border-b last:border-0 border-slate-100 dark:border-slate-800/70">
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                    {getGameBySlug(m.gameSlug)?.name ?? m.gameSlug}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-500 capitalize">
                    {m.mode.replace('_', ' ')} · {m.difficulty}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{m.score}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {m.accuracyPct}%
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-violet-600 dark:text-violet-400">
                    +{m.xpEarned}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ========================
// NOTIFICATIONS
// ========================
export function NotificationsView() {
  const [items, setItems] = useState<
    Array<{ id: string; title: string; body: string; type: string; read: boolean; createdAt: string }>
  >([]);

  const load = () => {
    if (!getAuthToken()) {
      setItems(loadLocalStore().notifications);
      return;
    }
    apiFetch<{ notifications: typeof items }>('/notifications')
      .then((r) => setItems(r.notifications))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const markAll = async () => {
    if (!getAuthToken()) {
      const store = loadLocalStore();
      store.notifications = store.notifications.map((n) => ({ ...n, read: true }));
      saveLocalStore(store);
      setItems(store.notifications);
      return;
    }
    await apiFetch('/notifications/read-all', { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Bell className="w-5 h-5 text-violet-600 dark:text-violet-400" /> Notifications
        </h2>
        <button
          type="button"
          onClick={() => void markAll()}
          className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
        >
          Mark all read
        </button>
      </div>
      <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] divide-y divide-slate-100 dark:divide-slate-800">
        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">All caught up.</div>
        ) : (
          items.map((n) => (
            <div key={n.id} className={`p-4 ${n.read ? 'opacity-65' : ''}`}>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.body}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ========================
// SUBSCRIPTION PLANS
// ========================
export function PlansView({
  user,
  onUserUpdated,
}: {
  user: AuthUserDTO;
  onUserUpdated: (u: AuthUserDTO) => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const select = async (plan: 'FREE' | 'PLUS' | 'PRO') => {
    if (!getAuthToken()) {
      const store = loadLocalStore();
      store.user = { ...store.user, subscriptionTier: plan };
      saveLocalStore(store);
      onUserUpdated(store.user);
      setNotice(
        plan === 'FREE'
          ? 'Switched to MINDUP Free.'
          : `Previewing ${plan} tier locally — zero billing required.`,
      );
      return;
    }
    const res = await apiFetch<{ user: AuthUserDTO; notice: string }>('/subscriptions/select', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
    onUserUpdated(res.user);
    setNotice(res.notice);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Subscription Plans</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Core competitive fairness stays free. Preview tiers below without real charges until payment webhooks are connected.
        </p>
      </div>
      {notice && (
        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs font-medium text-blue-700 dark:text-blue-300">
          {notice}
        </div>
      )}
      <div className="grid md:grid-cols-3 gap-5">
        {SUBSCRIPTION_PLANS.map((p) => {
          const active = user.subscriptionTier === p.plan;
          return (
            <div
              key={p.plan}
              className={`p-6 rounded-2xl bg-white dark:bg-[#111827] border flex flex-col justify-between ${
                active ? 'border-violet-600' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="font-display font-bold text-lg text-slate-900 dark:text-white">{p.name}</div>
                  {active && <span className="text-xs font-semibold text-violet-600 dark:text-violet-400">Current</span>}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{p.audience}</div>
                <div className="mt-4 mb-5 font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {p.priceInr}{' '}
                  <span className="font-sans text-xs font-normal text-slate-500">{p.cadence}</span>
                </div>
                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400 shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                disabled={active}
                onClick={() => void select(p.plan)}
                className={`mt-6 w-full py-2.5 rounded-xl text-sm font-semibold ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    : 'bg-violet-600 hover:bg-violet-700 text-white'
                }`}
              >
                {active ? 'Active Plan' : `Preview ${p.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ========================
// SETTINGS & PRIVACY
// ========================
export function SettingsView({
  user,
  theme,
  language,
  onToggleTheme,
  onLanguageChange,
  onUserUpdated,
  onDeleted,
}: {
  user: AuthUserDTO;
  theme: 'light' | 'dark';
  language: LanguageCode;
  onToggleTheme: () => void;
  onLanguageChange: (lang: LanguageCode) => void;
  onUserUpdated: (u: AuthUserDTO) => void;
  onDeleted: () => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.profile.bio);
  const [frameStyle, setFrameStyle] = useState(user.profile.frameStyle);
  const [privacyShow, setPrivacyShow] = useState(user.profile.privacyShowProfile);
  const [allowChallenges, setAllowChallenges] = useState(user.profile.privacyAllowChallenges);
  const [saved, setSaved] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!getAuthToken()) {
      const store = updateLocalProfile({
        displayName,
        bio,
        frameStyle,
        preferredLanguage: language,
        theme,
        privacyShowProfile: privacyShow,
        privacyAllowChallenges: allowChallenges,
      });
      onUserUpdated(store.user);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      return;
    }
    const res = await apiFetch<{ user: AuthUserDTO }>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName,
        bio,
        frameStyle,
        preferredLanguage: language,
        theme,
        privacyShowProfile: privacyShow,
        privacyAllowChallenges: allowChallenges,
      }),
    });
    onUserUpdated(res.user);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const deleteAccount = async () => {
    if (!getAuthToken()) {
      const fresh = resetLocalStore();
      onUserUpdated(fresh.user);
      setDisplayName(fresh.user.displayName);
      setBio(fresh.user.profile.bio);
      return;
    }
    await apiFetch('/users/me', { method: 'DELETE' });
    onDeleted();
  };

  return (
    <div className="max-w-2xl space-y-6">
      <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Settings & Privacy</h2>

      <form
        onSubmit={save}
        className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-6 space-y-5"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Profile Frame</label>
            <select
              value={frameStyle}
              onChange={(e) => setFrameStyle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
            >
              <option value="standard">Standard</option>
              <option value="violet">Electric Violet</option>
              <option value="cobalt">Cobalt Blue</option>
              <option value="lime">Champion Lime</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Bio</label>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">Theme</label>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium flex items-center justify-center gap-2 text-slate-800 dark:text-slate-200"
            >
              {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              <span>{theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
            </button>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">Language</label>
            <select
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as LanguageCode)}
              className="w-full py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
            >
              <option value="en">English (Default)</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="bn">বাংলা (Bengali)</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-sm">
          <label className="flex items-center justify-between">
            <span className="text-slate-700 dark:text-slate-300">Show profile on global leaderboards</span>
            <input
              type="checkbox"
              checked={privacyShow}
              onChange={(e) => setPrivacyShow(e.target.checked)}
              className="accent-violet-600 w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between">
            <span className="text-slate-700 dark:text-slate-300">Allow direct friend challenges</span>
            <input
              type="checkbox"
              checked={allowChallenges}
              onChange={(e) => setAllowChallenges(e.target.checked)}
              className="accent-violet-600 w-4 h-4"
            />
          </label>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
          >
            Save Preferences
          </button>
          {saved && <span className="text-xs font-medium text-lime-600 dark:text-lime-400">Saved.</span>}
        </div>
      </form>

      <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-5 flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-red-600 dark:text-red-400">Delete Account</div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            Soft-deletes personal details and signs you out immediately.
          </div>
        </div>
        <button
          type="button"
          onClick={() => void deleteAccount()}
          className="px-3.5 py-2 rounded-xl border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </button>
      </div>
    </div>
  );
}

// ========================
// ADMIN DASHBOARD (RBAC)
// ========================
export function AdminView() {
  const [data, setData] = useState<{
    stats: { users: number; matches: number; tournaments: number; openReports: number };
    users: Array<{ id: string; displayName: string; email: string; role: string; subscriptionTier: string }>;
    games: Array<{ slug: string; name: string; category: string; active: boolean }>;
    reports: Array<{ id: string; reason: string; details: string; status: string }>;
    auditLogs: Array<{ id: string; action: string; entityType: string; entityId: string; createdAt: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiFetch<NonNullable<typeof data>>('/admin/overview')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Admin access required'));
  };

  useEffect(() => {
    load();
  }, []);

  if (error) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] text-center">
        <Shield className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h3 className="font-display font-bold text-slate-900 dark:text-white mb-1">Admin Access Restricted</h3>
        <p className="text-sm text-slate-500">{error}</p>
      </div>
    );
  }
  if (!data) {
    return <div className="py-10 text-center text-sm text-slate-500">Loading admin console...</div>;
  }

  const toggleGame = async (slug: string, active: boolean) => {
    await apiFetch(`/admin/games/${slug}`, { method: 'PATCH', body: JSON.stringify({ active: !active }) });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Trophy className="w-5 h-5 text-violet-600 dark:text-violet-400" />
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Admin Console</h2>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
          <div className="text-xs text-slate-500">Users</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">{data.stats.users}</div>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
          <div className="text-xs text-slate-500">Matches</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">{data.stats.matches}</div>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
          <div className="text-xs text-slate-500">Tournaments</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">{data.stats.tournaments}</div>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38]">
          <div className="text-xs text-slate-500">Open Reports</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">{data.stats.openReports}</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-5">
          <h3 className="font-display font-bold text-sm mb-3">Game Configuration</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {data.games.map((g) => (
              <div key={g.slug} className="py-2.5 flex items-center justify-between">
                <span>
                  <span className="font-medium text-slate-900 dark:text-white">{g.name}</span>
                  <span className="text-xs text-slate-500 ml-2">{g.category}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void toggleGame(g.slug, g.active)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    g.active ? 'bg-lime-500/15 text-lime-600 dark:text-lime-400' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {g.active ? 'Active' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-5">
          <h3 className="font-display font-bold text-sm mb-3">Audit Logs</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.auditLogs.length === 0 ? (
              <p className="py-4 text-slate-500">No admin actions recorded yet.</p>
            ) : (
              data.auditLogs.map((l) => (
                <div key={l.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-slate-700 dark:text-slate-300">{l.action}</span>
                  <span className="text-slate-500">{l.entityType} · {l.entityId}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
