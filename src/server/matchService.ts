import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dailyChallenges,
  matchPlayers,
  matches,
  ratings,
  submissions,
  userDailyProgress,
} from '../db/schema.ts';
import { getGameBySlug } from '../shared/catalog.ts';
import {
  calculateEloDelta,
  computeScoreBreakdown,
  generateMatchQuestions,
  getTodayIstDateKey,
  validateAnswer,
} from '../shared/gameEngine.ts';
import type {
  Difficulty,
  GeneratedQuestionPair,
  MatchMode,
  PublicQuestion,
} from '../shared/types.ts';
import { generateInviteCode } from './security.ts';
import { awardPostMatchProgression } from './userService.ts';

// Cache generated question pairs by matchId:seed in server RAM (never sent with answerKey to clients)
const questionCache = new Map<string, GeneratedQuestionPair[]>();

export function getOrGeneratePairs(
  matchId: string,
  gameSlug: string,
  difficulty: Difficulty,
  seed: string,
  rounds: number,
): GeneratedQuestionPair[] {
  const key = `${matchId}:${seed}`;
  let pairs = questionCache.get(key);
  if (!pairs) {
    pairs = generateMatchQuestions(gameSlug, difficulty, seed, rounds);
    questionCache.set(key, pairs);
    if (questionCache.size > 2000) {
      const firstKey = questionCache.keys().next().value;
      if (firstKey) questionCache.delete(firstKey);
    }
  }
  return pairs;
}

export function stripAnswerKeys(pairs: GeneratedQuestionPair[]): PublicQuestion[] {
  return pairs.map((p) => p.publicQuestion);
}

export async function createServerMatch(params: {
  gameSlug: string;
  difficulty: Difficulty;
  mode: MatchMode;
  creatorUserId: string;
  isRanked?: boolean;
  seedOverride?: string;
  withInviteCode?: boolean;
  botOpponent?: { name: string; elo: number };
}) {
  const game = getGameBySlug(params.gameSlug);
  if (!game) throw new Error('Game not found');
  const seed = params.seedOverride || crypto.randomBytes(12).toString('hex');
  const inviteCode = params.withInviteCode ? generateInviteCode() : null;

  const [ratingRow] = await db
    .select({ elo: ratings.elo })
    .from(ratings)
    .where(and(eq(ratings.userId, params.creatorUserId), eq(ratings.gameSlug, 'global')))
    .limit(1);
  const userElo = ratingRow?.elo ?? 1200;

  const isImmediateStart = params.mode === 'solo' || params.mode === 'daily' || params.mode === 'sparring';
  const [match] = await db
    .insert(matches)
    .values({
      gameSlug: game.slug,
      mode: params.mode,
      difficulty: params.difficulty,
      status: isImmediateStart ? 'ACTIVE' : 'WAITING',
      seed,
      inviteCode,
      totalRounds: game.defaultRounds,
      durationSec: game.defaultDurationSec,
      isRanked: Boolean(params.isRanked),
      startedAt: isImmediateStart ? new Date() : null,
    })
    .returning();

  await db.insert(matchPlayers).values({
    matchId: match.id,
    userId: params.creatorUserId,
    isBot: false,
    ratingBefore: userElo,
    ratingAfter: userElo,
    ratingDelta: 0,
    status: isImmediateStart ? 'PLAYING' : 'JOINED',
  });

  if (params.mode === 'sparring') {
    const botElo = params.botOpponent?.elo ?? Math.max(950, userElo - 30);
    await db.insert(matchPlayers).values({
      matchId: match.id,
      userId: null,
      isBot: true,
      botName: params.botOpponent?.name ?? 'MINDUP Practice Bot',
      ratingBefore: botElo,
      ratingAfter: botElo,
      ratingDelta: 0,
      status: 'PLAYING',
    });
  }

  const pairs = getOrGeneratePairs(match.id, game.slug, params.difficulty, seed, game.defaultRounds);
  return {
    match,
    questions: stripAnswerKeys(pairs),
  };
}

