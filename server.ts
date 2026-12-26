import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { and, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  achievements,
  auditLogs,
  authAccounts,
  dailyChallenges,
  friendships,
  games,
  matchPlayers,
  matches,
  notifications,
  profiles,
  ratings,
  reports,
  subscriptions,
  tournamentEntries,
  tournaments,
  transactions,
  userAchievements,
  userDailyProgress,
  users,
  wallets,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { GAME_CATALOG, getGameBySlug } from './src/shared/catalog.ts';
import { getTodayIstDateKey } from './src/shared/gameEngine.ts';
import type { Difficulty, MatchMode } from './src/shared/types.ts';
import {
  createServerMatch,
  finalizeMatch,
  recordSingleSubmission,
} from './src/server/matchService.ts';
import { attachMultiplayerServer } from './src/server/multiplayer.ts';
import {
  type AuthedRequest,
  createRateLimiter,
  hashPassword,
  isInitialAdminEmail,
  optionalAuth,
  requireAuth,
  requireRoles,
  signSessionToken,
  verifyPassword,
} from './src/server/security.ts';
import { seedDatabaseIfNeeded } from './src/server/seed.ts';
import {
  ensureUserSubRecords,
  generateUniqueUsername,
  getUserDTO,
  recordAudit,
  upsertGoogleUser,
} from './src/server/userService.ts';

const app = express();
app.set('trust proxy', 1);

// Security headers (iframe-safe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '512kb' }));

const api = express.Router();
api.use(createRateLimiter(180, 60 * 1000));

// OpenAPI spec summary
api.get('/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.1.0',
    info: { title: 'MINDUP API', version: '1.0.0', description: 'Competitive brain gaming REST API' },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/auth/register': { post: { summary: 'Register email/password account' } },
      '/auth/login': { post: { summary: 'Sign in with email/password' } },
      '/auth/google': { post: { summary: 'Exchange Firebase Google ID token' } },
      '/auth/guest': { post: { summary: 'Create instant guest account' } },
      '/users/me': { get: { summary: 'Current user profile' }, patch: { summary: 'Update profile' } },
      '/games': { get: { summary: 'List all 12 playable games' } },
      '/games/{slug}': { get: { summary: 'Game details and rules' } },
      '/matches': { post: { summary: 'Create match' }, get: { summary: 'User match history' } },
      '/matches/{id}/submit': { post: { summary: 'Submit validated round answer' } },
      '/matches/{id}/finish': { post: { summary: 'Finalize match and award XP/Elo' } },
      '/leaderboards/global': { get: { summary: 'Global Elo leaderboard' } },
      '/leaderboards/weekly': { get: { summary: 'Weekly XP leaderboard' } },
      '/leaderboards/friends': { get: { summary: 'Friends leaderboard' } },
      '/daily-challenges/today': { get: { summary: 'Today IST Daily Challenge' } },
      '/tournaments': { get: { summary: 'List tournaments' } },
      '/tournaments/{id}/join': { post: { summary: 'Register for tournament' } },
      '/achievements': { get: { summary: 'Achievements catalog & unlock state' } },
      '/notifications': { get: { summary: 'User notifications' } },
      '/admin/overview': { get: { summary: 'RBAC admin analytics overview' } },
    },
  });
});

// ========================
// AUTH ROUTES
// ========================
const registerSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(6).max(100),
  displayName: z.string().min(2).max(40),
  username: z.string().min(3).max(20).optional(),
});

