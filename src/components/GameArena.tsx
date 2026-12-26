import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  RotateCcw,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Socket } from 'socket.io-client';
import { apiFetch, getAuthToken } from '../lib/api.ts';
import { isSoundMuted, setSoundMuted, sfxCorrect, sfxTap, sfxVictory, sfxWrong } from '../lib/sound.ts';
import { getGameBySlug } from '../shared/catalog.ts';
import {
  computeOptimalNimMove,
  computeScoreBreakdown,
  safeEvaluateExpression,
  validateAnswer,
} from '../shared/gameEngine.ts';
import { recordLocalMatchCompletion } from '../shared/localPlayer.ts';
import type {
  AuthUserDTO,
  Difficulty,
  GeneratedQuestionPair,
  MatchMode,
  PublicQuestion,
} from '../shared/types.ts';
import { PatternCellSvg } from './BrandLogo.tsx';

export interface ActiveMatchContext {
  matchId: string;
  gameSlug: string;
  difficulty: Difficulty;
  mode: MatchMode;
  questions: PublicQuestion[];
  localPairs?: GeneratedQuestionPair[];
  isLocalOnly?: boolean;
  inviteCode?: string | null;
  livePlayers?: { userId: string; displayName: string; score: number; answered: number; ready: boolean }[];
  socket?: Socket | null;
  startAtMs?: number;
}

export interface CompletedResultSummary {
  gameSlug: string;
  difficulty: Difficulty;
  mode: MatchMode;
  score: number;
  correctCount: number;
  wrongCount: number;
  timeoutCount: number;
  accuracyPct: number;
  avgResponseMs: number;
  ratingDelta: number;
  xpEarned: number;
  coinsEarned: number;
  won: boolean;
  opponentName?: string;
  opponentScore?: number;
}

interface GameArenaProps {
  match: ActiveMatchContext;
  user: AuthUserDTO;
  onExit: () => void;
  onUserUpdated: (user: AuthUserDTO) => void;
  onReplay: (gameSlug: string, difficulty: Difficulty, mode: MatchMode) => void;
}

