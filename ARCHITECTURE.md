# MINDUP Architecture

## Overview
MINDUP is a full-stack competitive brain-gaming web platform built with:
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (class-based Light/Dark), Socket.IO client, Web Audio API.
- **Backend**: Express + Node.js (`server.ts`), Socket.IO real-time multiplayer server, Zod validation, scrypt password hashing, Firebase Admin ID token verification.
- **Database**: Cloud SQL for PostgreSQL managed via Drizzle ORM (`src/db/schema.ts`).
- **Shared Game Engine**: Pure TypeScript deterministic engine (`src/shared/gameEngine.ts`) shared between server validation and client rendering.

## Security Boundaries
1. **No Answer Key Leakage**: `generateMatchQuestions()` separates `publicQuestion` from `answerKey`. Clients receive only `publicQuestion` payloads.
2. **Server-Authoritative Scoring & Elo**: Every match answer is submitted to `/api/v1/matches/:id/submit` or Socket.IO `answer:submit`, checked idempotently against the server-side seed cache, and finalized into PostgreSQL.
3. **Authentication**: Supports Firebase Google Sign-In (`Authorization: Bearer <idToken>`), scrypt-hashed Email/Password, and instant Guest accounts using HMAC-SHA256 signed session tokens held strictly in JS memory.
4. **RBAC**: Admin routes (`/api/v1/admin/*`) enforce role checks (`SUPER_ADMIN`, `GAME_MANAGER`, `MODERATOR`, `ANALYST`) and log administrative mutations to `audit_logs`.
5. **Safe Math Evaluation**: `Number Target` evaluates user expressions through a recursive-descent parser with zero `eval`/`Function` usage.

## Core Data Tables
`users`, `profiles`, `auth_accounts`, `games`, `ratings`, `matches`, `match_players`, `submissions`, `daily_challenges`, `user_daily_progress`, `friendships`, `tournaments`, `tournament_entries`, `achievements`, `user_achievements`, `wallets`, `transactions`, `subscriptions`, `notifications`, `reports`, `audit_logs`.

## Real-Time Socket.IO Events
- Client → Server: `queue:join`, `queue:leave`, `room:create`, `room:join`, `match:ready`, `answer:submit`, `match:forfeit`
- Server → Client: `queue:waiting`, `queue:left`, `room:created`, `queue:matched`, `match:start`, `question:next`, `answer:result`, `score:update`, `match:end`, `player:disconnect`, `player:reconnect`
