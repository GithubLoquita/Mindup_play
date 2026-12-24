import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('USER'), // USER | ANALYST | MODERATOR | GAME_MANAGER | SUPER_ADMIN
    isGuest: boolean('is_guest').notNull().default(false),
    isBanned: boolean('is_banned').notNull().default(false),
    subscriptionTier: text('subscription_tier').notNull().default('FREE'), // FREE | PLUS | PRO
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('users_email_idx').on(t.email)],
);

export const profiles = pgTable('profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  bio: text('bio').notNull().default('Training daily on MINDUP.'),
  avatarUrl: text('avatar_url').notNull().default(''),
  frameStyle: text('frame_style').notNull().default('standard'), // standard | violet | cobalt | lime
  country: text('country').notNull().default('IN'),
  preferredLanguage: text('preferred_language').notNull().default('en'), // en | bn | hi
  theme: text('theme').notNull().default('dark'), // light | dark
  privacyShowProfile: boolean('privacy_show_profile').notNull().default(true),
  privacyAllowChallenges: boolean('privacy_allow_challenges').notNull().default(true),
  dailyStreak: integer('daily_streak').notNull().default(0),
  bestStreak: integer('best_streak').notNull().default(0),
  lastPlayedDate: text('last_played_date'),
  streakProtections: integer('streak_protections').notNull().default(1),
  xp: integer('xp').notNull().default(0),
  level: integer('level').notNull().default(1),
  totalMatches: integer('total_matches').notNull().default(0),
  totalWins: integer('total_wins').notNull().default(0),
  totalCorrect: integer('total_correct').notNull().default(0),
  totalAnswered: integer('total_answered').notNull().default(0),
  avgResponseMs: integer('avg_response_ms').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authAccounts = pgTable(
  'auth_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // email | google | guest
    providerAccountId: text('provider_account_id').notNull(),
    passwordHash: text('password_hash'),
    salt: text('salt'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('auth_provider_unique_idx').on(t.provider, t.providerAccountId)],
);

export const games = pgTable('games', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // arithmetic | memory | logic | reflex | strategy
  tagline: text('tagline').notNull(),
  description: text('description').notNull(),
  rules: jsonb('rules').$type<string[]>().notNull(),
  supportedModes: jsonb('supported_modes').$type<string[]>().notNull(),
  defaultRounds: integer('default_rounds').notNull().default(10),
  defaultDurationSec: integer('default_duration_sec').notNull().default(60),
  scoringConfig: jsonb('scoring_config')
    .$type<{
      correct: number;
      wrong: number;
      timeout: number;
      completionBonus: number;
      maxAccuracyBonus: number;
      maxStreakBonus: number;
    }>()
    .notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const ratings = pgTable(
  'ratings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gameSlug: text('game_slug').notNull(), // 'global' or specific game slug
    elo: integer('elo').notNull().default(1200),
    peakElo: integer('peak_elo').notNull().default(1200),
    gamesPlayed: integer('games_played').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    losses: integer('losses').notNull().default(0),
    draws: integer('draws').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('ratings_user_game_idx').on(t.userId, t.gameSlug),
    index('ratings_game_elo_idx').on(t.gameSlug, t.elo),
  ],
);

export const matches = pgTable(
  'matches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    gameSlug: text('game_slug').notNull(),
    mode: text('mode').notNull(), // solo | ranked_1v1 | private_1v1 | sparring | daily | tournament
    difficulty: text('difficulty').notNull(), // easy | medium | hard | expert
    status: text('status').notNull().default('WAITING'), // WAITING | READY | ACTIVE | PAUSED | COMPLETED | CANCELLED
    seed: text('seed').notNull(),
    inviteCode: text('invite_code').unique(),
    totalRounds: integer('total_rounds').notNull().default(10),
    durationSec: integer('duration_sec').notNull().default(60),
    isRanked: boolean('is_ranked').notNull().default(false),
    winnerId: uuid('winner_id'),
    finalized: boolean('finalized').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('matches_status_idx').on(t.status), index('matches_game_idx').on(t.gameSlug)],
);

