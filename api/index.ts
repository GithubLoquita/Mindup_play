import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { ACHIEVEMENT_CATALOG, GAME_CATALOG, getGameBySlug } from '../src/shared/catalog.ts';
import {
  computeScoreBreakdown,
  generateMatchQuestions,
  getTodayIstDateKey,
  validateAnswer,
} from '../src/shared/gameEngine.ts';
import type { Difficulty, MatchMode } from '../src/shared/types.ts';

/**
 * Unified Vercel Serverless Express handler for /api/v1/*.
 * Runs seamlessly in the same Vercel deployment as the Vite frontend—no separate
 * backend server or external database is required. Uses deterministic seeded
 * question generation + HMAC-signed stateless match tokens so round validation
 * remains server-authoritative across cold starts.
 */
const app = express();
app.use(express.json({ limit: '512kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const RUNTIME_SECRET = process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex');

const PUBLIC_LEADERBOARD = [
  { userId: 'seed-1', username: 'aarav_blitz', displayName: 'Aarav Kulkarni', country: 'IN', elo: 1642, wins: 52, gamesPlayed: 68, xp: 6420, level: 9, dailyStreak: 14, frameStyle: 'lime' },
  { userId: 'seed-2', username: 'diya_matrix', displayName: 'Diya Sengupta', country: 'IN', elo: 1588, wins: 46, gamesPlayed: 61, xp: 5810, level: 8, dailyStreak: 11, frameStyle: 'violet' },
  { userId: 'seed-3', username: 'kabir_prime', displayName: 'Kabir Verma', country: 'IN', elo: 1534, wins: 39, gamesPlayed: 55, xp: 4920, level: 8, dailyStreak: 9, frameStyle: 'cobalt' },
  { userId: 'seed-4', username: 'meera_logic', displayName: 'Meera Nair', country: 'IN', elo: 1496, wins: 33, gamesPlayed: 49, xp: 4410, level: 7, dailyStreak: 7, frameStyle: 'standard' },
  { userId: 'seed-5', username: 'rohan_nim', displayName: 'Rohan Deshmukh', country: 'IN', elo: 1455, wins: 29, gamesPlayed: 44, xp: 3890, level: 7, dailyStreak: 6, frameStyle: 'lime' },
  { userId: 'seed-6', username: 'ananya_iq', displayName: 'Ananya Chatterjee', country: 'IN', elo: 1421, wins: 24, gamesPlayed: 38, xp: 3320, level: 6, dailyStreak: 5, frameStyle: 'violet' },
  { userId: 'seed-7', username: 'vikram_snap', displayName: 'Vikram Iyer', country: 'IN', elo: 1384, wins: 21, gamesPlayed: 34, xp: 2950, level: 6, dailyStreak: 4, frameStyle: 'cobalt' },
  { userId: 'seed-8', username: 'ishita_dash', displayName: 'Ishita Banerjee', country: 'IN', elo: 1348, wins: 18, gamesPlayed: 29, xp: 2480, level: 5, dailyStreak: 3, frameStyle: 'standard' },
];

function getSeededTournaments() {
  const now = Date.now();
  return [
    {
      id: 'tourn-quick-math-open',
      slug: 'all-india-quick-math-open',
      title: 'All-India Quick Math Open',
      description: 'Open free-entry knockout blitz across India testing pure arithmetic accuracy under 60-second clocks.',
      gameSlug: 'quick-math',
      difficulty: 'hard',
      status: 'LIVE',
      maxPlayers: 64,
      prizePoolXp: 4000,
      prizePoolCoins: 2500,
      startsAt: new Date(now - 3600 * 1000).toISOString(),
      entryCount: 18,
      entries: PUBLIC_LEADERBOARD.slice(0, 4).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        username: p.username,
        elo: p.elo,
        status: 'REGISTERED',
      })),
    },
    {
      id: 'tourn-pattern-masters',
      slug: 'weekend-pattern-masters',
      title: 'Weekend Pattern Masters',
      description: 'High-signal 3x3 matrix deduction championship with Elo-based seeding and single-elimination brackets.',
      gameSlug: 'pattern-iq',
      difficulty: 'hard',
      status: 'UPCOMING',
      maxPlayers: 32,
      prizePoolXp: 3000,
      prizePoolCoins: 1800,
      startsAt: new Date(now + 24 * 3600 * 1000).toISOString(),
      entryCount: 12,
      entries: PUBLIC_LEADERBOARD.slice(1, 5).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        username: p.username,
        elo: p.elo,
        status: 'REGISTERED',
      })),
    },
    {
      id: 'tourn-number-clash-cup',
      slug: 'sunday-number-clash-cup',
      title: 'Sunday Number Clash Cup',
      description: 'Fast comparison duels deciding India’s quickest expression evaluators this season.',
      gameSlug: 'number-clash',
      difficulty: 'medium',
      status: 'UPCOMING',
      maxPlayers: 32,
      prizePoolXp: 2500,
      prizePoolCoins: 1500,
      startsAt: new Date(now + 72 * 3600 * 1000).toISOString(),
      entryCount: 9,
      entries: PUBLIC_LEADERBOARD.slice(2, 5).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        username: p.username,
        elo: p.elo,
        status: 'REGISTERED',
      })),
    },
  ];
}

