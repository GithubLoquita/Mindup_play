import { getGameBySlug } from './catalog.ts';
import type {
  Difficulty,
  GeneratedQuestionPair,
  PatternCell,
  PrivateAnswerKey,
  ScoreBreakdown,
  ScoringConfig,
} from './types.ts';

/**
 * Deterministic seeded PRNG (Mulberry32) so multiplayer matches and daily
 * challenges generate identical question sets on the server without exposing answer keys.
 */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function shuffle<T>(rng: () => number, arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function buildNumericChoices(rng: () => number, correct: number, spread = 8): string[] {
  const set = new Set<number>([correct]);
  let attempts = 0;
  while (set.size < 4 && attempts < 40) {
    attempts++;
    const delta = randInt(rng, 1, Math.max(3, spread)) * (rng() < 0.5 ? -1 : 1);
    const candidate = correct + delta;
    if (candidate >= 0 || correct < 0) set.add(candidate);
  }
  return shuffle(rng, Array.from(set).map(String));
}

function diffLevel(d: Difficulty): number {
  switch (d) {
    case 'easy':
      return 1;
    case 'medium':
      return 2;
    case 'hard':
      return 3;
    case 'expert':
      return 4;
  }
}

/**
 * Safe arithmetic expression evaluator for Number Target (no eval / Function).
 * Supports +, -, *, /, parentheses, integers.
 */
export function safeEvaluateExpression(expr: string): number | null {
  const cleaned = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  if (!cleaned || !/^[0-9+\-*/().]+$/.test(cleaned)) return null;

  let pos = 0;
  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  function parseNumber(): number | null {
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (pos === start) return null;
    const val = Number(cleaned.slice(start, pos));
    return Number.isFinite(val) ? val : null;
  }

  function parseFactor(): number | null {
    if (peek() === '(') {
      consume();
      const val = parseExpr();
      if (val === null || consume() !== ')') return null;
      return val;
    }
    if (peek() === '-') {
      consume();
      const val = parseFactor();
      return val === null ? null : -val;
    }
    return parseNumber();
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (right === null) return null;
      if (op === '*') left *= right;
      else {
        if (Math.abs(right) < 1e-9) return null;
        left /= right;
      }
    }
    return left;
  }

  function parseExpr(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const result = parseExpr();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) return null;
  return result;
}

export function extractNumbersFromExpression(expr: string): number[] {
  const matches = expr.match(/\d+/g);
  return matches ? matches.map(Number) : [];
}

/**
 * Verify submitted Number Target expression uses only available tiles (each at most once)
 * and evaluates to the exact target.
 */
export function validateNumberTargetSubmission(
  expr: string,
  allowedNumbers: number[],
  target: number,
): boolean {
  const used = extractNumbersFromExpression(expr);
  if (used.length < 2) return false;
  const pool = [...allowedNumbers];
  for (const n of used) {
    const idx = pool.indexOf(n);
    if (idx === -1) return false;
    pool.splice(idx, 1);
  }
  const value = safeEvaluateExpression(expr);
  if (value === null) return false;
  return Math.abs(value - target) < 1e-6;
}

/**
 * Compute optimal Nim move for Strategy Arena (exact XOR Nim-sum solver).
 */
export function computeOptimalNimMove(
  piles: number[],
  maxTake: number,
): { pileIndex: number; take: number } {
  // For multi-pile Nim with capped take, compute Grundy value g(n) = n % (maxTake + 1)
  const mod = maxTake + 1;
  const nimSum = piles.reduce((acc, p) => acc ^ (p % mod), 0);

  if (nimSum !== 0) {
    for (let i = 0; i < piles.length; i++) {
      const g = piles[i] % mod;
      const desiredG = g ^ nimSum;
      if (desiredG < g) {
        const take = g - desiredG;
        if (take >= 1 && take <= maxTake && take <= piles[i]) {
          return { pileIndex: i, take };
        }
      }
    }
  }
  // Fallback: take 1 from the largest non-empty pile
  let maxIdx = 0;
  for (let i = 1; i < piles.length; i++) {
    if (piles[i] > piles[maxIdx]) maxIdx = i;
  }
  return { pileIndex: maxIdx, take: Math.min(1, Math.max(1, piles[maxIdx])) };
}

