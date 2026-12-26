import { ACHIEVEMENT_CATALOG, getGameBySlug } from './catalog.ts';
import { getTodayIstDateKey, levelFromXp } from './gameEngine.ts';
import type { AuthUserDTO, Difficulty, LanguageCode, MatchMode } from './types.ts';

export interface LocalMatchRecord {
  matchId: string;
  gameSlug: string;
  mode: MatchMode;
  difficulty: Difficulty;
  score: number;
  accuracyPct: number;
  avgResponseMs: number;
  ratingDelta: number;
  xpEarned: number;
  coinsEarned: number;
  won: boolean;
  endedAt: string;
}

export interface LocalProgressStore {
  user: AuthUserDTO;
  recentMatches: LocalMatchRecord[];
  unlockedAchievements: Record<string, string>;
  joinedTournaments: string[];
  dailyCompleted: Record<string, { score: number }>;
  lastPlayedDateIst: string | null;
  notifications: Array<{ id: string; title: string; body: string; type: string; read: boolean; createdAt: string }>;
}

const STORAGE_KEY = 'mindup_instant_player_v1';

export function createDefaultLocalPlayer(): LocalProgressStore {
  const randSuffix = Math.floor(1000 + Math.random() * 9000);
  const nowIso = new Date().toISOString();
  return {
    user: {
      id: 'local-player',
      uid: `local_${randSuffix}`,
      email: '',
      username: `player_${randSuffix}`,
      displayName: `Player ${randSuffix}`,
      role: 'USER',
      isGuest: true,
      subscriptionTier: 'FREE',
      profile: {
        bio: 'Playing instantly on MINDUP — no account needed.',
        avatarUrl: '',
        frameStyle: 'lime',
        country: 'IN',
        preferredLanguage: 'en',
        theme: 'dark',
        privacyShowProfile: true,
        privacyAllowChallenges: true,
        dailyStreak: 1,
        bestStreak: 1,
        streakProtections: 1,
        xp: 0,
        level: 1,
        totalMatches: 0,
        totalWins: 0,
        totalCorrect: 0,
        totalAnswered: 0,
        avgResponseMs: 0,
      },
      globalElo: 1200,
      peakElo: 1200,
      coins: 250,
    },
    recentMatches: [],
    unlockedAchievements: {},
    joinedTournaments: [],
    dailyCompleted: {},
    lastPlayedDateIst: null,
    notifications: [
      {
        id: 'welcome-instant',
        title: 'Welcome to MINDUP',
        body: '250 starter coins ready. Play any of the 12 arenas right away without logging in.',
        type: 'system',
        read: false,
        createdAt: nowIso,
      },
    ],
  };
}