export const matchPlayers = pgTable(
  'match_players',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    isBot: boolean('is_bot').notNull().default(false),
    botName: text('bot_name'),
    score: integer('score').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    wrongCount: integer('wrong_count').notNull().default(0),
    timeoutCount: integer('timeout_count').notNull().default(0),
    avgResponseMs: integer('avg_response_ms').notNull().default(0),
    accuracyPct: real('accuracy_pct').notNull().default(0),
    streakMax: integer('streak_max').notNull().default(0),
    ratingBefore: integer('rating_before').notNull().default(1200),
    ratingAfter: integer('rating_after').notNull().default(1200),
    ratingDelta: integer('rating_delta').notNull().default(0),
    xpEarned: integer('xp_earned').notNull().default(0),
    coinsEarned: integer('coins_earned').notNull().default(0),
    status: text('status').notNull().default('JOINED'), // JOINED | READY | PLAYING | COMPLETED | FORFEIT | DISCONNECTED
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('match_players_match_idx').on(t.matchId), index('match_players_user_idx').on(t.userId)],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roundIndex: integer('round_index').notNull(),
    questionId: text('question_id').notNull(),
    submittedAnswer: text('submitted_answer').notNull(),
    isCorrect: boolean('is_correct').notNull(),
    responseMs: integer('response_ms').notNull(),
    pointsAwarded: integer('points_awarded').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('submissions_unique_round_idx').on(t.matchId, t.userId, t.roundIndex)],
);

export const dailyChallenges = pgTable('daily_challenges', {
  id: uuid('id').defaultRandom().primaryKey(),
  dateKey: text('date_key').notNull().unique(), // YYYY-MM-DD (IST)
  gameSlug: text('game_slug').notNull(),
  difficulty: text('difficulty').notNull(),
  seed: text('seed').notNull(),
  targetScore: integer('target_score').notNull().default(800),
  bonusXp: integer('bonus_xp').notNull().default(200),
  bonusCoins: integer('bonus_coins').notNull().default(100),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userDailyProgress = pgTable(
  'user_daily_progress',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    completed: boolean('completed').notNull().default(false),
    score: integer('score').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('user_daily_unique_idx').on(t.userId, t.dateKey)],
);

export const friendships = pgTable(
  'friendships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: uuid('addressee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED | DECLINED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('friendships_pair_idx').on(t.requesterId, t.addresseeId)],
);

export const tournaments = pgTable('tournaments', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  gameSlug: text('game_slug').notNull(),
  difficulty: text('difficulty').notNull(),
  status: text('status').notNull().default('UPCOMING'), // UPCOMING | LIVE | COMPLETED
  maxPlayers: integer('max_players').notNull().default(32),
  prizePoolXp: integer('prize_pool_xp').notNull().default(2500),
  prizePoolCoins: integer('prize_pool_coins').notNull().default(1500),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tournamentEntries = pgTable(
  'tournament_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tournamentId: uuid('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seed: integer('seed').notNull().default(1),
    rank: integer('rank'),
    score: integer('score').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    status: text('status').notNull().default('REGISTERED'), // REGISTERED | ACTIVE | ELIMINATED | WINNER
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('tournament_entry_unique_idx').on(t.tournamentId, t.userId)],
);

export const achievements = pgTable('achievements', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  xpReward: integer('xp_reward').notNull().default(100),
  coinReward: integer('coin_reward').notNull().default(50),
  thresholdType: text('threshold_type').notNull(),
  thresholdValue: integer('threshold_value').notNull(),
});

export const userAchievements = pgTable(
  'user_achievements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    achievementCode: text('achievement_code').notNull(),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_achievement_unique_idx').on(t.userId, t.achievementCode)],
);

export const wallets = pgTable('wallets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  coins: integer('coins').notNull().default(250),
  lifetimeEarned: integer('lifetime_earned').notNull().default(250),
  lifetimeSpent: integer('lifetime_spent').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // CREDIT | DEBIT
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    referenceId: text('reference_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('transactions_user_idx').on(t.userId)],
);

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  plan: text('plan').notNull(), // FREE | PLUS | PRO
  status: text('status').notNull().default('ACTIVE'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  renewsAt: timestamp('renews_at', { withTimezone: true }),
  providerRef: text('provider_ref'),
});

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // match | friend | achievement | tournament | system
    title: text('title').notNull(),
    body: text('body').notNull(),
    read: boolean('read').notNull().default(false),
    actionUrl: text('action_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('notifications_user_idx').on(t.userId)],
);

export const reports = pgTable('reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  reporterId: uuid('reporter_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
  matchId: uuid('match_id').references(() => matches.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  details: text('details').notNull().default(''),
  status: text('status').notNull().default('OPEN'), // OPEN | REVIEWED | DISMISSED | ACTIONED
  reviewedBy: uuid('reviewed_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt)],
);