export function GameArena({ match, user, onExit, onUserUpdated, onReplay }: GameArenaProps) {
  const game = getGameBySlug(match.gameSlug);
  const isLiveMulti = match.mode === 'ranked_1v1' || match.mode === 'private_1v1';
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [timeoutCount, setTimeoutCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [feedback, setFeedback] = useState<{ ok: boolean; label: string } | null>(null);
  const [muted, setMuted] = useState(isSoundMuted());
  const [busy, setBusy] = useState(false);
  const [timeLeftMs, setTimeLeftMs] = useState(match.questions[0]?.timeLimitMs ?? 10000);
  const [countdown, setCountdown] = useState<number>(isLiveMulti && match.startAtMs ? Math.max(0, Math.ceil((match.startAtMs - Date.now()) / 1000)) : 0);
  const [livePlayers, setLivePlayers] = useState(match.livePlayers ?? []);
  const [result, setResult] = useState<CompletedResultSummary | null>(null);

  // Sparring bot score tracker (explicitly labeled as Practice Bot)
  const [botScore, setBotScore] = useState(0);

  // Per-game interactive states
  const [crossInputs, setCrossInputs] = useState<string[]>(['', '', '', '']);
  const [gridNextIdx, setGridNextIdx] = useState(0);
  const [gridWrongFlash, setGridWrongFlash] = useState<number | null>(null);
  const [snapFlipped, setSnapFlipped] = useState<number[]>([]);
  const [snapMatched, setSnapMatched] = useState<number[]>([]);
  const [snapMoves, setSnapMoves] = useState(0);
  const [targetExpr, setTargetExpr] = useState('');
  const [targetUsedIndices, setTargetUsedIndices] = useState<number[]>([]);
  const [flashPhase, setFlashPhase] = useState<'playing' | 'input'>('playing');
  const [flashShownIdx, setFlashShownIdx] = useState(-1);
  const [flashInput, setFlashInput] = useState('');
  const [nimPiles, setNimPiles] = useState<number[]>([]);
  const [nimTurn, setNimTurn] = useState<'player' | 'bot'>('player');
  const [nimSelectedPile, setNimSelectedPile] = useState<number>(0);

  const roundStartRef = useRef<number>(Date.now());
  const maxStreakRef = useRef<number>(0);
  const responseTimesRef = useRef<number[]>([]);
  const statsRef = useRef({ correct: 0, wrong: 0, timeout: 0 });
  const question = match.questions[roundIdx] ?? null;

  // Initialize game-specific round state
  useEffect(() => {
    if (!question) return;
    roundStartRef.current = Date.now();
    setTimeLeftMs(question.timeLimitMs);
    setFeedback(null);

    if (question.kind === 'cross_math' && question.crossMath) {
      setCrossInputs(question.crossMath.given.map((v) => (v === null ? '' : String(v))));
    }
    if (question.kind === 'number_grid') {
      setGridNextIdx(0);
      setGridWrongFlash(null);
    }
    if (question.kind === 'mind_snap') {
      setSnapFlipped([]);
      setSnapMatched([]);
      setSnapMoves(0);
    }
    if (question.kind === 'number_target') {
      setTargetExpr('');
      setTargetUsedIndices([]);
    }
    if (question.kind === 'flash_numbers' && question.flashNumbers) {
      setFlashPhase('playing');
      setFlashShownIdx(0);
      setFlashInput('');
    }
    if (question.kind === 'nim_turn' && question.nimGame) {
      setNimPiles([...question.nimGame.piles]);
      setNimTurn('player');
      setNimSelectedPile(0);
    }
  }, [roundIdx, question?.id]);

  // Countdown for synchronized 1v1 start
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  // Flash Numbers sequence playback
  useEffect(() => {
    if (!question || question.kind !== 'flash_numbers' || !question.flashNumbers || flashPhase !== 'playing' || countdown > 0) {
      return;
    }
    const { digits, displayMsPerDigit } = question.flashNumbers;
    if (flashShownIdx >= digits.length) {
      setFlashPhase('input');
      roundStartRef.current = Date.now();
      return;
    }
    const timer = setTimeout(() => {
      setFlashShownIdx((idx) => idx + 1);
    }, displayMsPerDigit);
    return () => clearTimeout(timer);
  }, [flashPhase, flashShownIdx, question, countdown]);

  // Live Socket.IO listeners for 1v1 matches
  useEffect(() => {
    const socket = match.socket;
    if (!socket || !isLiveMulti) return;

    const onScoreUpdate = (data: { matchId: string; players: typeof livePlayers }) => {
      if (data.matchId === match.matchId) setLivePlayers(data.players);
    };
    const onMatchEnd = (finalized: { match: { winnerId?: string | null }; players: Array<{ userId: string | null; score: number; correctCount: number; wrongCount: number; timeoutCount: number; accuracyPct: number; avgResponseMs: number; ratingDelta: number; xpEarned: number; coinsEarned: number }> }) => {
      const me = finalized.players.find((p) => p.userId === user.id);
      const opp = finalized.players.find((p) => p.userId !== user.id);
      if (me) {
        sfxVictory();
        setResult({
          gameSlug: match.gameSlug,
          difficulty: match.difficulty,
          mode: match.mode,
          score: me.score,
          correctCount: me.correctCount,
          wrongCount: me.wrongCount,
          timeoutCount: me.timeoutCount,
          accuracyPct: me.accuracyPct,
          avgResponseMs: me.avgResponseMs,
          ratingDelta: me.ratingDelta,
          xpEarned: me.xpEarned,
          coinsEarned: me.coinsEarned,
          won: finalized.match.winnerId === user.id,
          opponentName: livePlayers.find((lp) => lp.userId !== user.id)?.displayName || 'Opponent',
          opponentScore: opp?.score ?? 0,
        });
        apiFetch<{ user: AuthUserDTO }>('/users/me')
          .then((r) => onUserUpdated(r.user))
          .catch(() => {});
      }
    };

    socket.on('score:update', onScoreUpdate);
    socket.on('match:end', onMatchEnd);
    return () => {
      socket.off('score:update', onScoreUpdate);
      socket.off('match:end', onMatchEnd);
    };
  }, [match.socket, match.matchId, isLiveMulti, user.id]);

  // Round countdown timer
  useEffect(() => {
    if (!question || result || busy || countdown > 0 || (question.kind === 'flash_numbers' && flashPhase === 'playing')) {
      return;
    }
    const tick = setInterval(() => {
      setTimeLeftMs((prev) => {
        if (prev <= 100) {
          clearInterval(tick);
          void submitRoundAnswer('__TIMEOUT__');
          return 0;
        }
        return prev - 100;
      });
    }, 100);
    return () => clearInterval(tick);
  }, [question?.id, result, busy, countdown, flashPhase]);

  const finishCurrentMatch = async (sparringWon?: boolean) => {
    const won = sparringWon ?? true;
    const { correct: cCount, wrong: wCount, timeout: tCount } = statsRef.current;
    const avgMs =
      responseTimesRef.current.length > 0
        ? Math.round(responseTimesRef.current.reduce((a, b) => a + b, 0) / responseTimesRef.current.length)
        : 0;
    const useCloudAuth = Boolean(getAuthToken()) && !match.isLocalOnly;

    if (!useCloudAuth) {
      const config = game?.scoringConfig ?? {
        correct: 100,
        wrong: 0,
        timeout: 0,
        completionBonus: 50,
        maxAccuracyBonus: 50,
        maxStreakBonus: 50,
      };
      const localBreakdown = computeScoreBreakdown({
        config,
        correctCount: cCount,
        wrongCount: wCount,
        timeoutCount: tCount,
        totalRounds: match.questions.length,
        maxStreak: maxStreakRef.current,
        responseTimesMs: responseTimesRef.current,
        completed: true,
        won,
      });

      let serverBreakdown = localBreakdown;
      if (!match.isLocalOnly) {
        try {
          const res = await apiFetch<{
            players: Array<{
              score: number;
              accuracyPct: number;
              avgResponseMs: number;
              ratingDelta: number;
              xpEarned: number;
              coinsEarned: number;
            }>;
          }>(`/matches/${match.matchId}/finish`, {
            method: 'POST',
            body: JSON.stringify({
              sparringWon: won,
              correctCount: cCount,
              wrongCount: wCount,
              timeoutCount: tCount,
              maxStreak: maxStreakRef.current,
              avgResponseMs: avgMs || 1500,
            }),
          });
          const me = res.players?.[0];
          if (me) {
            serverBreakdown = {
              ...localBreakdown,
              totalScore: me.score,
              accuracyPct: me.accuracyPct,
              avgResponseMs: me.avgResponseMs,
              xpEarned: me.xpEarned,
              coinsEarned: me.coinsEarned,
            };
          }
        } catch {
          // Use local computed breakdown cleanly
        }
      }

      const ratingDelta = match.mode === 'sparring' ? (won ? 14 : -8) : 0;
      const updatedStore = recordLocalMatchCompletion({
        gameSlug: match.gameSlug,
        difficulty: match.difficulty,
        mode: match.mode,
        score: serverBreakdown.totalScore,
        correctCount: cCount,
        wrongCount: wCount,
        timeoutCount: tCount,
        accuracyPct: serverBreakdown.accuracyPct,
        avgResponseMs: serverBreakdown.avgResponseMs,
        xpEarned: serverBreakdown.xpEarned,
        coinsEarned: serverBreakdown.coinsEarned,
        won,
        ratingDelta,
      });
      onUserUpdated(updatedStore.user);
      sfxVictory();
      setResult({
        gameSlug: match.gameSlug,
        difficulty: match.difficulty,
        mode: match.mode,
        score: serverBreakdown.totalScore,
        correctCount: cCount,
        wrongCount: wCount,
        timeoutCount: tCount,
        accuracyPct: serverBreakdown.accuracyPct,
        avgResponseMs: serverBreakdown.avgResponseMs,
        ratingDelta,
        xpEarned: serverBreakdown.xpEarned,
        coinsEarned: serverBreakdown.coinsEarned,
        won,
        opponentName: match.mode === 'sparring' ? 'MINDUP Practice Bot' : undefined,
        opponentScore: match.mode === 'sparring' ? botScore : undefined,
      });
      return;
    }

    try {
      const res = await apiFetch<{
        match: { winnerId?: string | null };
        players: Array<{
          userId: string | null;
          isBot: boolean;
          score: number;
          correctCount: number;
          wrongCount: number;
          timeoutCount: number;
          accuracyPct: number;
          avgResponseMs: number;
          ratingDelta: number;
          xpEarned: number;
          coinsEarned: number;
        }>;
        user: AuthUserDTO;
      }>(`/matches/${match.matchId}/finish`, {
        method: 'POST',
        body: JSON.stringify({ sparringWon }),
      });
      const me = res.players.find((p) => p.userId === user.id) ?? res.players[0];
      if (res.user) onUserUpdated(res.user);
      sfxVictory();
      setResult({
        gameSlug: match.gameSlug,
        difficulty: match.difficulty,
        mode: match.mode,
        score: me?.score ?? score,
        correctCount: me?.correctCount ?? correctCount,
        wrongCount: me?.wrongCount ?? wrongCount,
        timeoutCount: me?.timeoutCount ?? timeoutCount,
        accuracyPct: me?.accuracyPct ?? 0,
        avgResponseMs: me?.avgResponseMs ?? 0,
        ratingDelta: me?.ratingDelta ?? 0,
        xpEarned: me?.xpEarned ?? 40,
        coinsEarned: me?.coinsEarned ?? 20,
        won,
        opponentName: match.mode === 'sparring' ? 'MINDUP Practice Bot' : undefined,
        opponentScore: match.mode === 'sparring' ? botScore : undefined,
      });
    } catch (err) {
      console.error('Finish error:', err);
    }
  };

  const submitRoundAnswer = async (answer: string) => {
    if (busy || !question || result) return;
    setBusy(true);
    const responseMs = Math.max(80, Date.now() - roundStartRef.current);
    responseTimesRef.current.push(responseMs);

    if (isLiveMulti && match.socket) {
      match.socket.emit('answer:submit', {
        matchId: match.matchId,
        roundIndex: roundIdx,
        answer,
        responseMs,
      });
      const waitHandler = (res: { matchId: string; roundIndex: number; isCorrect: boolean; pointsAwarded: number; correctValue: string }) => {
        if (res.matchId !== match.matchId || res.roundIndex !== roundIdx) return;
        match.socket?.off('answer:result', waitHandler);
        if (res.isCorrect) {
          sfxCorrect();
          statsRef.current.correct += 1;
          setCorrectCount((c) => c + 1);
          setStreak((s) => {
            const ns = s + 1;
            maxStreakRef.current = Math.max(maxStreakRef.current, ns);
            return ns;
          });
          setScore((sc) => sc + res.pointsAwarded);
          setFeedback({ ok: true, label: `+${res.pointsAwarded}` });
        } else {
          sfxWrong();
          setStreak(0);
          if (answer === '__TIMEOUT__') {
            statsRef.current.timeout += 1;
            setTimeoutCount((t) => t + 1);
          } else {
            statsRef.current.wrong += 1;
            setWrongCount((w) => w + 1);
          }
          setFeedback({ ok: false, label: answer === '__TIMEOUT__' ? 'Time up' : `Answer: ${res.correctValue}` });
        }
        setTimeout(() => {
          setBusy(false);
          if (roundIdx + 1 < match.questions.length) {
            setRoundIdx((r) => r + 1);
          }
        }, 550);
      };
      match.socket.on('answer:result', waitHandler);
      return;
    }

    try {
      let res: {
        isCorrect: boolean;
        pointsAwarded: number;
        correctValue: string;
        breakdown?: { totalScore: number };
      };

      if (match.isLocalOnly && match.localPairs?.[roundIdx]) {
        const checked = validateAnswer(match.localPairs[roundIdx], answer);
        const pts = checked.isCorrect ? (game?.scoringConfig.correct ?? 100) : 0;
        res = {
          isCorrect: checked.isCorrect,
          pointsAwarded: pts,
          correctValue: checked.canonicalExpected,
        };
      } else {
        try {
          res = await apiFetch<{
            isCorrect: boolean;
            pointsAwarded: number;
            correctValue: string;
            breakdown?: { totalScore: number };
          }>(`/matches/${match.matchId}/submit`, {
            method: 'POST',
            body: JSON.stringify({ roundIndex: roundIdx, answer, responseMs }),
          });
        } catch {
          if (match.localPairs?.[roundIdx]) {
            const checked = validateAnswer(match.localPairs[roundIdx], answer);
            const pts = checked.isCorrect ? (game?.scoringConfig.correct ?? 100) : 0;
            res = {
              isCorrect: checked.isCorrect,
              pointsAwarded: pts,
              correctValue: checked.canonicalExpected,
            };
          } else {
            throw new Error('Submission failed');
          }
        }
      }

      if (res.isCorrect) {
        sfxCorrect();
        statsRef.current.correct += 1;
        setCorrectCount((c) => c + 1);
        setStreak((s) => {
          const ns = s + 1;
          maxStreakRef.current = Math.max(maxStreakRef.current, ns);
          return ns;
        });
        setScore(res.breakdown?.totalScore ?? score + res.pointsAwarded);
        setFeedback({ ok: true, label: `+${res.pointsAwarded}` });
      } else {
        sfxWrong();
        setStreak(0);
        if (answer === '__TIMEOUT__') {
          statsRef.current.timeout += 1;
          setTimeoutCount((t) => t + 1);
        } else {
          statsRef.current.wrong += 1;
          setWrongCount((w) => w + 1);
        }
        setFeedback({
          ok: false,
          label: answer === '__TIMEOUT__' ? 'Time up' : `Expected ${res.correctValue}`,
        });
      }

      // Advance sparring bot estimate honestly as Practice Bot
      let nextBotScore = botScore;
      if (match.mode === 'sparring') {
        const botHit = Math.random() < (match.difficulty === 'easy' ? 0.55 : match.difficulty === 'medium' ? 0.72 : 0.84);
        if (botHit) {
          nextBotScore = botScore + (game?.scoringConfig.correct ?? 100);
          setBotScore(nextBotScore);
        }
      }

      const isLast = roundIdx + 1 >= match.questions.length;
      setTimeout(() => {
        setBusy(false);
        if (isLast) {
          const finalMyScore = res.breakdown?.totalScore ?? score + (res.isCorrect ? res.pointsAwarded : 0);
          const sparringWon =
            match.mode === 'sparring'
              ? question.kind === 'nim_turn'
                ? res.isCorrect
                : finalMyScore >= nextBotScore
              : true;
          void finishCurrentMatch(sparringWon);
        } else {
          setRoundIdx((r) => r + 1);
        }
      }, 650);
    } catch {
      setBusy(false);
    }
  };

  // Keyboard shortcuts for fast Quick Math / Number Clash play
  useEffect(() => {
    if (!question || result || busy || countdown > 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (question.kind === 'compare') {
        if (e.key === 'ArrowLeft' || e.key === '<') void submitRoundAnswer('<');
        if (e.key === 'ArrowDown' || e.key === '=') void submitRoundAnswer('=');
        if (e.key === 'ArrowRight' || e.key === '>') void submitRoundAnswer('>');
      } else if (question.kind === 'choice' && question.options) {
        const idx = ['1', '2', '3', '4'].indexOf(e.key);
        if (idx >= 0 && question.options[idx]) void submitRoundAnswer(question.options[idx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [question, result, busy, countdown, roundIdx]);

  // Number Grid tap handler
  const handleGridTap = (num: number) => {
    if (!question?.numberGrid || busy) return;
    const { cells, targetOrder } = question.numberGrid;
    const total = cells.length;
    const expected = targetOrder === 'asc' ? gridNextIdx + 1 : total - gridNextIdx;
    if (num === expected) {
      sfxTap();
      const next = gridNextIdx + 1;
      setGridNextIdx(next);
      if (next >= total) {
        const seq =
          targetOrder === 'asc'
            ? Array.from({ length: total }, (_, i) => i + 1)
            : Array.from({ length: total }, (_, i) => total - i);
        void submitRoundAnswer(seq.join(','));
      }
    } else {
      sfxWrong();
      setGridWrongFlash(num);
      setTimeout(() => setGridWrongFlash(null), 260);
    }
  };

  // Mind Snap flip handler
  const handleSnapFlip = (idx: number) => {
    if (!question?.mindSnap || busy) return;
    if (snapFlipped.includes(idx) || snapMatched.includes(idx) || snapFlipped.length >= 2) return;
    sfxTap();
    const nextFlipped = [...snapFlipped, idx];
    setSnapFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      setSnapMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (question.mindSnap.symbols[a] === question.mindSnap.symbols[b]) {
        const nextMatched = [...snapMatched, a, b];
        setSnapMatched(nextMatched);
        setSnapFlipped([]);
        sfxCorrect();
        if (nextMatched.length >= question.mindSnap.symbols.length) {
          void submitRoundAnswer('CLEARED');
        }
      } else {
        setTimeout(() => setSnapFlipped([]), 550);
      }
    }
  };

  // Strategy Arena (Nim takeaway) handler
  const handleNimTake = (pileIndex: number, take: number) => {
    if (!question?.nimGame || nimTurn !== 'player' || busy) return;
    if (pileIndex < 0 || pileIndex >= nimPiles.length) return;
    if (take < 1 || take > question.nimGame.maxTake || take > nimPiles[pileIndex]) return;

    sfxTap();
    const afterPlayer = [...nimPiles];
    afterPlayer[pileIndex] -= take;
    setNimPiles(afterPlayer);

    if (afterPlayer.every((p) => p === 0)) {
      void submitRoundAnswer('WON');
      return;
    }

    setNimTurn('bot');
    setTimeout(() => {
      const botMove = computeOptimalNimMove(afterPlayer, question.nimGame!.maxTake);
      const afterBot = [...afterPlayer];
      afterBot[botMove.pileIndex] = Math.max(0, afterBot[botMove.pileIndex] - botMove.take);
      setNimPiles(afterBot);
      if (afterBot.every((p) => p === 0)) {
        void submitRoundAnswer('LOST');
      } else {
        setNimTurn('player');
      }
    }, 600);
  };

  const liveExprVal = useMemo(() => {
    if (!targetExpr.trim()) return null;
    return safeEvaluateExpression(targetExpr);
  }, [targetExpr]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  // Result Summary Screen
  if (result) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-7 sm:p-9 text-center relative overflow-hidden"
      >
          <p className="text-xs font-bold text-[#65A30D] dark:text-[#B6F500] tracking-wide mb-2">
            {game?.name} · {result.difficulty.toUpperCase()} · {result.mode.replace('_', ' ')}
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white mb-2">
            {result.opponentName ? (result.won ? 'Victory' : 'Match Complete') : 'Drill Complete'}
          </h2>
          <motion.p
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }}
            className="font-display text-6xl font-extrabold tabular-nums text-[#65A30D] dark:text-[#B6F500] my-5"
          >
            {result.score.toLocaleString()}
            <span className="text-lg font-sans font-semibold text-slate-400 ml-2">pts</span>
          </motion.p>

          {result.opponentName && (
            <div className="inline-flex items-center gap-4 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm mb-6 tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-white">You: {result.score}</span>
              <span className="text-slate-400">vs</span>
              <span className="font-medium text-slate-600 dark:text-slate-300">
                {result.opponentName}: {result.opponentScore}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left my-6 pt-6 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Accuracy</div>
              <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {result.accuracyPct}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Avg Speed</div>
              <div className="font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {(result.avgResponseMs / 1000).toFixed(2)}s
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">XP Earned</div>
              <div className="font-mono text-xl font-semibold tabular-nums text-violet-600 dark:text-violet-400 mt-0.5">
                +{result.xpEarned}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Coins</div>
              <div className="font-mono text-xl font-semibold tabular-nums text-lime-600 dark:text-lime-400 mt-0.5">
                +{result.coinsEarned}
              </div>
            </div>
          </div>

          {result.ratingDelta !== 0 && (
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300 mb-6 tabular-nums">
              Elo change:{' '}
              <span className={result.ratingDelta > 0 ? 'text-lime-600 dark:text-lime-400 font-semibold' : 'text-red-500 font-semibold'}>
                {result.ratingDelta > 0 ? `+${result.ratingDelta}` : result.ratingDelta}
              </span>
            </p>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-4">
            <button
              type="button"
              onClick={() => onReplay(result.gameSlug, result.difficulty, result.mode === 'daily' ? 'solo' : result.mode)}
              className="mindup-btn-lime w-full sm:w-auto px-7 py-3 rounded-xl font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="mindup-key w-full sm:w-auto px-6 py-3 rounded-xl border border-slate-300 dark:border-[#2A3244] bg-white dark:bg-[#141923] text-slate-800 dark:text-slate-200 font-display font-bold text-sm whitespace-nowrap"
            >
              Back to Hub
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  if (!question) {
    return (
      <div className="max-w-xl mx-auto p-8 text-center">
        <p className="text-slate-500 mb-4">Waiting for match rounds...</p>
        <button onClick={onExit} className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm">
          Return
        </button>
      </div>
    );
  }

  const timePct = Math.max(0, Math.min(100, (timeLeftMs / question.timeLimitMs) * 100));

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      {/* Top Arena HUD */}
      <div className="flex items-center justify-between gap-4 mb-5">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Exit</span>
        </button>

        <div className="text-center">
          <div className="text-sm font-display font-bold text-slate-900 dark:text-white">
            {game?.name}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Round {roundIdx + 1} of {match.questions.length} · {match.difficulty}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          {isLiveMulti && match.socket && (
            <button
              type="button"
              onClick={() => match.socket?.emit('match:forfeit', { matchId: match.matchId })}
              className="p-2 rounded-lg text-red-500 hover:bg-red-500/10"
              aria-label="Forfeit match"
              title="Forfeit match"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Live score strip */}
      <div className="grid grid-cols-3 gap-4 mb-4 py-3.5 px-4 rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] text-sm">
        <div>
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Your Score</div>
          <motion.div
            key={score}
            initial={{ scale: 1.18 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.18 }}
            className="font-display font-extrabold text-xl tabular-nums text-slate-900 dark:text-white origin-left"
          >
            {score}
          </motion.div>
        </div>
        <div className="text-center">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Timer
          </div>
          <div className={`font-mono font-bold text-xl tabular-nums ${timePct < 25 ? 'text-red-500' : 'text-[#65A30D] dark:text-[#B6F500]'}`}>
            {(timeLeftMs / 1000).toFixed(1)}s
          </div>
        </div>
        <div className="text-right">
          {isLiveMulti ? (
            <>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                {livePlayers.find((p) => p.userId !== user.id)?.displayName || 'Opponent'}
              </div>
              <div className="font-display font-extrabold text-xl tabular-nums text-violet-600 dark:text-violet-400">
                {livePlayers.find((p) => p.userId !== user.id)?.score ?? 0}
              </div>
            </>
          ) : match.mode === 'sparring' ? (
            <>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Practice Bot</div>
              <div className="font-display font-extrabold text-xl tabular-nums text-violet-600 dark:text-violet-400">
                {botScore}
              </div>
            </>
          ) : (
            <>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Streak</div>
              <motion.div
                key={streak}
                initial={{ scale: streak > 0 ? 1.25 : 1 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 18 }}
                className="font-display font-extrabold text-xl tabular-nums text-[#65A30D] dark:text-[#B6F500] inline-flex items-center gap-1 justify-end"
              >
                <Zap className="w-4 h-4" />
                {streak}
              </motion.div>
            </>
          )}
        </div>
      </div>

      {/* Smooth scaleX timer bar */}
      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-[#1E2433] overflow-hidden mb-6">
        <motion.div
          className={`h-full origin-left ${timePct < 25 ? 'bg-red-500' : 'bg-[#B6F500]'}`}
          animate={{ scaleX: timePct / 100 }}
          transition={{ duration: 0.1, ease: 'linear' }}
        />
      </div>

      {/* Play surface with wrong-answer shake */}
      <motion.div
        animate={feedback && !feedback.ok ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }}
        transition={{ duration: 0.28 }}
        className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-[#232A38] p-6 sm:p-10 min-h-[380px] flex flex-col justify-center relative overflow-hidden"
      >
        {countdown > 0 ? (
          <div className="text-center py-12">
            <p className="text-sm font-semibold text-slate-500 dark:text-slate-400 mb-3">
              Both players ready — starting in
            </p>
            <motion.div
              key={countdown}
              initial={{ scale: 1.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 20 }}
              className="font-display text-8xl font-extrabold text-[#65A30D] dark:text-[#B6F500] tabular-nums"
            >
              {countdown}
            </motion.div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={question.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
            {question.kind !== 'choice' && (
              <p className="text-center text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                {question.prompt}
              </p>
            )}
            {question.hint && (
              <p className="text-center text-xs text-slate-400 dark:text-slate-500 mb-5">
                {question.hint}
              </p>
            )}

            {/* 1. Standard Choice (Quick Math / Number Sequence / Logic Master) */}
            {question.kind === 'choice' && (
              <div className="mt-2">
                {question.gameSlug !== 'logic-master' && (
                  <div className="text-center font-display text-5xl sm:text-6xl md:text-7xl font-extrabold text-slate-900 dark:text-white tracking-tight my-7 tabular-nums">
                    {question.prompt}
                  </div>
                )}
                {question.gameSlug === 'logic-master' && (
                  <div className="text-center font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 max-w-xl mx-auto my-6 leading-snug">
                    {question.prompt}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3.5 max-w-lg mx-auto mt-6">
                  {question.options?.map((opt, idx) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitRoundAnswer(opt)}
                      className="mindup-key py-5 px-4 rounded-2xl border border-slate-300 dark:border-[#2B3447] border-b-slate-400 dark:border-b-[#3A455E] bg-slate-50 dark:bg-[#1B2230] hover:border-[#B6F500] hover:bg-lime-50 dark:hover:bg-[#B6F500]/15 font-display font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white tabular-nums text-center"
                    >
                      <span className="text-xs font-mono font-semibold text-slate-400 mr-2">{idx + 1}</span>
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 2. Number Clash (<, =, >) */}
            {question.kind === 'compare' && (
              <div className="mt-2">
                <div className="grid grid-cols-3 items-center gap-3 max-w-xl mx-auto my-8">
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#1B2230] border border-slate-200 dark:border-[#2B3447] py-7 px-3 text-center font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {question.leftExpr}
                  </div>
                  <div className="text-center font-display text-4xl text-[#65A30D] dark:text-[#B6F500] font-extrabold">
                    ?
                  </div>
                  <div className="rounded-2xl bg-slate-50 dark:bg-[#1B2230] border border-slate-200 dark:border-[#2B3447] py-7 px-3 text-center font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {question.rightExpr}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3.5 max-w-sm mx-auto">
                  {(['<', '=', '>'] as const).map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitRoundAnswer(sym)}
                      className="mindup-key py-5 rounded-2xl border border-slate-300 dark:border-[#2B3447] border-b-slate-400 dark:border-b-[#3A455E] bg-slate-50 dark:bg-[#1B2230] hover:bg-[#B6F500] hover:text-[#090B10] hover:border-[#7EB000] font-display text-4xl font-extrabold text-slate-900 dark:text-white"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
                <p className="text-center text-xs text-slate-400 mt-4">Keyboard: ← (less) · ↓ (equal) · → (greater)</p>
              </div>
            )}

            {/* 3. Cross Math 2x2 */}
            {question.kind === 'cross_math' && question.crossMath && (
              <div className="max-w-sm mx-auto mt-4">
                <div className="grid grid-cols-5 gap-2 items-center text-center font-mono text-lg font-bold tabular-nums">
                  {[0, 1].map((idx) => (
                    <input
                      key={idx}
                      type="number"
                      value={crossInputs[idx]}
                      readOnly={question.crossMath!.given[idx] !== null}
                      onChange={(e) => {
                        const next = [...crossInputs];
                        next[idx] = e.target.value;
                        setCrossInputs(next);
                      }}
                      placeholder="?"
                      className={`h-14 w-full rounded-xl border text-center ${
                        question.crossMath!.given[idx] !== null
                          ? 'bg-slate-200/70 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          : 'bg-white dark:bg-slate-950 border-violet-500 text-slate-900 dark:text-white'
                      }`}
                    />
                  )).flatMap((el, i) =>
                    i === 0
                      ? [
                          el,
                          <span key="op1" className="text-slate-400">
                            {question.crossMath!.row1Op}
                          </span>,
                        ]
                      : [
                          el,
                          <span key="eq1" className="text-slate-400">
                            =
                          </span>,
                          <span key="res1" className="text-violet-600 dark:text-violet-400">
                            {question.crossMath!.row1Result}
                          </span>,
                        ],
                  )}
                  <span className="text-slate-400">{question.crossMath.col1Op}</span>
                  <span />
                  <span className="text-slate-400">{question.crossMath.col2Op}</span>
                  <span />
                  <span />

                  {[2, 3].map((idx) => (
                    <input
                      key={idx}
                      type="number"
                      value={crossInputs[idx]}
                      readOnly={question.crossMath!.given[idx] !== null}
                      onChange={(e) => {
                        const next = [...crossInputs];
                        next[idx] = e.target.value;
                        setCrossInputs(next);
                      }}
                      placeholder="?"
                      className={`h-14 w-full rounded-xl border text-center ${
                        question.crossMath!.given[idx] !== null
                          ? 'bg-slate-200/70 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          : 'bg-white dark:bg-slate-950 border-violet-500 text-slate-900 dark:text-white'
                      }`}
                    />
                  )).flatMap((el, i) =>
                    i === 0
                      ? [
                          el,
                          <span key="op2" className="text-slate-400">
                            {question.crossMath!.row2Op}
                          </span>,
                        ]
                      : [
                          el,
                          <span key="eq2" className="text-slate-400">
                            =
                          </span>,
                          <span key="res2" className="text-violet-600 dark:text-violet-400">
                            {question.crossMath!.row2Result}
                          </span>,
                        ],
                  )}
                  <span className="text-slate-400">=</span>
                  <span />
                  <span className="text-slate-400">=</span>
                  <span />
                  <span />
                  <span className="text-blue-600 dark:text-blue-400">{question.crossMath.col1Result}</span>
                  <span />
                  <span className="text-blue-600 dark:text-blue-400">{question.crossMath.col2Result}</span>
                  <span />
                  <span />
                </div>
                <button
                  type="button"
                  disabled={busy || crossInputs.some((v) => v.trim() === '')}
                  onClick={() => void submitRoundAnswer(crossInputs.map((v) => v.trim()).join(','))}
                  className="w-full mt-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
                >
                  Check Grid
                </button>
              </div>
            )}

            {/* 4. Number Grid (Schulte) */}
            {question.kind === 'number_grid' && question.numberGrid && (
              <div className="max-w-sm mx-auto mt-4">
                <p className="text-center text-sm font-semibold text-slate-700 dark:text-slate-300 mb-4 tabular-nums">
                  Next target:{' '}
                  <span className="font-mono text-xl text-violet-600 dark:text-violet-400">
                    {question.numberGrid.targetOrder === 'asc'
                      ? gridNextIdx + 1
                      : question.numberGrid.cells.length - gridNextIdx}
                  </span>
                </p>
                <div
                  className="grid gap-2.5"
                  style={{ gridTemplateColumns: `repeat(${question.numberGrid.size}, minmax(0, 1fr))` }}
                >
                  {question.numberGrid.cells.map((num) => {
                    const total = question.numberGrid!.cells.length;
                    const done =
                      question.numberGrid!.targetOrder === 'asc'
                        ? num <= gridNextIdx
                        : num > total - gridNextIdx;
                    const wrong = gridWrongFlash === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        disabled={done || busy}
                        onClick={() => handleGridTap(num)}
                        className={`h-16 rounded-xl font-mono text-2xl font-bold tabular-nums transition-all ${
                          done
                            ? 'bg-lime-500/15 text-lime-600 dark:text-lime-400 border border-lime-500/30 opacity-60'
                            : wrong
                              ? 'bg-red-500/20 border border-red-500 text-red-500 scale-95'
                              : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white hover:border-violet-600 active:scale-95'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 5. Mind Snap Memory Cards */}
            {question.kind === 'mind_snap' && question.mindSnap && (
              <div className="max-w-md mx-auto mt-4">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-3 tabular-nums">
                  <span>Pairs: {snapMatched.length / 2} / {question.mindSnap.pairs}</span>
                  <span>Moves: {snapMoves}</span>
                </div>
                <div
                  className="grid gap-2.5"
                  style={{ gridTemplateColumns: `repeat(${question.mindSnap.cols}, minmax(0, 1fr))` }}
                >
                  {question.mindSnap.symbols.map((sym, idx) => {
                    const isOpen = snapFlipped.includes(idx) || snapMatched.includes(idx);
                    const isMatch = snapMatched.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={isMatch || busy}
                        onClick={() => handleSnapFlip(idx)}
                        className={`h-16 sm:h-20 rounded-xl border text-2xl font-bold transition-all duration-150 ${
                          isMatch
                            ? 'bg-lime-500/15 border-lime-500/40 text-lime-600 dark:text-lime-400'
                            : isOpen
                              ? 'bg-violet-600 border-violet-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-transparent hover:border-violet-500'
                        }`}
                        aria-label={isOpen ? sym : 'Hidden memory tile'}
                      >
                        {isOpen ? sym : '·'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 6. Pattern IQ 3x3 SVG Matrix */}
            {question.kind === 'pattern_matrix' && question.patternMatrix && (
              <div className="max-w-md mx-auto mt-4">
                <div className="grid grid-cols-3 gap-2.5 mb-6">
                  {question.patternMatrix.cells.map((cell, i) => (
                    <div
                      key={i}
                      className="h-20 sm:h-24 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center"
                    >
                      {cell ? (
                        <PatternCellSvg cell={cell} size={58} />
                      ) : (
                        <span className="font-mono text-2xl font-bold text-violet-600 dark:text-violet-400">?</span>
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-center text-xs text-slate-500 mb-3">Select the missing tile</p>
                <div className="grid grid-cols-4 gap-2.5">
                  {question.patternMatrix.choices.map((choice, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitRoundAnswer(String(idx))}
                      className="h-20 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950/30 flex items-center justify-center transition-colors"
                    >
                      <PatternCellSvg cell={choice} size={52} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 7. Number Target Expression Builder */}
            {question.kind === 'number_target' && question.numberTarget && (
              <div className="max-w-md mx-auto mt-4">
                <div className="text-center mb-4">
                  <div className="text-xs text-slate-500">Target</div>
                  <div className="font-mono text-5xl font-bold text-violet-600 dark:text-violet-400 tabular-nums">
                    {question.numberTarget.target}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 mb-4 flex items-center justify-between font-mono text-xl tabular-nums min-h-[52px]">
                  <span className="text-slate-900 dark:text-white truncate">{targetExpr || 'Build expression...'}</span>
                  {liveExprVal !== null && (
                    <span className={Math.abs(liveExprVal - question.numberTarget.target) < 1e-6 ? 'text-lime-600 dark:text-lime-400 font-bold' : 'text-slate-400 text-sm'}>
                      = {Number.isInteger(liveExprVal) ? liveExprVal : liveExprVal.toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap justify-center gap-2 mb-3">
                  {question.numberTarget.numbers.map((num, idx) => (
                    <button
                      key={`${num}-${idx}`}
                      type="button"
                      disabled={targetUsedIndices.includes(idx)}
                      onClick={() => {
                        sfxTap();
                        setTargetExpr((prev) => `${prev}${num}`);
                        setTargetUsedIndices((prev) => [...prev, idx]);
                      }}
                      className="w-14 h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-30 font-mono text-xl font-bold text-slate-900 dark:text-white hover:border-violet-600"
                    >
                      {num}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-2 mb-4">
                  {['+', '-', '*', '/', '(', ')'].map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => {
                        sfxTap();
                        setTargetExpr((prev) => `${prev}${op}`);
                      }}
                      className="h-11 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-lg font-bold text-slate-800 dark:text-slate-200 hover:border-blue-500"
                    >
                      {op === '*' ? '×' : op === '/' ? '÷' : op}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTargetExpr('');
                      setTargetUsedIndices([]);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={busy || !targetExpr.trim()}
                    onClick={() => void submitRoundAnswer(targetExpr)}
                    className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-semibold text-sm"
                  >
                    Submit Expression
                  </button>
                </div>
              </div>
            )}

            {/* 8. Reflex Rush (Stroop Color Rule) */}
            {question.kind === 'reflex_rule' && question.reflexRule && (
              <div className="text-center mt-4">
                <div className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-3">
                  {question.reflexRule.rulePrompt}
                </div>
                <div
                  className="font-display text-6xl sm:text-7xl font-extrabold my-8 select-none"
                  style={{ color: question.reflexRule.displayColor }}
                >
                  {question.reflexRule.displayText}
                </div>
                <div className="grid grid-cols-2 gap-3 max-w-sm mx-auto">
                  {question.reflexRule.options.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitRoundAnswer(opt.value)}
                      className="py-4 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-violet-600 font-semibold text-sm text-slate-900 dark:text-white flex items-center justify-center gap-2"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: opt.colorHex }}
                      />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 9. Flash Numbers */}
            {question.kind === 'flash_numbers' && question.flashNumbers && (
              <div className="max-w-sm mx-auto text-center mt-4">
                {flashPhase === 'playing' ? (
                  <div className="py-10">
                    <div className="text-xs text-slate-400 mb-3 tabular-nums">
                      Digit {Math.min(flashShownIdx + 1, question.flashNumbers.digits.length)} of{' '}
                      {question.flashNumbers.digits.length}
                    </div>
                    <div className="font-mono text-8xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {question.flashNumbers.digits[flashShownIdx] ?? ''}
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (flashInput.trim()) void submitRoundAnswer(flashInput.trim());
                    }}
                    className="space-y-4 mt-4"
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      value={flashInput}
                      onChange={(e) => setFlashInput(e.target.value.replace(/[^0-9]/g, ''))}
                      placeholder={question.flashNumbers.mode === 'sum' ? 'Enter sum' : 'Enter digits'}
                      className="w-full py-3.5 px-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-violet-500 text-center font-mono text-3xl font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-600 tabular-nums"
                    />
                    <button
                      type="submit"
                      disabled={busy || !flashInput.trim()}
                      className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-semibold text-sm"
                    >
                      Submit Recall
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* 10. Strategy Arena (Nim Takeaway) */}
            {question.kind === 'nim_turn' && question.nimGame && (
              <div className="max-w-lg mx-auto mt-4 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-5">
                  {nimTurn === 'player' ? 'Your turn — choose a pile & take tokens' : 'Opponent is calculating...'}
                </p>
                <div className="flex items-end justify-center gap-6 mb-6 min-h-[140px]">
                  {nimPiles.map((count, pIdx) => (
                    <button
                      key={pIdx}
                      type="button"
                      disabled={count === 0 || nimTurn !== 'player'}
                      onClick={() => setNimSelectedPile(pIdx)}
                      className={`p-4 rounded-xl border transition-colors min-w-[82px] ${
                        nimSelectedPile === pIdx && count > 0
                          ? 'border-violet-600 bg-violet-500/10'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1.5 min-h-[84px] justify-end">
                        {Array.from({ length: count }).map((_, k) => (
                          <div key={k} className="w-10 h-2.5 rounded-full bg-blue-600 dark:bg-blue-500" />
                        ))}
                      </div>
                      <div className="font-mono text-xs font-semibold text-slate-500 mt-2 tabular-nums">
                        Pile {pIdx + 1}: {count}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-center gap-2.5">
                  {Array.from({ length: question.nimGame.maxTake }, (_, i) => i + 1).map((take) => (
                    <button
                      key={take}
                      type="button"
                      disabled={nimTurn !== 'player' || (nimPiles[nimSelectedPile] ?? 0) < take}
                      onClick={() => handleNimTake(nimSelectedPile, take)}
                      className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white font-semibold text-sm tabular-nums"
                    >
                      Take {take}
                    </button>
                  ))}
                </div>
              </div>
            )}

            </motion.div>
          </AnimatePresence>
        )}

        {/* Instant animated feedback toast */}
        <AnimatePresence>
          {feedback && (
            <motion.div
              key={`${roundIdx}-${feedback.label}`}
              initial={{ opacity: 0, y: 18, scale: 0.85 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 460, damping: 24 }}
              className="absolute inset-x-0 bottom-4 flex justify-center pointer-events-none"
            >
              <div
                className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-display font-extrabold shadow-xl ${
                  feedback.ok
                    ? 'bg-[#B6F500] text-[#090B10]'
                    : 'bg-red-600 text-white'
                }`}
              >
                {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                <span>{feedback.label}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