export async function recordSingleSubmission(params: {
  matchId: string;
  userId: string;
  roundIndex: number;
  submittedAnswer: string;
  responseMs: number;
}) {
  const [match] = await db.select().from(matches).where(eq(matches.id, params.matchId)).limit(1);
  if (!match) throw new Error('Match not found');
  if (match.status === 'COMPLETED' || match.finalized) {
    throw new Error('Match already finalized');
  }

  const [player] = await db
    .select()
    .from(matchPlayers)
    .where(and(eq(matchPlayers.matchId, match.id), eq(matchPlayers.userId, params.userId)))
    .limit(1);
  if (!player) throw new Error('Not a participant in this match');

  const pairs = getOrGeneratePairs(
    match.id,
    match.gameSlug,
    match.difficulty as Difficulty,
    match.seed,
    match.totalRounds,
  );
  const pair = pairs[params.roundIndex];
  if (!pair) throw new Error('Invalid round index');

  // Idempotency guard against duplicate submissions
  const existing = await db
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.matchId, match.id),
        eq(submissions.userId, params.userId),
        eq(submissions.roundIndex, params.roundIndex),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    return {
      duplicate: true,
      isCorrect: existing[0].isCorrect,
      pointsAwarded: existing[0].pointsAwarded,
      correctValue: pair.answerKey.correctValue,
    };
  }

  const clampedMs = Math.max(50, Math.min(180000, Math.round(params.responseMs || 1000)));
  const isTimeout = params.submittedAnswer === '__TIMEOUT__';
  const check = isTimeout
    ? { isCorrect: false, canonicalExpected: pair.answerKey.correctValue }
    : validateAnswer(pair, params.submittedAnswer);

  const game = getGameBySlug(match.gameSlug);
  const pointsAwarded = check.isCorrect ? game?.scoringConfig.correct ?? 100 : 0;

  await db.insert(submissions).values({
    matchId: match.id,
    userId: params.userId,
    roundIndex: params.roundIndex,
    questionId: pair.publicQuestion.id,
    submittedAnswer: params.submittedAnswer.slice(0, 120),
    isCorrect: check.isCorrect,
    responseMs: clampedMs,
    pointsAwarded,
  });

  // Update live matchPlayer tally
  const allSubs = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.matchId, match.id), eq(submissions.userId, params.userId)));

  let correctCount = 0;
  let wrongCount = 0;
  let timeoutCount = 0;
  let streak = 0;
  let maxStreak = 0;
  const times: number[] = [];

  allSubs
    .sort((a, b) => a.roundIndex - b.roundIndex)
    .forEach((s) => {
      if (s.submittedAnswer === '__TIMEOUT__') {
        timeoutCount++;
        streak = 0;
      } else if (s.isCorrect) {
        correctCount++;
        streak++;
        maxStreak = Math.max(maxStreak, streak);
      } else {
        wrongCount++;
        streak = 0;
      }
      times.push(s.responseMs);
    });

  const cfg = game?.scoringConfig ?? {
    correct: 100,
    wrong: 0,
    timeout: 0,
    completionBonus: 50,
    maxAccuracyBonus: 50,
    maxStreakBonus: 30,
  };

  const breakdown = computeScoreBreakdown({
    config: cfg,
    correctCount,
    wrongCount,
    timeoutCount,
    totalRounds: match.totalRounds,
    maxStreak,
    responseTimesMs: times,
    completed: allSubs.length >= match.totalRounds,
  });

  await db
    .update(matchPlayers)
    .set({
      score: breakdown.totalScore,
      correctCount,
      wrongCount,
      timeoutCount,
      avgResponseMs: breakdown.avgResponseMs,
      accuracyPct: breakdown.accuracyPct,
      streakMax: maxStreak,
      status: allSubs.length >= match.totalRounds ? 'COMPLETED' : 'PLAYING',
    })
    .where(eq(matchPlayers.id, player.id));

  return {
    duplicate: false,
    isCorrect: check.isCorrect,
    pointsAwarded,
    correctValue: check.canonicalExpected,
    breakdown,
    answeredCount: allSubs.length,
    totalRounds: match.totalRounds,
  };
}