function genQuickMath(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const ops = lv === 1 ? ['+', '-'] : lv === 2 ? ['+', '-', '×'] : ['+', '-', '×', '÷'];
  const op = ops[randInt(rng, 0, ops.length - 1)];
  let a = 0;
  let b = 0;
  let ans = 0;

  if (op === '+') {
    const hi = lv === 1 ? 25 : lv === 2 ? 75 : lv === 3 ? 160 : 350;
    a = randInt(rng, lv * 5, hi);
    b = randInt(rng, lv * 4, hi);
    ans = a + b;
  } else if (op === '-') {
    const hi = lv === 1 ? 30 : lv === 2 ? 90 : lv === 3 ? 180 : 380;
    a = randInt(rng, lv * 8, hi);
    b = randInt(rng, 3, a);
    ans = a - b;
  } else if (op === '×') {
    const hiA = lv === 2 ? 12 : lv === 3 ? 19 : 29;
    const hiB = lv === 2 ? 12 : lv === 3 ? 15 : 19;
    a = randInt(rng, 3, hiA);
    b = randInt(rng, 3, hiB);
    ans = a * b;
  } else {
    const divisor = randInt(rng, 3, lv === 3 ? 14 : 21);
    const quotient = randInt(rng, 4, lv === 3 ? 18 : 28);
    a = divisor * quotient;
    b = divisor;
    ans = quotient;
  }

  const id = `qm-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'quick-math',
      roundIndex,
      kind: 'choice',
      prompt: `${a} ${op} ${b} = ?`,
      timeLimitMs: lv === 4 ? 7000 : lv === 3 ? 8500 : 10000,
      options: buildNumericChoices(rng, ans, Math.max(5, Math.round(Math.abs(ans) * 0.2))),
    },
    answerKey: {
      questionId: id,
      kind: 'choice',
      correctValue: String(ans),
      numericAnswer: ans,
    },
  };
}

function genCrossMath(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const maxN = lv === 1 ? 9 : lv === 2 ? 14 : lv === 3 ? 18 : 24;
  const tl = randInt(rng, 2, maxN);
  const tr = randInt(rng, 2, maxN);
  const bl = randInt(rng, 2, maxN);
  const br = randInt(rng, 2, maxN);

  const row1Op = '+';
  const row2Op = lv >= 2 && rng() < 0.45 ? '×' : '+';
  const col1Op = '+';
  const col2Op = lv >= 3 && rng() < 0.4 ? '×' : '+';

  const evalOp = (x: number, op: string, y: number) => (op === '×' ? x * y : x + y);
  const row1Result = evalOp(tl, row1Op, tr);
  const row2Result = evalOp(bl, row2Op, br);
  const col1Result = evalOp(tl, col1Op, bl);
  const col2Result = evalOp(tr, col2Op, br);

  const sol = [tl, tr, bl, br];
  const hideCount = lv === 1 ? 2 : lv === 2 ? 3 : 4;
  const hideIndices = shuffle(rng, [0, 1, 2, 3]).slice(0, hideCount);
  const given: (number | null)[] = sol.map((v, idx) => (hideIndices.includes(idx) ? null : v));

  const id = `cm-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'cross-math',
      roundIndex,
      kind: 'cross_math',
      prompt: 'Fill the missing cells to balance all 4 equations',
      hint: 'Positive whole numbers only',
      timeLimitMs: 35000,
      crossMath: {
        row1Op,
        row1Result,
        row2Op,
        row2Result,
        col1Op,
        col1Result,
        col2Op,
        col2Result,
        given,
      },
    },
    answerKey: {
      questionId: id,
      kind: 'cross_math',
      correctValue: sol.join(','),
      crossMathSolution: sol,
    },
  };
}

