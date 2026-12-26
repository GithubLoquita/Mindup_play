import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import type { UserRole } from '../shared/types.ts';

// Ephemeral fallback avoids hardcoded secrets when SESSION_SECRET is unset in preview.
const SESSION_SECRET = process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex');
const TOKEN_PREFIX = 'mu1.';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export interface SessionTokenPayload {
  userId: string;
  uid: string;
  exp: number;
}

export function signSessionToken(userId: string, uid: string): string {
  const payload: SessionTokenPayload = {
    userId,
    uid,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${TOKEN_PREFIX}${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rest = token.slice(TOKEN_PREFIX.length);
  const parts = rest.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.userId || !parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isInitialAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const configured = (process.env['ADMIN_EMAIL'] || '').trim().toLowerCase();
  if (configured && normalized === configured) return true;
  return normalized === 'hembramsandip990@gmail.com';
}

export interface AuthenticatedContext {
  userId: string;
  uid: string;
  email: string;
  role: UserRole;
  isGuest: boolean;
}

export interface AuthedRequest extends Request {
  auth?: AuthenticatedContext;
}

export async function resolveBearerToken(token: string): Promise<AuthenticatedContext | null> {
  const trimmed = token.trim();
  if (!trimmed) return null;

  // 1. Custom MINDUP signed session token (Email / Guest)
  if (trimmed.startsWith(TOKEN_PREFIX)) {
    const payload = verifySessionToken(trimmed);
    if (!payload) return null;
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        isGuest: users.isGuest,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);
    const u = rows[0];
    if (!u || u.isBanned || u.deletedAt) return null;
    return {
      userId: u.id,
      uid: u.uid,
      email: u.email,
      role: u.role as UserRole,
      isGuest: u.isGuest,
    };
  }

  // 2. Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(trimmed);
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        isGuest: users.isGuest,
        isBanned: users.isBanned,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);
    const u = rows[0];
    if (!u) {
      // Allow /auth/google route to bootstrap the record
      return {
        userId: '',
        uid: decoded.uid,
        email: decoded.email ?? '',
        role: isInitialAdminEmail(decoded.email ?? '') ? 'SUPER_ADMIN' : 'USER',
        isGuest: false,
      };
    }
    if (u.isBanned || u.deletedAt) return null;
    return {
      userId: u.id,
      uid: u.uid,
      email: u.email,
      role: u.role as UserRole,
      isGuest: u.isGuest,
    };
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const ctx = await resolveBearerToken(token);
    if (!ctx || !ctx.userId) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
      return;
    }
    req.auth = ctx;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Unauthorized' });
  }
}

export async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    try {
      const ctx = await resolveBearerToken(token);
      if (ctx && ctx.userId) req.auth = ctx;
    } catch {
      // Proceed unauthenticated for public routes
    }
  }
  next();
}

export function requireRoles(allowed: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowed.includes(req.auth.role)) {
      res.status(403).json({ error: 'Forbidden: Insufficient role permissions' });
      return;
    }
    next();
  };
}

// Simple bounded sliding-window rate limiter keyed by IP + route group
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.baseUrl}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets.entries()) {
          if (v.resetAt <= now) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    bucket.count++;
    next();
  };
}

export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
}
