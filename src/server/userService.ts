import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  notifications,
  profiles,
  ratings,
  transactions,
  userAchievements,
  users,
  wallets,
} from '../db/schema.ts';
import { ACHIEVEMENT_CATALOG } from '../shared/catalog.ts';
import { getTodayIstDateKey, levelFromXp } from '../shared/gameEngine.ts';
import type { AuthUserDTO, LanguageCode, SubscriptionPlan, UserRole } from '../shared/types.ts';
import { isInitialAdminEmail, sanitizeUsername } from './security.ts';

export async function generateUniqueUsername(base: string): Promise<string> {
  const cleaned = sanitizeUsername(base) || 'player';
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.username, cleaned)).limit(1);
  if (existing.length === 0) return cleaned;
  for (let i = 0; i < 8; i++) {
    const candidate = `${cleaned.slice(0, 14)}${Math.floor(100 + Math.random() * 9000)}`;
    const row = await db.select({ id: users.id }).from(users).where(eq(users.username, candidate)).limit(1);
    if (row.length === 0) return candidate;
  }
  return `player_${Date.now().toString(36).slice(-6)}`;
}

export async function ensureUserSubRecords(userId: string) {
  await db
    .insert(profiles)
    .values({ userId })
    .onConflictDoNothing({ target: profiles.userId });

  await db
    .insert(wallets)
    .values({ userId, coins: 250, lifetimeEarned: 250, lifetimeSpent: 0 })
    .onConflictDoNothing({ target: wallets.userId });

  await db
    .insert(ratings)
    .values({ userId, gameSlug: 'global', elo: 1200, peakElo: 1200 })
    .onConflictDoNothing({ target: [ratings.userId, ratings.gameSlug] });
}

export async function upsertGoogleUser(uid: string, email: string, displayName?: string, avatarUrl?: string) {
  const safeEmail = email.trim().toLowerCase();
  const baseName = displayName?.trim() || safeEmail.split('@')[0] || 'MINDUP Player';
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);

  if (existing.length > 0) {
    const u = existing[0];
    if (isInitialAdminEmail(safeEmail) && u.role !== 'SUPER_ADMIN') {
      await db.update(users).set({ role: 'SUPER_ADMIN', updatedAt: new Date() }).where(eq(users.id, u.id));
    }
    await ensureUserSubRecords(u.id);
    return u;
  }

  const username = await generateUniqueUsername(baseName);
  const role: UserRole = isInitialAdminEmail(safeEmail) ? 'SUPER_ADMIN' : 'USER';
  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: safeEmail,
      username,
      displayName: baseName,
      role,
      isGuest: false,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email: safeEmail, updatedAt: new Date() },
    })
    .returning();

  await ensureUserSubRecords(created.id);
  if (avatarUrl && /^https?:\/\//i.test(avatarUrl)) {
    await db.update(profiles).set({ avatarUrl }).where(eq(profiles.userId, created.id));
  }
  await db.insert(notifications).values({
    userId: created.id,
    type: 'system',
    title: 'Welcome to MINDUP',
    body: 'Your profile is ready with 250 starter coins. Complete today’s Daily Challenge to start your streak.',
    actionUrl: 'daily',
  });
  return created;
}