function genNumberSequence(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const rulePick = randInt(rng, 0, lv === 1 ? 1 : lv === 2 ? 2 : 3);
  let seq: number[] = [];
  let hint = '';

  if (rulePick === 0) {
    const start = randInt(rng, 2, 20);
    const step = randInt(rng, 3, 6 + lv * 3);
    seq = Array.from({ length: 5 }, (_, i) => start + i * step);
    hint = 'Look at consecutive differences';
  } else if (rulePick === 1) {
    const start = randInt(rng, 2, 5);
    const ratio = randInt(rng, 2, 3);
    seq = Array.from({ length: 5 }, (_, i) => start * Math.pow(ratio, i));
    hint = 'Constant multiplier pattern';
  } else if (rulePick === 2) {
    const a = randInt(rng, 1, 6);
    const b = randInt(rng, a + 1, a + 7);
    seq = [a, b];
    for (let i = 2; i < 5; i++) seq.push(seq[i - 1] + seq[i - 2]);
    hint = 'Each term builds on prior terms';
  } else {
    const offset = randInt(rng, 1, 8);
    seq = Array.from({ length: 5 }, (_, i) => (i + 2) * (i + 2) + offset);
    hint = 'Quadratic growth pattern';
  }

  const ans = seq[4];
  const visible = seq.slice(0, 4).join(' , ');
  const id = `ns-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'number-sequence',
      roundIndex,
      kind: 'choice',
      prompt: `${visible} , ?`,
      hint,
      timeLimitMs: 14000,
      options: buildNumericChoices(rng, ans, Math.max(6, Math.round(ans * 0.25))),
    },
    answerKey: {
      questionId: id,
      kind: 'choice',
      correctValue: String(ans),
      numericAnswer: ans,
    },
  };
}

function genNumberGrid(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const size = lv <= 2 ? 3 : 4; // 3x3 (9 cells) or 4x4 (16 cells)
  const total = size * size;
  const cells = shuffle(
    rng,
    Array.from({ length: total }, (_, i) => i + 1),
  );
  const targetOrder: 'asc' | 'desc' = lv === 4 && roundIndex === 1 ? 'desc' : 'asc';
  const expected =
    targetOrder === 'asc'
      ? Array.from({ length: total }, (_, i) => i + 1)
      : Array.from({ length: total }, (_, i) => total - i);

  const id = `ng-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'number-grid',
      roundIndex,
      kind: 'number_grid',
      prompt:
        targetOrder === 'asc'
          ? `Tap numbers in ascending order: 1 → ${total}`
          : `Tap numbers in descending order: ${total} → 1`,
      timeLimitMs: 35000,
      numberGrid: {
        size,
        cells,
        targetOrder,
      },
    },
    answerKey: {
      questionId: id,
      kind: 'number_grid',
      correctValue: expected.join(','),
    },
  };
}

