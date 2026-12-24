export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type GameCategory = 'arithmetic' | 'memory' | 'logic' | 'reflex' | 'strategy';
export type MatchMode = 'solo' | 'ranked_1v1' | 'private_1v1' | 'sparring' | 'daily' | 'tournament';
export type MatchStatus = 'WAITING' | 'READY' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
export type UserRole = 'USER' | 'ANALYST' | 'MODERATOR' | 'GAME_MANAGER' | 'SUPER_ADMIN';
export type SubscriptionPlan = 'FREE' | 'PLUS' | 'PRO';
export type LanguageCode = 'en' | 'bn' | 'hi';

export interface ScoringConfig {
  correct: number;
  wrong: number;
  timeout: number;
  completionBonus: number;
  maxAccuracyBonus: number;
  maxStreakBonus: number;
}

export interface GameDefinition {
  slug: string;
  name: string;
  category: GameCategory;
  tagline: string;
  description: string;
  rules: string[];
  supportedModes: MatchMode[];
  defaultRounds: number;
  defaultDurationSec: number;
  scoringConfig: ScoringConfig;
  sortOrder: number;
}

export type QuestionKind =
  | 'choice'
  | 'numeric'
  | 'cross_math'
  | 'number_grid'
  | 'mind_snap'
  | 'pattern_matrix'
  | 'number_target'
  | 'reflex_rule'
  | 'compare'
  | 'flash_numbers'
  | 'nim_turn';

export interface PublicQuestion {
  id: string;
  gameSlug: string;
  roundIndex: number;
  kind: QuestionKind;
  prompt: string;
  hint?: string;
  timeLimitMs: number;
  // Choice / Numeric / Compare
  options?: string[];
  leftExpr?: string;
  rightExpr?: string;
  // Cross math 2x2
  crossMath?: {
    row1Op: string;
    row1Result: number;
    row2Op: string;
    row2Result: number;
    col1Op: string;
    col1Result: number;
    col2Op: string;
    col2Result: number;
    given: (number | null)[]; // length 4: [tl, tr, bl, br]
  };
  // Number grid (Schulte ordered tap)
  numberGrid?: {
    size: number;
    cells: number[];
    targetOrder: 'asc' | 'desc';
  };
  // Mind Snap memory matrix
  mindSnap?: {
    pairs: number;
    symbols: string[]; // shuffled board symbols
    cols: number;
  };
  // Pattern matrix 3x3 SVG descriptors
  patternMatrix?: {
    cells: (PatternCell | null)[]; // index 8 is null
    choices: PatternCell[];
  };
  // Number target
  numberTarget?: {
    numbers: number[];
    target: number;
  };
  // Reflex rule (Stroop / parity)
  reflexRule?: {
    displayText: string;
    displayColor: string;
    rulePrompt: string;
    options: { label: string; value: string; colorHex?: string }[];
  };
  // Flash numbers
  flashNumbers?: {
    digits: number[];
    displayMsPerDigit: number;
    mode: 'exact' | 'reverse' | 'sum';
  };
  // Strategy Arena (Nim takeaway)
  nimGame?: {
    piles: number[];
    maxTake: number;
    rule: 'normal';
  };
}

export interface PatternCell {
  shape: 'circle' | 'square' | 'triangle' | 'diamond';
  color: '#7C3AED' | '#2563EB' | '#84CC16' | '#F59E0B';
  count: 1 | 2 | 3;
  rotation: 0 | 45 | 90;
}

export interface PrivateAnswerKey {
  questionId: string;
  kind: QuestionKind;
  correctValue: string; // canonical string for exact validation
  numericAnswer?: number;
  crossMathSolution?: number[];
  targetValue?: number;
}

export interface GeneratedQuestionPair {
  publicQuestion: PublicQuestion;
  answerKey: PrivateAnswerKey;
}

export interface ScoreBreakdown {
  basePoints: number;
  completionBonus: number;
  accuracyBonus: number;
  streakBonus: number;
  totalScore: number;
  accuracyPct: number;
  avgResponseMs: number;
  xpEarned: number;
  coinsEarned: number;
}

export interface AuthUserDTO {
  id: string;
  uid: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  isGuest: boolean;
  subscriptionTier: SubscriptionPlan;
  profile: {
    bio: string;
    avatarUrl: string;
    frameStyle: string;
    country: string;
    preferredLanguage: LanguageCode;
    theme: 'light' | 'dark';
    privacyShowProfile: boolean;
    privacyAllowChallenges: boolean;
    dailyStreak: number;
    bestStreak: number;
    streakProtections: number;
    xp: number;
    level: number;
    totalMatches: number;
    totalWins: number;
    totalCorrect: number;
    totalAnswered: number;
    avgResponseMs: number;
  };
  globalElo: number;
  peakElo: number;
  coins: number;
}