function makeStatelessMatchId(gameSlug: string, difficulty: Difficulty, mode: MatchMode, seed: string): string {
  const payload = Buffer.from(JSON.stringify({ g: gameSlug, d: difficulty, m: mode, s: seed }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', RUNTIME_SECRET).update(payload).digest('base64url').slice(0, 16);
  return `m_${payload}.${sig}`;
}

function parseStatelessMatchId(matchId: string): { g: string; d: Difficulty; m: MatchMode; s: string } | null {
  if (!matchId.startsWith('m_')) return null;
  const raw = matchId.slice(2);
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto.createHmac('sha256', RUNTIME_SECRET).update(payload).digest('base64url').slice(0, 16);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const api = express.Router();

api.get('/health', (_req, res) => {
  res.json({ ok: true, runtime: 'vercel-serverless', mode: 'instant-play' });
});

api.get('/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.1.0',
    info: { title: 'MINDUP API', version: '1.0.0', description: 'Unified Vercel serverless brain gaming API' },
    servers: [{ url: '/api/v1' }],
  });
});

api.get('/games', (_req, res) => {
  res.json({ games: GAME_CATALOG });
});

api.get('/games/:slug', (req, res) => {
  const game = getGameBySlug(req.params.slug);
  if (!game) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  res.json({ game });
});

api.get('/daily-challenges/today', (_req, res) => {
  const todayKey = getTodayIstDateKey();
  const dailyGames = ['quick-math', 'number-sequence', 'pattern-iq', 'number-clash', 'reflex-rush', 'cross-math'];
  const dayNum = Number(todayKey.replace(/-/g, ''));
  const chosenSlug = dailyGames[dayNum % dailyGames.length];
  res.json({
    challenge: {
      dateKey: todayKey,
      gameSlug: chosenSlug,
      difficulty: 'medium',
      seed: `daily-${todayKey}`,
      targetScore: 700,
      bonusXp: 220,
      bonusCoins: 110,
    },
    progress: { completed: false, score: 0 },
    workout: GAME_CATALOG.slice(0, 3).map((g) => ({
      slug: g.slug,
      name: g.name,
      category: g.category,
      tagline: g.tagline,
    })),
  });
});

api.get('/leaderboards/:scope', (req, res) => {
  const scope = req.params.scope;
  const rows = [...PUBLIC_LEADERBOARD].sort((a, b) =>
    scope === 'weekly' || scope === 'monthly' ? b.xp - a.xp : b.elo - a.elo,
  );
  res.json({ scope, leaderboard: rows });
});

api.get('/tournaments', (_req, res) => {
  res.json({ tournaments: getSeededTournaments() });
});

api.post('/tournaments/:id/join', (_req, res) => {
  res.status(201).json({ ok: true });
});