function genMindSnap(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const pairs = lv === 1 ? 6 : lv === 2 ? 8 : 10;
  const cols = lv === 1 ? 4 : lv === 2 ? 4 : 5;
  const alphabet = ['Δ', 'Φ', 'Ω', 'Σ', 'Ψ', 'Λ', 'Θ', 'Π', 'Ξ', '✦', '◆', '⬢'];
  const picked = shuffle(rng, alphabet).slice(0, pairs);
  const symbols = shuffle(rng, [...picked, ...picked]);
  const id = `ms-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'mind-snap',
      roundIndex,
      kind: 'mind_snap',
      prompt: `Clear all ${pairs} matching pairs with minimal moves`,
      timeLimitMs: 75000,
      mindSnap: {
        pairs,
        symbols,
        cols,
      },
    },
    answerKey: {
      questionId: id,
      kind: 'mind_snap',
      correctValue: 'CLEARED',
    },
  };
}

function genPatternIQ(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const shapes: PatternCell['shape'][] = ['circle', 'square', 'triangle', 'diamond'];
  const colors: PatternCell['color'][] = ['#7C3AED', '#2563EB', '#84CC16', '#F59E0B'];
  const counts: PatternCell['count'][] = [1, 2, 3];
  const rotations: PatternCell['rotation'][] = [0, 45, 90];

  const rowShapes = shuffle(rng, shapes).slice(0, 3);
  const colColors = shuffle(rng, colors).slice(0, 3);
  const lv = diffLevel(difficulty);
  const useRot = lv >= 3;

  // Deterministic Latin progression: shape by row, color by col, count cyclic (r + c) % 3 + 1
  const cells: (PatternCell | null)[] = [];
  let targetCell!: PatternCell;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cell: PatternCell = {
        shape: rowShapes[(r + (lv >= 2 ? c : 0)) % 3],
        color: colColors[(c + (lv >= 4 ? r : 0)) % 3],
        count: counts[(r + c) % 3],
        rotation: useRot ? rotations[(r + c) % 3] : 0,
      };
      if (r === 2 && c === 2) {
        targetCell = cell;
        cells.push(null);
      } else {
        cells.push(cell);
      }
    }
  }

  const keyOf = (cell: PatternCell) => `${cell.shape}|${cell.color}|${cell.count}|${cell.rotation}`;
  const choices: PatternCell[] = [targetCell];
  const seen = new Set<string>([keyOf(targetCell)]);
  let attempts = 0;
  while (choices.length < 4 && attempts < 50) {
    attempts++;
    const distractor: PatternCell = {
      shape: shapes[randInt(rng, 0, shapes.length - 1)],
      color: colors[randInt(rng, 0, colors.length - 1)],
      count: counts[randInt(rng, 0, counts.length - 1)],
      rotation: useRot ? rotations[randInt(rng, 0, rotations.length - 1)] : 0,
    };
    const k = keyOf(distractor);
    if (!seen.has(k)) {
      seen.add(k);
      choices.push(distractor);
    }
  }

  const shuffledChoices = shuffle(rng, choices);
  const correctIdx = shuffledChoices.findIndex((c) => keyOf(c) === keyOf(targetCell));
  const id = `piq-${roundIndex}`;

  return {
    publicQuestion: {
      id,
      gameSlug: 'pattern-iq',
      roundIndex,
      kind: 'pattern_matrix',
      prompt: 'Choose the missing tile completing the 3×3 pattern matrix',
      timeLimitMs: 18000,
      patternMatrix: {
        cells,
        choices: shuffledChoices,
      },
      options: ['0', '1', '2', '3'],
    },
    answerKey: {
      questionId: id,
      kind: 'pattern_matrix',
      correctValue: String(correctIdx),
    },
  };
}

function genNumberTarget(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const count = lv <= 2 ? 4 : 5;
  const nums = Array.from({ length: count }, () => randInt(rng, 2, lv === 1 ? 9 : 12));
  const a = nums[0];
  const b = nums[1];
  const c = nums[2];
  let target = a + b + c;
  if (lv === 2) target = a * b + c;
  else if (lv === 3) target = (a + b) * c - nums[3];
  else if (lv === 4) target = a * b + c * nums[3];
  if (target <= 0) target = Math.abs(target) + a + b;

  const id = `nt-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'number-target',
      roundIndex,
      kind: 'number_target',
      prompt: `Reach exactly ${target} using the given tiles`,
      hint: 'Each tile may be used once (+, −, ×, ÷, parentheses)',
      timeLimitMs: 30000,
      numberTarget: {
        numbers: nums,
        target,
      },
    },
    answerKey: {
      questionId: id,
      kind: 'number_target',
      correctValue: String(target),
      targetValue: target,
    },
  };
}

