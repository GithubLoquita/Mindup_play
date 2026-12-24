import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  achievements,
  dailyChallenges,
  games,
  profiles,
  ratings,
  tournaments,
  users,
  wallets,
} from '../db/schema.ts';
import { ACHIEVEMENT_CATALOG, GAME_CATALOG } from '../shared/catalog.ts';
import { getTodayIstDateKey } from '../shared/gameEngine.ts';

const SAMPLE_COMPETITORS = [
  { username: 'aarav_blitz', displayName: 'Aarav Kulkarni', elo: 1642, xp: 6420, level: 9, streak: 14, wins: 52, matches: 68, country: 'IN' },
  { username: 'diya_matrix', displayName: 'Diya Sengupta', elo: 1588, xp: 5810, level: 8, streak: 11, wins: 46, matches: 61, country: 'IN' },
  { username: 'kabir_prime', displayName: 'Kabir Verma', elo: 1534, xp: 4920, level: 8, streak: 9, wins: 39, matches: 55, country: 'IN' },
  { username: 'meera_logic', displayName: 'Meera Nair', elo: 1496, xp: 4410, level: 7, streak: 7, wins: 33, matches: 49, country: 'IN' },
  { username: 'rohan_nim', displayName: 'Rohan Deshmukh', elo: 1455, xp: 3890, level: 7, streak: 6, wins: 29, matches: 44, country: 'IN' },
  { username: 'ananya_iq', displayName: 'Ananya Chatterjee', elo: 1421, xp: 3320, level: 6, streak: 5, wins: 24, matches: 38, country: 'IN' },
  { username: 'vikram_snap', displayName: 'Vikram Iyer', elo: 1384, xp: 2950, level: 6, streak: 4, wins: 21, matches: 34, country: 'IN' },
  { username: 'ishita_dash', displayName: 'Ishita Banerjee', elo: 1348, xp: 2480, level: 5, streak: 3, wins: 18, matches: 29, country: 'IN' },
];

let seededOnce = false;

export async function seedDatabaseIfNeeded() {
  if (seededOnce) return;
  try {
    // 1. Seed all 12 games
    for (const g of GAME_CATALOG) {
      await db
        .insert(games)
        .values({
          slug: g.slug,
          name: g.name,
          category: g.category,
          tagline: g.tagline,
          description: g.description,
          rules: g.rules,
          supportedModes: g.supportedModes,
          defaultRounds: g.defaultRounds,
          defaultDurationSec: g.defaultDurationSec,
          scoringConfig: g.scoringConfig,
          active: true,
          sortOrder: g.sortOrder,
        })
        .onConflictDoNothing({ target: games.slug });
    }

    // 2. Seed achievements
    for (const a of ACHIEVEMENT_CATALOG) {
      await db
        .insert(achievements)
        .values(a)
        .onConflictDoNothing({ target: achievements.code });
    }

    // 3. Seed today's IST Daily Challenge
    const todayKey = getTodayIstDateKey();
    const dailyGames = ['quick-math', 'number-sequence', 'pattern-iq', 'number-clash', 'reflex-rush', 'cross-math'];
    const dayNum = Number(todayKey.replace(/-/g, ''));
    const chosenSlug = dailyGames[dayNum % dailyGames.length];
    await db
      .insert(dailyChallenges)
      .values({
        dateKey: todayKey,
        gameSlug: chosenSlug,
        difficulty: 'medium',
        seed: `daily-${todayKey}`,
        targetScore: 700,
        bonusXp: 220,
        bonusCoins: 110,
      })
      .onConflictDoNothing({ target: dailyChallenges.dateKey });

    // 4. Seed tournaments
    const now = Date.now();
    const seedTournaments = [
      {
        slug: 'all-india-quick-math-open',
        title: 'All-India Quick Math Open',
        description: 'Open free-entry knockout blitz across India testing pure arithmetic accuracy under 60-second clocks.',
        gameSlug: 'quick-math',
        difficulty: 'hard',
        status: 'LIVE',
        maxPlayers: 64,
        prizePoolXp: 4000,
        prizePoolCoins: 2500,
        startsAt: new Date(now - 3600 * 1000),
      },
      {
        slug: 'weekend-pattern-masters',
        title: 'Weekend Pattern Masters',
        description: 'High-signal 3×3 matrix deduction championship with Elo-based seeding and single-elimination brackets.',
        gameSlug: 'pattern-iq',
        difficulty: 'hard',
        status: 'UPCOMING',
        maxPlayers: 32,
        prizePoolXp: 3000,
        prizePoolCoins: 1800,
        startsAt: new Date(now + 24 * 3600 * 1000),
      },
      {
        slug: 'sunday-number-clash-cup',
        title: 'Sunday Number Clash Cup',
        description: 'Fast comparison duels deciding India’s quickest expression evaluators this season.',
        gameSlug: 'number-clash',
        difficulty: 'medium',
        status: 'UPCOMING',
        maxPlayers: 32,
        prizePoolXp: 2500,
        prizePoolCoins: 1500,
        startsAt: new Date(now + 72 * 3600 * 1000),
      },
    ];
    for (const t of seedTournaments) {
      await db
        .insert(tournaments)
        .values(t)
        .onConflictDoNothing({ target: tournaments.slug });
    }

    // 5. Seed ranked community benchmark profiles if leaderboard is empty
    const existingSample = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, 'aarav_blitz'))
      .limit(1);

    if (existingSample.length === 0) {
      for (const s of SAMPLE_COMPETITORS) {
        const uid = `seed_${s.username}`;
        const [u] = await db
          .insert(users)
          .values({
            uid,
            email: `${s.username}@demo.mindup.local`,
            username: s.username,
            displayName: s.displayName,
            role: 'USER',
            isGuest: false,
          })
          .onConflictDoNothing({ target: users.username })
          .returning();
        if (!u) continue;
        await db
          .insert(profiles)
          .values({
            userId: u.id,
            bio: `Competing in weekly ${s.username.includes('math') ? 'arithmetic' : 'logic'} brackets.`,
            country: s.country,
            dailyStreak: s.streak,
            bestStreak: s.streak + 3,
            xp: s.xp,
            level: s.level,
            totalMatches: s.matches,
            totalWins: s.wins,
            totalCorrect: s.matches * 8,
            totalAnswered: s.matches * 9,
            avgResponseMs: 1450 + Math.floor(Math.random() * 600),
          })
          .onConflictDoNothing();
        await db
          .insert(ratings)
          .values({
            userId: u.id,
            gameSlug: 'global',
            elo: s.elo,
            peakElo: s.elo + 28,
            gamesPlayed: s.matches,
            wins: s.wins,
            losses: Math.max(0, s.matches - s.wins),
            draws: 0,
          })
          .onConflictDoNothing();
        await db
          .insert(wallets)
          .values({
            userId: u.id,
            coins: 600 + s.wins * 15,
            lifetimeEarned: 1200 + s.wins * 20,
            lifetimeSpent: 0,
          })
          .onConflictDoNothing();
      }
    }

    seededOnce = true;
    console.log('MINDUP database seed verified.');
  } catch (err) {
    console.error('Database seed warning:', err);
  }
}
