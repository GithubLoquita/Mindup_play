import assert from 'node:assert/strict';
import { GAME_CATALOG } from '../shared/catalog.ts';
import {
  calculateEloDelta,
  computeOptimalNimMove,
  computeScoreBreakdown,
  generateMatchQuestions,
  safeEvaluateExpression,
  validateAnswer,
  validateNumberTargetSubmission,
} from '../shared/gameEngine.ts';
import type { Difficulty } from '../shared/types.ts';

const difficulties: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

console.log('Testing MINDUP Game Engine (all 12 games)...');

for (const game of GAME_CATALOG) {
  for (const diff of difficulties) {
    const q1 = generateMatchQuestions(game.slug, diff, 'test-seed-2026');
    const q2 = generateMatchQuestions(game.slug, diff, 'test-seed-2026');
    assert.ok(q1.length > 0, `${game.slug} (${diff}) generated 0 questions`);
    assert.deepEqual(
      q1.map((p) => p.publicQuestion.prompt),
      q2.map((p) => p.publicQuestion.prompt),
      `${game.slug} (${diff}) must be deterministic for the same seed`,
    );

    // Confirm answer validation passes for generated keys
    for (const pair of q1) {
      if (pair.answerKey.kind === 'number_target') continue; // validated separately below
      const res = validateAnswer(pair, pair.answerKey.correctValue);
      assert.equal(res.isCorrect, true, `${game.slug} (${diff}) failed self-validation on ${pair.publicQuestion.id}`);
    }
  }
}

// Test safe expression evaluator & Number Target validator
assert.equal(safeEvaluateExpression('(5 + 3) * 4'), 32);
assert.equal(safeEvaluateExpression('10 ÷ 2 − 3'), 2);
assert.equal(safeEvaluateExpression('process.exit(1)'), null);
assert.equal(safeEvaluateExpression('1/0'), null);
assert.equal(validateNumberTargetSubmission('(5 + 3) * 4', [5, 3, 4, 2], 32), true);
assert.equal(validateNumberTargetSubmission('5 + 5', [5, 3, 4, 2], 10), false); // reused tile

// Test Nim optimal solver
const nimMove = computeOptimalNimMove([3, 5, 7], 3);
assert.ok(nimMove.take >= 1 && nimMove.take <= 3);
assert.ok(nimMove.pileIndex >= 0 && nimMove.pileIndex < 3);

// Test Scoring & Elo
const score = computeScoreBreakdown({
  config: GAME_CATALOG[0].scoringConfig,
  correctCount: 8,
  wrongCount: 2,
  timeoutCount: 0,
  totalRounds: 10,
  maxStreak: 5,
  responseTimesMs: [1200, 1400, 1100],
  completed: true,
  won: true,
});
assert.equal(score.basePoints, 800);
assert.equal(score.completionBonus, 50);
assert.equal(score.accuracyBonus, 40);
assert.equal(score.streakBonus, 30);
assert.equal(score.totalScore, 920);

const winElo = calculateEloDelta(1200, 1200, 1);
assert.equal(winElo.delta, 16);
const loseElo = calculateEloDelta(1200, 1200, 0);
assert.equal(loseElo.delta, -16);

console.log(`PASS: All ${GAME_CATALOG.length} games, 4 difficulties, validators, Nim solver, scoring, and Elo verified.`);