function genReflexRush(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const palette = [
    { name: 'VIOLET', hex: '#7C3AED' },
    { name: 'BLUE', hex: '#2563EB' },
    { name: 'LIME', hex: '#65A30D' },
    { name: 'AMBER', hex: '#D97706' },
  ];
  const wordObj = palette[randInt(rng, 0, palette.length - 1)];
  const colorObj = palette[randInt(rng, 0, palette.length - 1)];
  const askInk = difficulty === 'easy' ? true : rng() < 0.65;
  const target = askInk ? colorObj.name : wordObj.name;
  const id = `rr-${roundIndex}`;

  return {
    publicQuestion: {
      id,
      gameSlug: 'reflex-rush',
      roundIndex,
      kind: 'reflex_rule',
      prompt: askInk ? 'Tap the INK COLOR of the word' : 'Tap the WORD MEANING shown',
      timeLimitMs: difficulty === 'expert' ? 3500 : 4800,
      reflexRule: {
        displayText: wordObj.name,
        displayColor: colorObj.hex,
        rulePrompt: askInk ? 'Match Ink Color' : 'Match Word Text',
        options: palette.map((p) => ({ label: p.name, value: p.name, colorHex: p.hex })),
      },
    },
    answerKey: {
      questionId: id,
      kind: 'reflex_rule',
      correctValue: target,
    },
  };
}

function genNumberClash(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const makeExpr = (): { expr: string; val: number } => {
    const mode = randInt(rng, 0, lv === 1 ? 1 : 2);
    if (mode === 0) {
      const a = randInt(rng, 6, 15 * lv + 10);
      const b = randInt(rng, 4, 12 * lv + 8);
      return { expr: `${a} + ${b}`, val: a + b };
    }
    if (mode === 1) {
      const a = randInt(rng, 18, 25 * lv + 15);
      const b = randInt(rng, 4, a - 2);
      return { expr: `${a} − ${b}`, val: a - b };
    }
    const a = randInt(rng, 3, 6 + lv * 2);
    const b = randInt(rng, 3, 5 + lv * 2);
    return { expr: `${a} × ${b}`, val: a * b };
  };

  const left = makeExpr();
  let right = makeExpr();
  // Occasionally force exact equality so '=' is meaningful
  if (rng() < 0.25) {
    const shift = randInt(rng, 2, 9);
    if (left.val > shift) {
      right = { expr: `${left.val - shift} + ${shift}`, val: left.val };
    }
  }
  const ans = left.val < right.val ? '<' : left.val > right.val ? '>' : '=';
  const id = `nc-${roundIndex}`;

  return {
    publicQuestion: {
      id,
      gameSlug: 'number-clash',
      roundIndex,
      kind: 'compare',
      prompt: 'Compare the two expressions',
      leftExpr: left.expr,
      rightExpr: right.expr,
      timeLimitMs: lv >= 3 ? 5500 : 7500,
      options: ['<', '=', '>'],
    },
    answerKey: {
      questionId: id,
      kind: 'compare',
      correctValue: ans,
    },
  };
}

