# MINDUP — Think Fast. Play Smart. Level Up.

Complete competitive math, memory, logic, and real-time 1v1 brain gaming platform built on React, TypeScript, Express, Socket.IO, and PostgreSQL (Drizzle ORM).

## Features
- **12 Playable Games**: Quick Math, Cross Math, Number Sequence, Number Grid, Mind Snap, Pattern IQ, Number Target, Reflex Rush, Number Clash, Logic Master, Flash Numbers, and Strategy Arena (optimal Nim solver).
- **Real-Time 1v1 Multiplayer**: Authenticated Socket.IO matchmaking queue, private invite-code rooms, synchronized ready countdowns, live score updates, forfeit handling, and Elo rating updates.
- **Daily Challenge & Progression**: IST timezone-aware daily challenge, streaks with streak protection shields, XP & levels, coins & wallet transactions, and unlockable achievements.
- **Community & Governance**: Global/Weekly/Monthly leaderboards, friends search & requests, free-entry tournaments, notifications, Free/Plus/Pro tier previews, English/Hindi/Bengali i18n, Light/Dark themes, and RBAC Admin Console.

## Commands
```bash
# Development server (Express + Socket.IO + Vite on port 3000)
npm run dev

# Build frontend
npm run build

# Type check
npm run lint

# Run unit tests for all 12 game engines, validators, scoring, and Elo
npm run test:engine
```

## API Specification
Live OpenAPI 3.1 summary is served at `/api/v1/openapi.json`.