export async function finalizeMatch(matchId: string, forcedWinnerUserId?: string | null) {
  const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!match) throw new Error('Match not found');
  if (match.finalized) {
    const players = await db.select().from(matchPlayers).where(eq(matchPlayers.matchId, matchId));
    return { match, players };
  }

  const players = await db.select().from(matchPlayers).where(eq(matchPlayers.matchId, matchId));
  const game = getGameBySlug(match.gameSlug);
  const cfg = game?.scoringConfig ?? {
    correct: 100,
    wrong: 0,
    timeout: 0,
    completionBonus: 50,
    maxAccuracyBonus: 50,
    maxStreakBonus: 30,
  };

  // Determine winner strictly from server-side scores / forfeit
  let winnerId: string | null = forcedWinnerUserId ?? null;
  if (!winnerId && players.length >= 2) {
    const sorted = [...players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.avgResponseMs - b.avgResponseMs;
    });
    if (sorted[0].score > sorted[1].score || sorted[0].avgResponseMs < sorted[1].avgResponseMs) {
      winnerId = sorted[0].userId;
    }
  } else if (!winnerId && players.length === 1) {
    winnerId = players[0].userId;
  }

  // Update DB finalized flag atomically first
  await db
    .update(matches)
    .set({
      status: 'COMPLETED',
      winnerId,
      finalized: true,
      endedAt: new Date(),
    })
    .where(eq(matches.id, matchId));

  // Award Elo (ranked 1v1 only between humans), XP, coins, daily progress
  const humanPlayers = players.filter((p) => !p.isBot && p.userId);
  for (const p of humanPlayers) {
    const uid = p.userId!;
    const won = Boolean(winnerId && winnerId === uid);
    const draw = players.length >= 2 && !winnerId;
    let ratingDelta = 0;
    let ratingAfter = p.ratingBefore;

    if (match.isRanked && players.length >= 2) {
      const opp = players.find((other) => other.id !== p.id);
      const oppElo = opp?.ratingBefore ?? 1200;
      const outcome: 1 | 0.5 | 0 = won ? 1 : draw ? 0.5 : 0;
      const eloRes = calculateEloDelta(p.ratingBefore, oppElo, outcome, 32);
      ratingDelta = eloRes.delta;
      ratingAfter = eloRes.newElo;

      const [existingRating] = await db
        .select()
        .from(ratings)
        .where(and(eq(ratings.userId, uid), eq(ratings.gameSlug, 'global')))
        .limit(1);

      if (existingRating) {
        await db
          .update(ratings)
          .set({
            elo: ratingAfter,
            peakElo: Math.max(existingRating.peakElo, ratingAfter),
            gamesPlayed: existingRating.gamesPlayed + 1,
            wins: existingRating.wins + (won ? 1 : 0),
            losses: existingRating.losses + (!won && !draw ? 1 : 0),
            draws: existingRating.draws + (draw ? 1 : 0),
            updatedAt: new Date(),
          })
          .where(eq(ratings.id, existingRating.id));
      } else {
        await db.insert(ratings).values({
          userId: uid,
          gameSlug: 'global',
          elo: ratingAfter,
          peakElo: ratingAfter,
          gamesPlayed: 1,
          wins: won ? 1 : 0,
          losses: !won && !draw ? 1 : 0,
          draws: draw ? 1 : 0,
        });
      }
    }

    const breakdown = computeScoreBreakdown({
      config: cfg,
      correctCount: p.correctCount,
      wrongCount: p.wrongCount,
      timeoutCount: p.timeoutCount,
      totalRounds: match.totalRounds,
      maxStreak: p.streakMax,
      responseTimesMs: p.avgResponseMs ? [p.avgResponseMs] : [],
      completed: true,
      won,
    });

    await db
      .update(matchPlayers)
      .set({
        score: breakdown.totalScore,
        ratingAfter,
        ratingDelta,
        xpEarned: breakdown.xpEarned,
        coinsEarned: breakdown.coinsEarned,
        status: p.status === 'FORFEIT' ? 'FORFEIT' : 'COMPLETED',
      })
      .where(eq(matchPlayers.id, p.id));

    await awardPostMatchProgression({
      userId: uid,
      xpEarned: breakdown.xpEarned,
      coinsEarned: breakdown.coinsEarned,
      correctCount: p.correctCount,
      answeredCount: p.correctCount + p.wrongCount + p.timeoutCount,
      avgResponseMs: p.avgResponseMs,
      accuracyPct: p.accuracyPct,
      won,
      reason: `Completed ${game?.name ?? match.gameSlug} (${match.mode})`,
      matchId: match.id,
    });

    // Mark daily challenge progress if daily mode
    if (match.mode === 'daily') {
      const todayKey = getTodayIstDateKey();
      const [dc] = await db
        .select()
        .from(dailyChallenges)
        .where(eq(dailyChallenges.dateKey, todayKey))
        .limit(1);
      await db
        .insert(userDailyProgress)
        .values({
          userId: uid,
          dateKey: todayKey,
          completed: true,
          score: breakdown.totalScore,
          completedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userDailyProgress.userId, userDailyProgress.dateKey],
          set: {
            completed: true,
            score: breakdown.totalScore,
            completedAt: new Date(),
          },
        });
      if (dc && breakdown.totalScore >= dc.targetScore) {
        await awardPostMatchProgression({
          userId: uid,
          xpEarned: dc.bonusXp,
          coinsEarned: dc.bonusCoins,
          correctCount: 0,
          answeredCount: 0,
          avgResponseMs: 0,
          accuracyPct: 0,
          won: false,
          reason: `Daily Challenge bonus (${todayKey})`,
          matchId: match.id,
        });
      }
    }
  }

  const [updatedMatch] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  const updatedPlayers = await db.select().from(matchPlayers).where(eq(matchPlayers.matchId, matchId));
  return { match: updatedMatch, players: updatedPlayers };
}