function genLogicMaster(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const names = shuffle(rng, ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Ananya']);
  const [a, b, c, d] = names;
  const lv = diffLevel(difficulty);
  const template = (roundIndex + randInt(rng, 0, 2)) % 4;
  let prompt = '';
  let options: string[] = [];
  let correct = '';

  if (template === 0) {
    prompt = `${a} scored higher than ${b}. ${c} scored higher than ${a}. Who scored lowest among the three?`;
    options = shuffle(rng, [a, b, c, 'Cannot be determined']);
    correct = b;
  } else if (template === 1) {
    prompt = `Every sprinter in Team X is fast. ${a} is a sprinter in Team X. Which statement must be true?`;
    options = shuffle(rng, [
      `${a} is fast`,
      `Everyone who is fast is in Team X`,
      `${b} is slower than ${a}`,
      `${a} never loses`,
    ]);
    correct = `${a} is fast`;
  } else if (template === 2 && lv >= 2) {
    prompt = `In a row of 4 seats, ${a} sits immediately left of ${b}. ${d} is at the far right, and ${c} is not next to ${d}. Who sits in seat 2?`;
    options = shuffle(rng, [a, b, c, d]);
    correct = a;
  } else {
    prompt = `If it rains, the track closes. Today the track is open. What logically follows?`;
    options = shuffle(rng, [
      `It did not rain today`,
      `It will rain tomorrow`,
      `A race is guaranteed`,
      `Nothing can be concluded`,
    ]);
    correct = `It did not rain today`;
  }

  const id = `lm-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'logic-master',
      roundIndex,
      kind: 'choice',
      prompt,
      timeLimitMs: 18000,
      options,
    },
    answerKey: {
      questionId: id,
      kind: 'choice',
      correctValue: correct,
    },
  };
}

function genFlashNumbers(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const len = lv === 1 ? 4 : lv === 2 ? 5 : lv === 3 ? 6 : 7;
  const digits = Array.from({ length: len }, () => randInt(rng, 1, 9));
  const mode: 'exact' | 'reverse' | 'sum' =
    lv === 1 ? 'exact' : roundIndex % 3 === 1 ? 'sum' : roundIndex % 3 === 2 ? 'reverse' : 'exact';
  const displayMsPerDigit = lv === 1 ? 720 : lv === 2 ? 580 : lv === 3 ? 470 : 380;

  let correct = digits.join('');
  let prompt = 'Enter the exact flashed digit sequence';
  if (mode === 'reverse') {
    correct = [...digits].reverse().join('');
    prompt = 'Enter the flashed digits in REVERSE order';
  } else if (mode === 'sum') {
    correct = String(digits.reduce((s, d) => s + d, 0));
    prompt = 'Enter the SUM of all flashed digits';
  }

  const id = `fn-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'flash-numbers',
      roundIndex,
      kind: 'flash_numbers',
      prompt,
      timeLimitMs: 22000,
      flashNumbers: {
        digits,
        displayMsPerDigit,
        mode,
      },
    },
    answerKey: {
      questionId: id,
      kind: 'flash_numbers',
      correctValue: correct,
    },
  };
}

function genStrategyArena(rng: () => number, difficulty: Difficulty, roundIndex: number): GeneratedQuestionPair {
  const lv = diffLevel(difficulty);
  const piles = lv === 1 ? [3, 5] : lv === 2 ? [3, 5, 7] : [4, 6, 7];
  const maxTake = lv === 1 ? 2 : 3;
  // Slightly perturb from seed
  const varied = piles.map((p) => p + randInt(rng, 0, 1));
  const id = `sa-${roundIndex}`;
  return {
    publicQuestion: {
      id,
      gameSlug: 'strategy-arena',
      roundIndex,
      kind: 'nim_turn',
      prompt: `Take 1 to ${maxTake} tokens from any single pile. Taking the last token wins.`,
      timeLimitMs: 120000,
      nimGame: {
        piles: varied,
        maxTake,
        rule: 'normal',
      },
    },
    answerKey: {
      questionId: id,
      kind: 'nim_turn',
      correctValue: 'WON',
    },
  };
}

export function generateMatchQuestions(
  gameSlug: string,
  difficulty: Difficulty,
  seed: string,
  roundsOverride?: number,
): GeneratedQuestionPair[] {
  const game = getGameBySlug(gameSlug);
  const totalRounds = roundsOverride ?? game?.defaultRounds ?? 10;
  const rng = createRng(`${gameSlug}:${difficulty}:${seed}`);
  const out: GeneratedQuestionPair[] = [];

  for (let i = 0; i < totalRounds; i++) {
    switch (gameSlug) {
      case 'quick-math':
        out.push(genQuickMath(rng, difficulty, i));
        break;
      case 'cross-math':
        out.push(genCrossMath(rng, difficulty, i));
        break;
      case 'number-sequence':
        out.push(genNumberSequence(rng, difficulty, i));
        break;
      case 'number-grid':
        out.push(genNumberGrid(rng, difficulty, i));
        break;
      case 'mind-snap':
        out.push(genMindSnap(rng, difficulty, i));
        break;
      case 'pattern-iq':
        out.push(genPatternIQ(rng, difficulty, i));
        break;
      case 'number-target':
        out.push(genNumberTarget(rng, difficulty, i));
        break;
      case 'reflex-rush':
        out.push(genReflexRush(rng, difficulty, i));
        break;
      case 'number-clash':
        out.push(genNumberClash(rng, difficulty, i));
        break;
      case 'logic-master':
        out.push(genLogicMaster(rng, difficulty, i));
        break;
      case 'flash-numbers':
        out.push(genFlashNumbers(rng, difficulty, i));
        break;
      case 'strategy-arena':
        out.push(genStrategyArena(rng, difficulty, i));
        break;
      default:
        out.push(genQuickMath(rng, difficulty, i));
        break;
    }
  }
  return out;
}

