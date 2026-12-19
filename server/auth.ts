import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'sakoo_session';
export const CHALLENGE_COOKIE = 'sakoo_webauthn';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export function hashPin(pin: string): string {
  if (!/^\d{6,12}$/.test(pin)) {
    throw new Error('PIN harus 6-12 digit angka.');
  }
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    if (!salt.length || expected.length !== 64) return false;
    const actual = scryptSync(pin, salt, 64);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function base64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function signature(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function signPayload(payload: Record<string, unknown>, secret: string): string {
  const data = base64url(JSON.stringify(payload));
  return `${data}.${signature(data, secret)}`;
}

export function verifySignedPayload<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signature(data, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T & { exp?: number };
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createSessionToken(secret: string): string {
  return signPayload({ role: 'owner', exp: Date.now() + SESSION_TTL_MS }, secret);
}

export function verifySessionToken(token: string | undefined, secret: string): boolean {
  const payload = verifySignedPayload<{ role?: string }>(token, secret);
  return payload?.role === 'owner';
}

export function createChallengeToken(challenge: string, secret: string): string {
  return signPayload({ challenge, exp: Date.now() + CHALLENGE_TTL_MS }, secret);
}

export function readChallengeToken(token: string | undefined, secret: string): string | null {
  const payload = verifySignedPayload<{ challenge?: string }>(token, secret);
  return typeof payload?.challenge === 'string' ? payload.challenge : null;
}

export function isHttps(origin: string): boolean {
  return origin.startsWith('https://');
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function cleanupBuckets(now: number): void {
  for (const [bucketKey, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(bucketKey);
  }
}

export function peekRateLimit(key: string, limit: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  cleanupBuckets(now);
  const bucket = buckets.get(key);
  if (!bucket) return { ok: true, retryAfterSec: 0 };
  if (bucket.count >= limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { ok: true, retryAfterSec: 0 };
}

export function recordRateLimitFailure(key: string, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    bucket.count += 1;
  }
}

export function clearRateLimit(key: string): void {
  buckets.delete(key);
}

// shortcut: per-instance in-memory limiter; move to KV/Upstash if abuse becomes real.
export function hitRateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  cleanupBuckets(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  bucket.count += 1;
  return { ok: true, retryAfterSec: 0 };
}

export function resetRateLimitStore(): void {
  buckets.clear();
}
