import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { matchPlayers, matches, ratings, users } from '../db/schema.ts';
import { getGameBySlug } from '../shared/catalog.ts';
import type { Difficulty } from '../shared/types.ts';
import {
  createServerMatch,
  finalizeMatch,
  getOrGeneratePairs,
  recordSingleSubmission,
  stripAnswerKeys,
} from './matchService.ts';
import { resolveBearerToken } from './security.ts';

interface QueuedPlayer {
  socketId: string;
  userId: string;
  displayName: string;
  username: string;
  elo: number;
  gameSlug: string;
  difficulty: Difficulty;
  joinedAt: number;
}

interface LiveMatchState {
  matchId: string;
  gameSlug: string;
  difficulty: Difficulty;
  seed: string;
  totalRounds: number;
  players: Map<
    string,
    {
      socketId: string;
      userId: string;
      displayName: string;
      score: number;
      answered: number;
      ready: boolean;
      connected: boolean;
    }
  >;
  started: boolean;
  startAtMs?: number;
}

const queue: QueuedPlayer[] = [];
const liveRooms = new Map<string, LiveMatchState>();

export function attachMultiplayerServer(httpServer: HttpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    path: '/socket.io',
  });

  // Authenticate every socket connection
  io.use(async (socket, next) => {
    try {
      const token =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        (typeof socket.handshake.headers.authorization === 'string'
          ? socket.handshake.headers.authorization.replace(/^Bearer\s+/i, '')
          : '');
      if (!token) return next(new Error('Authentication required'));
      const ctx = await resolveBearerToken(token);
      if (!ctx || !ctx.userId) return next(new Error('Invalid session token'));
      socket.data.auth = ctx;
      const [u] = await db
        .select({ displayName: users.displayName, username: users.username })
        .from(users)
        .where(eq(users.id, ctx.userId))
        .limit(1);
      const [r] = await db
        .select({ elo: ratings.elo })
        .from(ratings)
        .where(and(eq(ratings.userId, ctx.userId), eq(ratings.gameSlug, 'global')))
        .limit(1);
      socket.data.displayName = u?.displayName ?? 'Player';
      socket.data.username = u?.username ?? 'player';
      socket.data.elo = r?.elo ?? 1200;
      next();
    } catch {
      next(new Error('Auth verification error'));
    }
  });

  const removeFromQueue = (socketId: string) => {
    const idx = queue.findIndex((q) => q.socketId === socketId);
    if (idx !== -1) queue.splice(idx, 1);
  };

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.auth.userId as string;
    const displayName = socket.data.displayName as string;
    const username = socket.data.username as string;
    const elo = socket.data.elo as number;

    socket.on(
      'queue:join',
      async (payload: { gameSlug?: string; difficulty?: Difficulty }) => {
        const gameSlug = payload?.gameSlug || 'quick-math';
        const difficulty: Difficulty =
          payload?.difficulty && ['easy', 'medium', 'hard', 'expert'].includes(payload.difficulty)
            ? payload.difficulty
            : 'medium';
        if (!getGameBySlug(gameSlug)) {
          socket.emit('error:event', { message: 'Invalid game selected.' });
          return;
        }
        removeFromQueue(socket.id);

        // Look for real opponent queued for same game & difficulty (closest Elo first)
        const candidates = queue
          .filter((q) => q.userId !== userId && q.gameSlug === gameSlug && q.difficulty === difficulty)
          .sort((a, b) => Math.abs(a.elo - elo) - Math.abs(b.elo - elo));

        if (candidates.length > 0) {
          const opp = candidates[0];
          removeFromQueue(opp.socketId);
          try {
            const { match, questions } = await createServerMatch({
              gameSlug,
              difficulty,
              mode: 'ranked_1v1',
              creatorUserId: opp.userId,
              isRanked: true,
            });
            await db.insert(matchPlayers).values({
              matchId: match.id,
              userId,
              isBot: false,
              ratingBefore: elo,
              ratingAfter: elo,
              ratingDelta: 0,
              status: 'JOINED',
            });

            const roomName = `match:${match.id}`;
            const state: LiveMatchState = {
              matchId: match.id,
              gameSlug,
              difficulty,
              seed: match.seed,
              totalRounds: match.totalRounds,
              players: new Map([
                [
                  opp.userId,
                  {
                    socketId: opp.socketId,
                    userId: opp.userId,
                    displayName: opp.displayName,
                    score: 0,
                    answered: 0,
                    ready: false,
                    connected: true,
                  },
                ],
                [
                  userId,
                  {
                    socketId: socket.id,
                    userId,
                    displayName,
                    score: 0,
                    answered: 0,
                    ready: false,
                    connected: true,
                  },
                ],
              ]),
              started: false,
            };
            liveRooms.set(match.id, state);

            socket.join(roomName);
            const oppSocket = io.sockets.sockets.get(opp.socketId);
            oppSocket?.join(roomName);

            const matchPayload = {
              matchId: match.id,
              gameSlug,
              difficulty,
              isRanked: true,
              players: Array.from(state.players.values()).map((p) => ({
                userId: p.userId,
                displayName: p.displayName,
                score: p.score,
                answered: p.answered,
                ready: p.ready,
              })),
              questions,
            };
            io.to(roomName).emit('queue:matched', matchPayload);
          } catch (err) {
            console.error('Failed to pair matched players:', err);
            socket.emit('error:event', { message: 'Could not start match.' });
          }
          return;
        }

        queue.push({
          socketId: socket.id,
          userId,
          displayName,
          username,
          elo,
          gameSlug,
          difficulty,
          joinedAt: Date.now(),
        });
        socket.emit('queue:waiting', { gameSlug, difficulty, position: queue.length });
      },
    );

    socket.on('queue:leave', () => {
      removeFromQueue(socket.id);
      socket.emit('queue:left');
    });

    socket.on(
      'room:create',
      async (payload: { gameSlug?: string; difficulty?: Difficulty }) => {
        const gameSlug = payload?.gameSlug || 'quick-math';
        const difficulty: Difficulty =
          payload?.difficulty && ['easy', 'medium', 'hard', 'expert'].includes(payload.difficulty)
            ? payload.difficulty
            : 'medium';
        try {
          const { match, questions } = await createServerMatch({
            gameSlug,
            difficulty,
            mode: 'private_1v1',
            creatorUserId: userId,
            isRanked: false,
            withInviteCode: true,
          });
          const roomName = `match:${match.id}`;
          socket.join(roomName);
          liveRooms.set(match.id, {
            matchId: match.id,
            gameSlug,
            difficulty,
            seed: match.seed,
            totalRounds: match.totalRounds,
            players: new Map([
              [
                userId,
                {
                  socketId: socket.id,
                  userId,
                  displayName,
                  score: 0,
                  answered: 0,
                  ready: false,
                  connected: true,
                },
              ],
            ]),
            started: false,
          });
          socket.emit('room:created', {
            matchId: match.id,
            inviteCode: match.inviteCode,
            gameSlug,
            difficulty,
            questions,
          });
        } catch (err) {
          console.error('room:create error', err);
          socket.emit('error:event', { message: 'Failed to create private room' });
        }
      },
    );

    socket.on('room:join', async (payload: { inviteCode?: string; matchId?: string }) => {
      try {
        let matchRow;
        if (payload?.inviteCode) {
          const rows = await db
            .select()
            .from(matches)
            .where(eq(matches.inviteCode, payload.inviteCode.trim().toUpperCase()))
            .limit(1);
          matchRow = rows[0];
        } else if (payload?.matchId) {
          const rows = await db.select().from(matches).where(eq(matches.id, payload.matchId)).limit(1);
          matchRow = rows[0];
        }
        if (!matchRow || matchRow.status === 'COMPLETED' || matchRow.finalized) {
          socket.emit('error:event', { message: 'Room not found or already finished.' });
          return;
        }
        const pairs = getOrGeneratePairs(
          matchRow.id,
          matchRow.gameSlug,
          matchRow.difficulty as Difficulty,
          matchRow.seed,
          matchRow.totalRounds,
        );
        const existingPlayer = await db
          .select()
          .from(matchPlayers)
          .where(and(eq(matchPlayers.matchId, matchRow.id), eq(matchPlayers.userId, userId)))
          .limit(1);
        if (existingPlayer.length === 0) {
          await db.insert(matchPlayers).values({
            matchId: matchRow.id,
            userId,
            isBot: false,
            ratingBefore: elo,
            ratingAfter: elo,
            ratingDelta: 0,
            status: 'JOINED',
          });
        }

        const roomName = `match:${matchRow.id}`;
        socket.join(roomName);
        let state = liveRooms.get(matchRow.id);
        if (!state) {
          state = {
            matchId: matchRow.id,
            gameSlug: matchRow.gameSlug,
            difficulty: matchRow.difficulty as Difficulty,
            seed: matchRow.seed,
            totalRounds: matchRow.totalRounds,
            players: new Map(),
            started: matchRow.status === 'ACTIVE',
          };
          liveRooms.set(matchRow.id, state);
        }
        state.players.set(userId, {
          socketId: socket.id,
          userId,
          displayName,
          score: existingPlayer[0]?.score ?? 0,
          answered: 0,
          ready: false,
          connected: true,
        });

        const payloadOut = {
          matchId: matchRow.id,
          inviteCode: matchRow.inviteCode,
          gameSlug: matchRow.gameSlug,
          difficulty: matchRow.difficulty,
          isRanked: matchRow.isRanked,
          players: Array.from(state.players.values()).map((p) => ({
            userId: p.userId,
            displayName: p.displayName,
            score: p.score,
            answered: p.answered,
            ready: p.ready,
          })),
          questions: stripAnswerKeys(pairs),
        };
        io.to(roomName).emit('queue:matched', payloadOut);
        if (state.started) {
          io.to(roomName).emit('player:reconnect', { userId, displayName });
        }
      } catch (err) {
        console.error('room:join error', err);
        socket.emit('error:event', { message: 'Unable to join room.' });
      }
    });

    socket.on('match:ready', async (payload: { matchId: string }) => {
      const state = liveRooms.get(payload?.matchId);
      if (!state) return;
      const p = state.players.get(userId);
      if (!p) return;
      p.ready = true;
      const roomName = `match:${state.matchId}`;
      io.to(roomName).emit('score:update', {
        matchId: state.matchId,
        players: Array.from(state.players.values()).map((pl) => ({
          userId: pl.userId,
          displayName: pl.displayName,
          score: pl.score,
          answered: pl.answered,
          ready: pl.ready,
        })),
      });

      const allReady = state.players.size >= 2 && Array.from(state.players.values()).every((pl) => pl.ready);
      if (allReady && !state.started) {
        state.started = true;
        state.startAtMs = Date.now() + 3000;
        await db
          .update(matches)
          .set({ status: 'ACTIVE', startedAt: new Date(state.startAtMs) })
          .where(eq(matches.id, state.matchId));
        const pairs = getOrGeneratePairs(
          state.matchId,
          state.gameSlug,
          state.difficulty,
          state.seed,
          state.totalRounds,
        );
        io.to(roomName).emit('match:start', {
          matchId: state.matchId,
          startAtMs: state.startAtMs,
          countdownSec: 3,
          firstQuestion: pairs[0]?.publicQuestion ?? null,
        });
      }
    });

    socket.on(
      'answer:submit',
      async (payload: {
        matchId: string;
        roundIndex: number;
        answer: string;
        responseMs: number;
      }) => {
        const state = liveRooms.get(payload?.matchId);
        if (!state) return;
        const p = state.players.get(userId);
        if (!p) return;
        try {
          const result = await recordSingleSubmission({
            matchId: state.matchId,
            userId,
            roundIndex: payload.roundIndex,
            submittedAnswer: String(payload.answer ?? ''),
            responseMs: Number(payload.responseMs ?? 1000),
          });
          if (!result.duplicate && result.breakdown) {
            p.score = result.breakdown.totalScore;
            p.answered = result.answeredCount;
          }
          socket.emit('answer:result', {
            matchId: state.matchId,
            roundIndex: payload.roundIndex,
            isCorrect: result.isCorrect,
            pointsAwarded: result.pointsAwarded,
            correctValue: result.correctValue,
          });

          const roomName = `match:${state.matchId}`;
          io.to(roomName).emit('score:update', {
            matchId: state.matchId,
            players: Array.from(state.players.values()).map((pl) => ({
              userId: pl.userId,
              displayName: pl.displayName,
              score: pl.score,
              answered: pl.answered,
              ready: pl.ready,
            })),
          });

          // Send next question if player has remaining rounds
          const pairs = getOrGeneratePairs(
            state.matchId,
            state.gameSlug,
            state.difficulty,
            state.seed,
            state.totalRounds,
          );
          if (payload.roundIndex + 1 < pairs.length) {
            socket.emit('question:next', {
              matchId: state.matchId,
              question: pairs[payload.roundIndex + 1].publicQuestion,
            });
          }

          // Check if all participants finished
          const allDone =
            state.players.size >= 2 &&
            Array.from(state.players.values()).every((pl) => pl.answered >= state.totalRounds);
          if (allDone) {
            const finalized = await finalizeMatch(state.matchId);
            io.to(roomName).emit('match:end', finalized);
            liveRooms.delete(state.matchId);
          }
        } catch (err) {
          console.error('answer:submit error', err);
          socket.emit('error:event', { message: 'Could not record answer.' });
        }
      },
    );

    socket.on('match:forfeit', async (payload: { matchId: string }) => {
      const state = liveRooms.get(payload?.matchId);
      if (!state) return;
      const opp = Array.from(state.players.values()).find((pl) => pl.userId !== userId);
      await db
        .update(matchPlayers)
        .set({ status: 'FORFEIT' })
        .where(and(eq(matchPlayers.matchId, state.matchId), eq(matchPlayers.userId, userId)));
      const finalized = await finalizeMatch(state.matchId, opp?.userId ?? null);
      io.to(`match:${state.matchId}`).emit('match:end', finalized);
      liveRooms.delete(state.matchId);
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      for (const state of liveRooms.values()) {
        const p = state.players.get(userId);
        if (p && p.socketId === socket.id) {
          p.connected = false;
          io.to(`match:${state.matchId}`).emit('player:disconnect', {
            userId,
            displayName,
          });
        }
      }
    });
  });

  return io;
}