export function validateAnswer(
  pair: GeneratedQuestionPair,
  submittedAnswer: string,
): { isCorrect: boolean; canonicalExpected: string } {
  const key: PrivateAnswerKey = pair.answerKey;
  const cleaned = submittedAnswer.trim();

  if (key.kind === 'number_target' && pair.publicQuestion.numberTarget) {
    const ok = validateNumberTargetSubmission(
      cleaned,
      pair.publicQuestion.numberTarget.numbers,
      pair.publicQuestion.numberTarget.target,
    );
    return { isCorrect: ok, canonicalExpected: `=${pair.publicQuestion.numberTarget.target}` };
  }

  if (key.kind === 'cross_math') {
    const normalized = cleaned.replace(/\s+/g, '');
    return { isCorrect: normalized === key.correctValue, canonicalExpected: key.correctValue };
  }

  if (key.kind === 'mind_snap') {
    return { isCorrect: cleaned === 'CLEARED', canonicalExpected: 'CLEARED' };
  }

  if (key.kind === 'nim_turn') {
    return { isCorrect: cleaned === 'WON', canonicalExpected: 'WON' };
  }

  return {
    isCorrect: cleaned.toLowerCase() === key.correctValue.toLowerCase(),
    canonicalExpected: key.correctValue,
  };
}

export function computeScoreBreakdown(params: {
  config: ScoringConfig;
  correctCount: number;
  wrongCount: number;
  timeoutCount: number;
  totalRounds: number;
  maxStreak: number;
  responseTimesMs: number[];
  completed: boolean;
  won?: boolean;
}): ScoreBreakdown {
  const { config, correctCount, wrongCount, timeoutCount, totalRounds, maxStreak, responseTimesMs, completed, won } =
    params;
  const answered = correctCount + wrongCount + timeoutCount;
  const basePoints = correctCount * config.correct;
  const accuracyPct = answered > 0 ? Math.round((correctCount / answered) * 1000) / 10 : 0;
  const completionBonus = completed && totalRounds > 0 ? config.completionBonus : 0;
  const accuracyBonus = Math.round((accuracyPct / 100) * config.maxAccuracyBonus);
  const streakBonus = Math.min(config.maxStreakBonus, maxStreak * 6);
  const totalScore = basePoints + completionBonus + accuracyBonus + streakBonus;
  const avgResponseMs =
    responseTimesMs.length > 0
      ? Math.round(responseTimesMs.reduce((a, b) => a + b, 0) / responseTimesMs.length)
      : 0;
  const xpEarned = Math.max(20, Math.round(totalScore * 0.14) + (won ? 60 : 0));
  const coinsEarned = Math.max(10, Math.round(totalScore * 0.05) + (won ? 35 : 0));

  return {
    basePoints,
    completionBonus,
    accuracyBonus,
    streakBonus,
    totalScore,
    accuracyPct,
    avgResponseMs,
    xpEarned,
    coinsEarned,
  };
}

/**
 * Standard Elo rating update (K = 32 for active players).
 */
export function calculateEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: 1 | 0.5 | 0,
  kFactor = 32,
): { newElo: number; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const delta = Math.round(kFactor * (outcome - expected));
  return {
    newElo: Math.max(400, playerElo + delta),
    delta,
  };
}

export function levelFromXp(xp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(xp / 100)) + 1);
}

export function xpForLevel(level: number): number {
  return (level - 1) * (level - 1) * 100;
}

export function getTodayIstDateKey(): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(now.getTime() + istOffsetMs);
  return istDate.toISOString().slice(0, 10);
}