api.post('/auth/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db
      .select({ id: authAccounts.id })
      .from(authAccounts)
      .where(and(eq(authAccounts.provider, 'email'), eq(authAccounts.providerAccountId, email)))
      .limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const username = await generateUniqueUsername(parsed.data.username || parsed.data.displayName);
    const { salt, hash } = hashPassword(parsed.data.password);
    const uid = `email_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const role = isInitialAdminEmail(email) ? 'SUPER_ADMIN' : 'USER';

    const [u] = await db
      .insert(users)
      .values({
        uid,
        email,
        username,
        displayName: parsed.data.displayName.trim(),
        role,
        isGuest: false,
      })
      .returning();

    await db.insert(authAccounts).values({
      userId: u.id,
      provider: 'email',
      providerAccountId: email,
      passwordHash: hash,
      salt,
    });

    await ensureUserSubRecords(u.id);
    await db.insert(notifications).values({
      userId: u.id,
      type: 'system',
      title: 'Welcome to MINDUP',
      body: '250 starter coins added to your wallet. Try Quick Math or today’s Daily Challenge.',
      actionUrl: 'daily',
    });

    const token = signSessionToken(u.id, u.uid);
    const dto = await getUserDTO(u.id);
    res.status(201).json({ token, user: dto });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Could not register account.' });
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

api.post('/auth/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const [acct] = await db
      .select()
      .from(authAccounts)
      .where(and(eq(authAccounts.provider, 'email'), eq(authAccounts.providerAccountId, email)))
      .limit(1);

    if (!acct || !acct.passwordHash || !acct.salt || !verifyPassword(parsed.data.password, acct.salt, acct.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const [u] = await db.select().from(users).where(eq(users.id, acct.userId)).limit(1);
    if (!u || u.deletedAt || u.isBanned) {
      res.status(403).json({ error: 'This account is unavailable.' });
      return;
    }

    const token = signSessionToken(u.id, u.uid);
    const dto = await getUserDTO(u.id);
    res.json({ token, user: dto });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign in failed.' });
  }
});

api.post('/auth/google', async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    if (!idToken) {
      res.status(400).json({ error: 'Missing Google ID token.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    const u = await upsertGoogleUser(decoded.uid, decoded.email ?? '', decoded.name, decoded.picture);
    const token = signSessionToken(u.id, u.uid);
    const dto = await getUserDTO(u.id);
    res.json({ token, user: dto });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(401).json({ error: 'Google token verification failed.' });
  }
});

api.post('/auth/guest', async (req, res) => {
  try {
    const nameRaw = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const displayName = nameRaw.slice(0, 28) || `Guest ${suffix}`;
    const username = await generateUniqueUsername(`guest_${suffix}`);
    const uid = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    const [u] = await db
      .insert(users)
      .values({
        uid,
        email: `${username}@guest.mindup.local`,
        username,
        displayName,
        role: 'USER',
        isGuest: true,
      })
      .returning();

    await ensureUserSubRecords(u.id);
    const token = signSessionToken(u.id, u.uid);
    const dto = await getUserDTO(u.id);
    res.status(201).json({ token, user: dto });
  } catch (err) {
    console.error('Guest auth error:', err);
    res.status(500).json({ error: 'Could not create guest session.' });
  }
});

api.post('/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

// ========================
// USERS & PROFILES
// ========================
api.get('/users/me', requireAuth, async (req: AuthedRequest, res) => {
  const dto = await getUserDTO(req.auth!.userId);
  if (!dto) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: dto });
});

const patchProfileSchema = z.object({
  displayName: z.string().min(2).max(40).optional(),
  bio: z.string().max(160).optional(),
  frameStyle: z.enum(['standard', 'violet', 'cobalt', 'lime']).optional(),
  preferredLanguage: z.enum(['en', 'bn', 'hi']).optional(),
  theme: z.enum(['light', 'dark']).optional(),
  privacyShowProfile: z.boolean().optional(),
  privacyAllowChallenges: z.boolean().optional(),
});

api.patch('/users/me', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = patchProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile fields.' });
      return;
    }
    const uid = req.auth!.userId;
    if (parsed.data.displayName) {
      await db
        .update(users)
        .set({ displayName: parsed.data.displayName.trim(), updatedAt: new Date() })
        .where(eq(users.id, uid));
    }
    const profPatch: Record<string, unknown> = { updatedAt: new Date() };
    for (const k of [
      'bio',
      'frameStyle',
      'preferredLanguage',
      'theme',
      'privacyShowProfile',
      'privacyAllowChallenges',
    ] as const) {
      if (parsed.data[k] !== undefined) profPatch[k] = parsed.data[k];
    }
    await db.update(profiles).set(profPatch).where(eq(profiles.userId, uid));
    const dto = await getUserDTO(uid);
    res.json({ user: dto });
  } catch (err) {
    console.error('PATCH /users/me error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

api.delete('/users/me', requireAuth, async (req: AuthedRequest, res) => {
  await db
    .update(users)
    .set({ deletedAt: new Date(), displayName: 'Deleted Player', email: `deleted_${req.auth!.userId}@deleted.local` })
    .where(eq(users.id, req.auth!.userId));
  await recordAudit(req.auth!.userId, 'ACCOUNT_DELETED', 'user', req.auth!.userId);
  res.json({ ok: true });
});

api.get('/users/me/stats', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.auth!.userId;
  const recent = await db
    .select({
      matchId: matches.id,
      gameSlug: matches.gameSlug,
      mode: matches.mode,
      difficulty: matches.difficulty,
      status: matches.status,
      endedAt: matches.endedAt,
      score: matchPlayers.score,
      accuracyPct: matchPlayers.accuracyPct,
      avgResponseMs: matchPlayers.avgResponseMs,
      ratingDelta: matchPlayers.ratingDelta,
      xpEarned: matchPlayers.xpEarned,
      coinsEarned: matchPlayers.coinsEarned,
    })
    .from(matchPlayers)
    .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
    .where(eq(matchPlayers.userId, uid))
    .orderBy(desc(matches.createdAt))
    .limit(20);

  const txRows = await db
    .select()
    .from(transactions)
    .where(eq(transactions.userId, uid))
    .orderBy(desc(transactions.createdAt))
    .limit(20);

  res.json({ recentMatches: recent, transactions: txRows });
});

api.get('/users/search', requireAuth, async (req: AuthedRequest, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      elo: ratings.elo,
      level: profiles.level,
      dailyStreak: profiles.dailyStreak,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .leftJoin(ratings, and(eq(ratings.userId, users.id), eq(ratings.gameSlug, 'global')))
    .where(
      and(
        ne(users.id, req.auth!.userId),
        sql`${users.deletedAt} IS NULL`,
        q ? or(ilike(users.username, `%${q}%`), ilike(users.displayName, `%${q}%`)) : sql`true`,
      ),
    )
    .orderBy(desc(ratings.elo))
    .limit(20);
  res.json({ players: rows });
});

// ========================
// GAMES
// ========================
api.get('/games', async (_req, res) => {
  try {
    const dbGames = await db.select().from(games).orderBy(games.sortOrder);
    if (dbGames.length > 0) {
      res.json({ games: dbGames });
      return;
    }
    res.json({ games: GAME_CATALOG });
  } catch {
    res.json({ games: GAME_CATALOG });
  }
});

api.get('/games/:slug', async (req, res) => {
  const game = getGameBySlug(req.params.slug);
  if (!game) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  res.json({ game });
});

// ========================
// MATCHES
// ========================
const createMatchSchema = z.object({
  gameSlug: z.string().min(1),
  difficulty: z.enum(['easy', 'medium', 'hard', 'expert']).default('medium'),
  mode: z.enum(['solo', 'ranked_1v1', 'private_1v1', 'sparring', 'daily', 'tournament']).default('solo'),
});

api.post('/matches', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const parsed = createMatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid match parameters.' });
      return;
    }
    let seedOverride: string | undefined;
    if (parsed.data.mode === 'daily') {
      const todayKey = getTodayIstDateKey();
      const [dc] = await db.select().from(dailyChallenges).where(eq(dailyChallenges.dateKey, todayKey)).limit(1);
      seedOverride = dc?.seed ?? `daily-${todayKey}`;
    }
    const created = await createServerMatch({
      gameSlug: parsed.data.gameSlug,
      difficulty: parsed.data.difficulty as Difficulty,
      mode: parsed.data.mode as MatchMode,
      creatorUserId: req.auth!.userId,
      isRanked: false,
      seedOverride,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('Create match error:', err);
    res.status(500).json({ error: 'Failed to create match.' });
  }
});

api.post('/matches/:id/submit', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const roundIndex = Number(req.body?.roundIndex);
    const answer = String(req.body?.answer ?? '');
    const responseMs = Number(req.body?.responseMs ?? 1200);
    if (!Number.isInteger(roundIndex) || roundIndex < 0) {
      res.status(400).json({ error: 'Invalid roundIndex' });
      return;
    }
    const result = await recordSingleSubmission({
      matchId: req.params.id,
      userId: req.auth!.userId,
      roundIndex,
      submittedAnswer: answer,
      responseMs,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Submission rejected';
    res.status(400).json({ error: msg });
  }
});

api.post('/matches/:id/finish', requireAuth, async (req: AuthedRequest, res) => {
  try {
    // Verify participant before finalizing
    const [player] = await db
      .select()
      .from(matchPlayers)
      .where(and(eq(matchPlayers.matchId, req.params.id), eq(matchPlayers.userId, req.auth!.userId)))
      .limit(1);
    if (!player) {
      res.status(403).json({ error: 'Not a participant in this match' });
      return;
    }
    const forcedWinner = req.body?.sparringWon === false ? null : req.auth!.userId;
    const finalized = await finalizeMatch(req.params.id, forcedWinner);
    const user = await getUserDTO(req.auth!.userId);
    res.json({ ...finalized, user });
  } catch (err) {
    console.error('Finish match error:', err);
    res.status(500).json({ error: 'Could not finalize match.' });
  }
});

// ========================
// DAILY CHALLENGE
// ========================
api.get('/daily-challenges/today', optionalAuth, async (req: AuthedRequest, res) => {
  try {
    const todayKey = getTodayIstDateKey();
    const [dc] = await db
      .select()
      .from(dailyChallenges)
      .where(eq(dailyChallenges.dateKey, todayKey))
      .limit(1);
    let progress = { completed: false, score: 0 };
    if (req.auth?.userId) {
      const [p] = await db
        .select()
        .from(userDailyProgress)
        .where(and(eq(userDailyProgress.userId, req.auth.userId), eq(userDailyProgress.dateKey, todayKey)))
        .limit(1);
      if (p) progress = { completed: p.completed, score: p.score };
    }
    const workout = GAME_CATALOG.slice(0, 3).map((g) => ({
      slug: g.slug,
      name: g.name,
      category: g.category,
      tagline: g.tagline,
    }));
    res.json({
      challenge: dc ?? {
        dateKey: todayKey,
        gameSlug: 'quick-math',
        difficulty: 'medium',
        targetScore: 700,
        bonusXp: 220,
        bonusCoins: 110,
      },
      progress,
      workout,
    });
  } catch (err) {
    console.error('Daily challenge error:', err);
    res.status(500).json({ error: 'Failed to load daily challenge.' });
  }
});

// ========================
// LEADERBOARDS
// ========================
api.get('/leaderboards/:scope', async (req: AuthedRequest, res) => {
  const scope = req.params.scope; // global | weekly | monthly | friends
  try {
    const orderCol = scope === 'weekly' || scope === 'monthly' ? profiles.xp : ratings.elo;
    const rows = await db
      .select({
        userId: users.id,
        username: users.username,
        displayName: users.displayName,
        country: profiles.country,
        elo: ratings.elo,
        wins: ratings.wins,
        gamesPlayed: ratings.gamesPlayed,
        xp: profiles.xp,
        level: profiles.level,
        dailyStreak: profiles.dailyStreak,
        frameStyle: profiles.frameStyle,
      })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .innerJoin(ratings, and(eq(ratings.userId, users.id), eq(ratings.gameSlug, 'global')))
      .where(sql`${users.deletedAt} IS NULL`)
      .orderBy(desc(orderCol))
      .limit(25);

    res.json({ scope, leaderboard: rows });
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Could not load leaderboard.' });
  }
});

// ========================
// FRIENDS
// ========================
api.get('/friends', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.auth!.userId;
  const rows = await db
    .select()
    .from(friendships)
    .where(or(eq(friendships.requesterId, uid), eq(friendships.addresseeId, uid)));

  const list = [];
  for (const r of rows) {
    const otherId = r.requesterId === uid ? r.addresseeId : r.requesterId;
    const [other] = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        elo: ratings.elo,
        dailyStreak: profiles.dailyStreak,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .leftJoin(ratings, and(eq(ratings.userId, users.id), eq(ratings.gameSlug, 'global')))
      .where(eq(users.id, otherId))
      .limit(1);
    if (other) {
      list.push({
        id: r.id,
        status: r.status,
        direction: r.requesterId === uid ? 'outgoing' : 'incoming',
        player: other,
      });
    }
  }
  res.json({ friends: list });
});

api.post('/friends/request', requireAuth, async (req: AuthedRequest, res) => {
  const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId : '';
  if (!targetUserId || targetUserId === req.auth!.userId) {
    res.status(400).json({ error: 'Invalid friend request target.' });
    return;
  }
  await db
    .insert(friendships)
    .values({ requesterId: req.auth!.userId, addresseeId: targetUserId, status: 'PENDING' })
    .onConflictDoNothing();
  await db.insert(notifications).values({
    userId: targetUserId,
    type: 'friend',
    title: 'New Friend Request',
    body: 'A MINDUP player sent you a friend request.',
    actionUrl: 'friends',
  });
  res.status(201).json({ ok: true });
});

api.post('/friends/:id/accept', requireAuth, async (req: AuthedRequest, res) => {
  await db
    .update(friendships)
    .set({ status: 'ACCEPTED', updatedAt: new Date() })
    .where(and(eq(friendships.id, req.params.id), eq(friendships.addresseeId, req.auth!.userId)));
  res.json({ ok: true });
});

// ========================
// TOURNAMENTS
// ========================
api.get('/tournaments', async (_req, res) => {
  const list = await db.select().from(tournaments).orderBy(desc(tournaments.startsAt));
  const withCounts = [];
  for (const t of list) {
    const entries = await db
      .select({
        userId: users.id,
        displayName: users.displayName,
        username: users.username,
        elo: ratings.elo,
        status: tournamentEntries.status,
      })
      .from(tournamentEntries)
      .innerJoin(users, eq(users.id, tournamentEntries.userId))
      .leftJoin(ratings, and(eq(ratings.userId, users.id), eq(ratings.gameSlug, 'global')))
      .where(eq(tournamentEntries.tournamentId, t.id));
    withCounts.push({ ...t, entryCount: entries.length, entries });
  }
  res.json({ tournaments: withCounts });
});

api.post('/tournaments/:id/join', requireAuth, async (req: AuthedRequest, res) => {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, req.params.id)).limit(1);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found.' });
    return;
  }
  await db
    .insert(tournamentEntries)
    .values({ tournamentId: t.id, userId: req.auth!.userId, status: 'REGISTERED' })
    .onConflictDoNothing();
  await db.insert(notifications).values({
    userId: req.auth!.userId,
    type: 'tournament',
    title: `Registered: ${t.title}`,
    body: 'You are locked in for the bracket. Warm up in the arena before rounds open.',
    actionUrl: 'tournaments',
  });
  res.status(201).json({ ok: true });
});

// ========================
// ACHIEVEMENTS & NOTIFICATIONS
// ========================
api.get('/achievements', optionalAuth, async (req: AuthedRequest, res) => {
  const catalog = await db.select().from(achievements);
  let unlockedMap = new Map<string, Date | null>();
  if (req.auth?.userId) {
    const unlocked = await db
      .select()
      .from(userAchievements)
      .where(eq(userAchievements.userId, req.auth.userId));
    unlockedMap = new Map(unlocked.map((u) => [u.achievementCode, u.unlockedAt]));
  }
  res.json({
    achievements: catalog.map((a) => ({
      ...a,
      unlocked: unlockedMap.has(a.code),
      unlockedAt: unlockedMap.get(a.code) ?? null,
    })),
  });
});

api.get('/notifications', requireAuth, async (req: AuthedRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, req.auth!.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(30);
  res.json({ notifications: rows });
});

api.post('/notifications/read-all', requireAuth, async (req: AuthedRequest, res) => {
  await db
    .update(notifications)
    .set({ read: true })
    .where(eq(notifications.userId, req.auth!.userId));
  res.json({ ok: true });
});

// ========================
// SUBSCRIPTIONS & REPORTS
// ========================
api.post('/subscriptions/select', requireAuth, async (req: AuthedRequest, res) => {
  const plan = req.body?.plan;
  if (!['FREE', 'PLUS', 'PRO'].includes(plan)) {
    res.status(400).json({ error: 'Invalid plan selected.' });
    return;
  }
  // Safe preview behavior: never charge real money without merchant webhook configuration.
  await db.update(users).set({ subscriptionTier: plan }).where(eq(users.id, req.auth!.userId));
  await db.insert(subscriptions).values({
    userId: req.auth!.userId,
    plan,
    status: 'PREVIEW_ACTIVE',
    providerRef: `preview_${Date.now()}`,
  });
  const dto = await getUserDTO(req.auth!.userId);
  res.json({
    user: dto,
    notice:
      plan === 'FREE'
        ? 'Switched to MINDUP Free.'
        : `Previewing ${plan} tier. Real billing remains disabled until merchant webhooks are configured.`,
  });
});

api.post('/reports', requireAuth, async (req: AuthedRequest, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 120) : '';
  const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 400) : '';
  if (!reason) {
    res.status(400).json({ error: 'Report reason is required.' });
    return;
  }
  await db.insert(reports).values({
    reporterId: req.auth!.userId,
    reason,
    details,
    status: 'OPEN',
  });
  res.status(201).json({ ok: true });
});

// ========================
// ADMIN DASHBOARD (RBAC)
// ========================
api.get(
  '/admin/overview',
  requireAuth,
  requireRoles(['SUPER_ADMIN', 'GAME_MANAGER', 'MODERATOR', 'ANALYST']),
  async (_req, res) => {
    const [userCount] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const [matchCount] = await db.select({ count: sql<number>`count(*)::int` }).from(matches);
    const [tournCount] = await db.select({ count: sql<number>`count(*)::int` }).from(tournaments);
    const [openReports] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(reports)
      .where(eq(reports.status, 'OPEN'));

    const recentUsers = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        username: users.username,
        email: users.email,
        role: users.role,
        subscriptionTier: users.subscriptionTier,
        isBanned: users.isBanned,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(20);

    const reportRows = await db.select().from(reports).orderBy(desc(reports.createdAt)).limit(20);
    const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(25);
    const allGames = await db.select().from(games).orderBy(games.sortOrder);

    res.json({
      stats: {
        users: userCount?.count ?? 0,
        matches: matchCount?.count ?? 0,
        tournaments: tournCount?.count ?? 0,
        openReports: openReports?.count ?? 0,
      },
      users: recentUsers,
      reports: reportRows,
      auditLogs: logs,
      games: allGames,
    });
  },
);

api.patch(
  '/admin/games/:slug',
  requireAuth,
  requireRoles(['SUPER_ADMIN', 'GAME_MANAGER']),
  async (req: AuthedRequest, res) => {
    const active = Boolean(req.body?.active);
    await db.update(games).set({ active }).where(eq(games.slug, req.params.slug));
    await recordAudit(req.auth!.userId, 'GAME_TOGGLE', 'game', req.params.slug, { active });
    res.json({ ok: true });
  },
);

api.patch(
  '/admin/reports/:id',
  requireAuth,
  requireRoles(['SUPER_ADMIN', 'MODERATOR']),
  async (req: AuthedRequest, res) => {
    const status = req.body?.status;
    if (!['REVIEWED', 'DISMISSED', 'ACTIONED'].includes(status)) {
      res.status(400).json({ error: 'Invalid report status' });
      return;
    }
    await db
      .update(reports)
      .set({ status, reviewedBy: req.auth!.userId })
      .where(eq(reports.id, req.params.id));
    await recordAudit(req.auth!.userId, 'REPORT_UPDATE', 'report', req.params.id, { status });
    res.json({ ok: true });
  },
);

app.use('/api/v1', api);

// Serve Vite in dev or static dist in production
async function startServer() {
  const httpServer = http.createServer(app);
  attachMultiplayerServer(httpServer);

  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing');
      }
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`MINDUP server running on http://0.0.0.0:${port}`);
    // Defer DB seed until after port bind so startup never blocks or probes eagerly
    setTimeout(() => {
      void seedDatabaseIfNeeded();
    }, 300);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