export function loadLocalStore(): LocalProgressStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultLocalPlayer();
      saveLocalStore(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<LocalProgressStore>;
    if (!parsed?.user?.profile) {
      const fresh = createDefaultLocalPlayer();
      saveLocalStore(fresh);
      return fresh;
    }
    return {
      ...createDefaultLocalPlayer(),
      ...parsed,
      user: parsed.user,
      recentMatches: Array.isArray(parsed.recentMatches) ? parsed.recentMatches : [],
      unlockedAchievements: parsed.unlockedAchievements ?? {},
      joinedTournaments: Array.isArray(parsed.joinedTournaments) ? parsed.joinedTournaments : [],
      dailyCompleted: parsed.dailyCompleted ?? {},
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch {
    return createDefaultLocalPlayer();
  }
}

export function saveLocalStore(store: LocalProgressStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function recordLocalMatchCompletion(params: {
  gameSlug: string;
  difficulty: Difficulty;
  mode: MatchMode;
  score: number;
  correctCount: number;
  wrongCount: number;
  timeoutCount: number;
  accuracyPct: number;
  avgResponseMs: number;
  xpEarned: number;
  coinsEarned: number;
  won: boolean;
  ratingDelta?: number;
}): LocalProgressStore {
  const store = loadLocalStore();
  const u = store.user;
  const p = u.profile;
  const today = getTodayIstDateKey();

  // Streak update
  let nextStreak = p.dailyStreak;
  if (store.lastPlayedDateIst !== today) {
    if (!store.lastPlayedDateIst) {
      nextStreak = Math.max(1, p.dailyStreak);
    } else {
      const prev = new Date(`${store.lastPlayedDateIst}T00:00:00Z`).getTime();
      const curr = new Date(`${today}T00:00:00Z`).getTime();
      const diffDays = Math.round((curr - prev) / 86400000);
      nextStreak = diffDays === 1 ? p.dailyStreak + 1 : 1;
    }
    store.lastPlayedDateIst = today;
  }

  let totalXpEarned = params.xpEarned;
  let totalCoinsEarned = params.coinsEarned;

  if (params.mode === 'daily' && params.score >= 700 && !store.dailyCompleted[today]) {
    store.dailyCompleted[today] = { score: params.score };
    totalXpEarned += 220;
    totalCoinsEarned += 110;
  } else if (params.mode === 'daily' && params.score > (store.dailyCompleted[today]?.score ?? 0)) {
    store.dailyCompleted[today] = { score: params.score };
  }

  const nextXp = p.xp + totalXpEarned;
  const nextLevel = levelFromXp(nextXp);
  const delta = params.ratingDelta ?? (params.mode === 'sparring' ? (params.won ? 14 : -8) : 0);
  const nextElo = Math.max(400, u.globalElo + delta);
  const nextAnswered = p.totalAnswered + params.correctCount + params.wrongCount + params.timeoutCount;
  const nextCorrect = p.totalCorrect + params.correctCount;
  const nextMatches = p.totalMatches + 1;
  const nextWins = p.totalWins + (params.won ? 1 : 0);

  const matchRecord: LocalMatchRecord = {
    matchId: `local_${Date.now().toString(36)}`,
    gameSlug: params.gameSlug,
    mode: params.mode,
    difficulty: params.difficulty,
    score: params.score,
    accuracyPct: params.accuracyPct,
    avgResponseMs: params.avgResponseMs,
    ratingDelta: delta,
    xpEarned: totalXpEarned,
    coinsEarned: totalCoinsEarned,
    won: params.won,
    endedAt: new Date().toISOString(),
  };

  store.recentMatches = [matchRecord, ...store.recentMatches].slice(0, 30);

  // Unlock local achievements automatically
  const nowIso = new Date().toISOString();
  const tryUnlock = (code: string) => {
    if (store.unlockedAchievements[code]) return;
    const def = ACHIEVEMENT_CATALOG.find((a) => a.code === code);
    if (!def) return;
    store.unlockedAchievements[code] = nowIso;
    totalXpEarned += def.xpReward;
    totalCoinsEarned += def.coinReward;
    store.notifications.unshift({
      id: `ach_${code}_${Date.now()}`,
      title: `Achievement Unlocked: ${def.title}`,
      body: `+${def.xpReward} XP · +${def.coinReward} coins added.`,
      type: 'achievement',
      read: false,
      createdAt: nowIso,
    });
  };

  if (nextMatches >= 1) tryUnlock('FIRST_MATCH');
  if (params.accuracyPct >= 100 && params.correctCount >= 3) tryUnlock('PERFECT_ROUND');
  if (nextStreak >= 3) tryUnlock('STREAK_3');
  if (params.avgResponseMs > 0 && params.avgResponseMs < 1500 && params.correctCount >= 5) tryUnlock('SPEED_DEMON');
  if (params.gameSlug === 'pattern-iq' && params.score >= 700) tryUnlock('LOGIC_MASTER');
  if (nextElo >= 1350) tryUnlock('RISING_ELO');

  store.user = {
    ...u,
    globalElo: nextElo,
    peakElo: Math.max(u.peakElo, nextElo),
    coins: u.coins + totalCoinsEarned,
    profile: {
      ...p,
      xp: p.xp + totalXpEarned,
      level: Math.max(nextLevel, levelFromXp(p.xp + totalXpEarned)),
      dailyStreak: nextStreak,
      bestStreak: Math.max(p.bestStreak, nextStreak),
      totalMatches: nextMatches,
      totalWins: nextWins,
      totalCorrect: nextCorrect,
      totalAnswered: nextAnswered,
      avgResponseMs:
        params.avgResponseMs > 0
          ? p.avgResponseMs > 0
            ? Math.round((p.avgResponseMs + params.avgResponseMs) / 2)
            : params.avgResponseMs
          : p.avgResponseMs,
    },
  };

  const game = getGameBySlug(params.gameSlug);
  if (nextMatches === 1 && game) {
    store.notifications.unshift({
      id: `first_${Date.now()}`,
      title: `First ${game.name} Complete`,
      body: `Scored ${params.score} pts. Try Daily Challenge for bonus XP.`,
      type: 'system',
      read: false,
      createdAt: nowIso,
    });
  }

  saveLocalStore(store);
  return store;
}

export function updateLocalProfile(patch: {
  displayName?: string;
  bio?: string;
  frameStyle?: string;
  preferredLanguage?: LanguageCode;
  theme?: 'light' | 'dark';
  privacyShowProfile?: boolean;
  privacyAllowChallenges?: boolean;
}): LocalProgressStore {
  const store = loadLocalStore();
  store.user = {
    ...store.user,
    displayName: patch.displayName?.trim() || store.user.displayName,
    profile: {
      ...store.user.profile,
      bio: patch.bio !== undefined ? patch.bio : store.user.profile.bio,
      frameStyle: patch.frameStyle ?? store.user.profile.frameStyle,
      preferredLanguage: patch.preferredLanguage ?? store.user.profile.preferredLanguage,
      theme: patch.theme ?? store.user.profile.theme,
      privacyShowProfile: patch.privacyShowProfile ?? store.user.profile.privacyShowProfile,
      privacyAllowChallenges: patch.privacyAllowChallenges ?? store.user.profile.privacyAllowChallenges,
    },
  };
  saveLocalStore(store);
  return store;
}

export function resetLocalStore(): LocalProgressStore {
  const fresh = createDefaultLocalPlayer();
  saveLocalStore(fresh);
  return fresh;
}