export async function getUserDTO(userId: string): Promise<AuthUserDTO | null> {
  const rows = await db
    .select({
      user: users,
      profile: profiles,
      wallet: wallets,
      rating: ratings,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .leftJoin(wallets, eq(wallets.userId, users.id))
    .leftJoin(ratings, and(eq(ratings.userId, users.id), eq(ratings.gameSlug, 'global')))
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row || row.user.deletedAt) return null;

  return {
    id: row.user.id,
    uid: row.user.uid,
    email: row.user.email,
    username: row.user.username,
    displayName: row.user.displayName,
    role: row.user.role as UserRole,
    isGuest: row.user.isGuest,
    subscriptionTier: row.user.subscriptionTier as SubscriptionPlan,
    profile: {
      bio: row.profile?.bio ?? 'Training daily on MINDUP.',
      avatarUrl: row.profile?.avatarUrl ?? '',
      frameStyle: row.profile?.frameStyle ?? 'standard',
      country: row.profile?.country ?? 'IN',
      preferredLanguage: (row.profile?.preferredLanguage ?? 'en') as LanguageCode,
      theme: (row.profile?.theme === 'light' ? 'light' : 'dark') as 'light' | 'dark',
      privacyShowProfile: row.profile?.privacyShowProfile ?? true,
      privacyAllowChallenges: row.profile?.privacyAllowChallenges ?? true,
      dailyStreak: row.profile?.dailyStreak ?? 0,
      bestStreak: row.profile?.bestStreak ?? 0,
      streakProtections: row.profile?.streakProtections ?? 1,
      xp: row.profile?.xp ?? 0,
      level: row.profile?.level ?? 1,
      totalMatches: row.profile?.totalMatches ?? 0,
      totalWins: row.profile?.totalWins ?? 0,
      totalCorrect: row.profile?.totalCorrect ?? 0,
      totalAnswered: row.profile?.totalAnswered ?? 0,
      avgResponseMs: row.profile?.avgResponseMs ?? 0,
    },
    globalElo: row.rating?.elo ?? 1200,
    peakElo: row.rating?.peakElo ?? 1200,
    coins: row.wallet?.coins ?? 0,
  };
}

export async function awardPostMatchProgression(params: {
  userId: string;
  xpEarned: number;
  coinsEarned: number;
  correctCount: number;
  answeredCount: number;
  avgResponseMs: number;
  accuracyPct: number;
  won: boolean;
  reason: string;
  matchId: string;
}) {
  const { userId, xpEarned, coinsEarned, correctCount, answeredCount, avgResponseMs, accuracyPct, won, reason, matchId } =
    params;

  const [prof] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (!prof) return;

  const today = getTodayIstDateKey();
  let newStreak = prof.dailyStreak;
  if (prof.lastPlayedDate !== today) {
    const yesterday = new Date(Date.now() + 5.5 * 3600 * 1000 - 86400 * 1000).toISOString().slice(0, 10);
    if (prof.lastPlayedDate === yesterday) {
      newStreak += 1;
    } else if (prof.lastPlayedDate && prof.streakProtections > 0 && newStreak > 0) {
      // Preserve streak with protection automatically if missed a day
      await db
        .update(profiles)
        .set({ streakProtections: Math.max(0, prof.streakProtections - 1) })
        .where(eq(profiles.userId, userId));
      newStreak += 1;
    } else {
      newStreak = 1;
    }
  }
  const bestStreak = Math.max(prof.bestStreak, newStreak);
  const newXp = prof.xp + xpEarned;
  const newLevel = levelFromXp(newXp);
  const totalMatches = prof.totalMatches + 1;
  const totalWins = prof.totalWins + (won ? 1 : 0);
  const totalCorrect = prof.totalCorrect + correctCount;
  const totalAnswered = prof.totalAnswered + answeredCount;
  const blendedAvgMs =
    prof.avgResponseMs > 0 && avgResponseMs > 0
      ? Math.round((prof.avgResponseMs + avgResponseMs) / 2)
      : avgResponseMs || prof.avgResponseMs;

  await db
    .update(profiles)
    .set({
      xp: newXp,
      level: newLevel,
      dailyStreak: newStreak,
      bestStreak,
      lastPlayedDate: today,
      totalMatches,
      totalWins,
      totalCorrect,
      totalAnswered,
      avgResponseMs: blendedAvgMs,
      updatedAt: new Date(),
    })
    .where(eq(profiles.userId, userId));

  // Wallet credit + audit transaction
  await db
    .update(wallets)
    .set({
      coins: sql`${wallets.coins} + ${coinsEarned}`,
      lifetimeEarned: sql`${wallets.lifetimeEarned} + ${coinsEarned}`,
      updatedAt: new Date(),
    })
    .where(eq(wallets.userId, userId));

  await db.insert(transactions).values({
    userId,
    type: 'CREDIT',
    amount: coinsEarned,
    reason,
    referenceId: matchId,
  });

  // Check achievements
  const [globalRating] = await db
    .select({ elo: ratings.elo })
    .from(ratings)
    .where(and(eq(ratings.userId, userId), eq(ratings.gameSlug, 'global')))
    .limit(1);
  const currentElo = globalRating?.elo ?? 1200;

  const unlockedRows = await db
    .select({ code: userAchievements.achievementCode })
    .from(userAchievements)
    .where(eq(userAchievements.userId, userId));
  const unlockedSet = new Set(unlockedRows.map((r) => r.code));

  for (const ach of ACHIEVEMENT_CATALOG) {
    if (unlockedSet.has(ach.code)) continue;
    let qualifies = false;
    if (ach.thresholdType === 'matches' && totalMatches >= ach.thresholdValue) qualifies = true;
    if (ach.thresholdType === 'wins' && totalWins >= ach.thresholdValue) qualifies = true;
    if (ach.thresholdType === 'streak' && newStreak >= ach.thresholdValue) qualifies = true;
    if (ach.thresholdType === 'elo' && currentElo >= ach.thresholdValue) qualifies = true;
    if (ach.thresholdType === 'accuracy' && answeredCount >= 4 && accuracyPct >= ach.thresholdValue) qualifies = true;

    if (qualifies) {
      await db
        .insert(userAchievements)
        .values({ userId, achievementCode: ach.code })
        .onConflictDoNothing();
      await db
        .update(wallets)
        .set({
          coins: sql`${wallets.coins} + ${ach.coinReward}`,
          lifetimeEarned: sql`${wallets.lifetimeEarned} + ${ach.coinReward}`,
        })
        .where(eq(wallets.userId, userId));
      await db.insert(notifications).values({
        userId,
        type: 'achievement',
        title: `Achievement Unlocked: ${ach.title}`,
        body: `${ach.description} (+${ach.xpReward} XP, +${ach.coinReward} coins)`,
        actionUrl: 'rewards',
      });
    }
  }
}

export async function recordAudit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>,
) {
  try {
    await db.insert(auditLogs).values({
      actorId,
      action,
      entityType,
      entityId,
      metadata,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}