api.get('/achievements', (_req, res) => {
  res.json({
    achievements: ACHIEVEMENT_CATALOG.map((a) => ({
      ...a,
      unlocked: false,
      unlockedAt: null,
    })),
  });
});

const createMatchSchema = z.object({
  gameSlug: z.string().min(1),
  difficulty: z.enum(['easy', 'medium', 'hard', 'expert']).default('medium'),
  mode: z.enum(['solo', 'ranked_1v1', 'private_1v1', 'sparring', 'daily', 'tournament']).default('solo'),
});

api.post('/matches', (req, res) => {
  const parsed = createMatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid match parameters.' });
    return;
  }
  const { gameSlug, difficulty, mode } = parsed.data;
  const seed = mode === 'daily' ? `daily-${getTodayIstDateKey()}` : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const matchId = makeStatelessMatchId(gameSlug, difficulty as Difficulty, mode as MatchMode, seed);
  const pairs = generateMatchQuestions(gameSlug, difficulty as Difficulty, seed);
  res.status(201).json({
    match: {
      id: matchId,
      gameSlug,
      difficulty,
      mode,
      seed,
    },
    questions: pairs.map((p) => p.publicQuestion),
  });
});

api.post('/matches/:id/submit', (req, res) => {
  const parsedId = parseStatelessMatchId(req.params.id);
  const roundIndex = Number(req.body?.roundIndex);
  const answer = String(req.body?.answer ?? '');
  if (!parsedId || !Number.isInteger(roundIndex) || roundIndex < 0) {
    res.status(400).json({ error: 'Invalid match or round index.' });
    return;
  }
  const pairs = generateMatchQuestions(parsedId.g, parsedId.d, parsedId.s);
  const pair = pairs[roundIndex];
  if (!pair) {
    res.status(400).json({ error: 'Round out of bounds.' });
    return;
  }
  const game = getGameBySlug(parsedId.g);
  const check = validateAnswer(pair, answer);
  const pointsAwarded = check.isCorrect ? (game?.scoringConfig.correct ?? 100) : 0;
  res.json({
    isCorrect: check.isCorrect,
    pointsAwarded,
    correctValue: check.canonicalExpected,
  });
});

api.post('/matches/:id/finish', (req, res) => {
  const parsedId = parseStatelessMatchId(req.params.id);
  if (!parsedId) {
    res.status(400).json({ error: 'Invalid match id.' });
    return;
  }
  const game = getGameBySlug(parsedId.g);
  const config = game?.scoringConfig ?? {
    correct: 100,
    wrong: 0,
    timeout: 0,
    completionBonus: 50,
    maxAccuracyBonus: 50,
    maxStreakBonus: 50,
  };
  const correctCount = Math.max(0, Number(req.body?.correctCount ?? 0));
  const wrongCount = Math.max(0, Number(req.body?.wrongCount ?? 0));
  const timeoutCount = Math.max(0, Number(req.body?.timeoutCount ?? 0));
  const maxStreak = Math.max(0, Number(req.body?.maxStreak ?? 0));
  const avgMs = Math.max(200, Number(req.body?.avgResponseMs ?? 1500));
  const won = req.body?.sparringWon !== false;
  const breakdown = computeScoreBreakdown({
    config,
    correctCount,
    wrongCount,
    timeoutCount,
    totalRounds: game?.defaultRounds ?? 10,
    maxStreak,
    responseTimesMs: correctCount + wrongCount > 0 ? [avgMs] : [],
    completed: true,
    won,
  });
  res.json({
    match: { id: req.params.id, winnerId: won ? 'local-player' : null },
    players: [
      {
        userId: 'local-player',
        isBot: false,
        score: breakdown.totalScore,
        correctCount,
        wrongCount,
        timeoutCount,
        accuracyPct: breakdown.accuracyPct,
        avgResponseMs: breakdown.avgResponseMs,
        ratingDelta: parsedId.m === 'sparring' ? (won ? 14 : -8) : 0,
        xpEarned: breakdown.xpEarned,
        coinsEarned: breakdown.coinsEarned,
      },
    ],
  });
});

app.use('/api/v1', api);
app.use('/v1', api);

export default app;
