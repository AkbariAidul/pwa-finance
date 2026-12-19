import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearRateLimit,
  createChallengeToken,
  createSessionToken,
  hashPin,
  hitRateLimit,
  peekRateLimit,
  readChallengeToken,
  recordRateLimitFailure,
  resetRateLimitStore,
  signPayload,
  verifyPin,
  verifySessionToken,
  verifySignedPayload
} from './auth.js';

const SECRET = 'a'.repeat(32) + '-secret-for-tests-only';

test('hashPin produces salted scrypt hash and verifyPin checks it', () => {
  const hash = hashPin('123456');
  assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(hashPin('123456'), hash);
  assert.equal(verifyPin('123456', hash), true);
  assert.equal(verifyPin('123457', hash), false);
  assert.equal(verifyPin('12345', hash), false);
  assert.equal(verifyPin('123456', 'scrypt$zz$00'), false);
  assert.equal(verifyPin('123456', 'plain-text'), false);
  assert.throws(() => hashPin('12345'));
  assert.throws(() => hashPin('abcdef'));
  assert.throws(() => hashPin('1234567890123'));
});

test('session token verifies with correct secret and rejects tampering or expiry', () => {
  const token = createSessionToken(SECRET);
  assert.equal(verifySessionToken(token, SECRET), true);
  assert.equal(verifySessionToken(token, 'b'.repeat(32)), false);
  assert.equal(verifySessionToken(`${token}x`, SECRET), false);
  assert.equal(verifySessionToken(undefined, SECRET), false);

  const [data, sig] = token.split('.');
  const tamperedPayload = Buffer.from(JSON.stringify({ role: 'owner', exp: Date.now() + 1000 })).toString('base64url');
  assert.equal(verifySessionToken(`${tamperedPayload}.${sig}`, SECRET), false);
  assert.equal(verifySessionToken(`${data}.${sig.slice(0, -2)}AA`, SECRET), false);

  const expired = signPayload({ role: 'owner', exp: Date.now() - 1 }, SECRET);
  assert.equal(verifySessionToken(expired, SECRET), false);
  const wrongRole = signPayload({ role: 'guest', exp: Date.now() + 60_000 }, SECRET);
  assert.equal(verifySessionToken(wrongRole, SECRET), false);
  assert.equal(verifySignedPayload<{ role: string }>('no-dot', SECRET), null);
});

test('challenge token round-trips and rejects expiry', () => {
  const token = createChallengeToken('challenge-abc', SECRET);
  assert.equal(readChallengeToken(token, SECRET), 'challenge-abc');
  assert.equal(readChallengeToken(token, 'c'.repeat(32)), null);
  const expired = signPayload({ challenge: 'challenge-abc', exp: Date.now() - 1 }, SECRET);
  assert.equal(readChallengeToken(expired, SECRET), null);
  assert.equal(readChallengeToken(undefined, SECRET), null);
});

test('rate limiter blocks after limit and resets after window', async () => {
  resetRateLimitStore();
  assert.equal(peekRateLimit('pin:1.2.3.4', 2).ok, true);
  recordRateLimitFailure('pin:1.2.3.4', 30);
  recordRateLimitFailure('pin:1.2.3.4', 30);
  const blocked = peekRateLimit('pin:1.2.3.4', 2);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSec >= 1 && blocked.retryAfterSec <= 30);
  assert.equal(peekRateLimit('pin:5.6.7.8', 2).ok, true);
  clearRateLimit('pin:1.2.3.4');
  assert.equal(peekRateLimit('pin:1.2.3.4', 2).ok, true);

  resetRateLimitStore();
  const short = { ok: true, retryAfterSec: 0 };
  for (let index = 0; index < 3; index += 1) {
    const result = hitRateLimit('ai:1.2.3.4', 3, 25);
    short.ok = result.ok;
  }
  assert.equal(short.ok, true);
  const limited = hitRateLimit('ai:1.2.3.4', 3, 25);
  assert.equal(limited.ok, false);

  resetRateLimitStore();
  assert.equal(hitRateLimit('ai:1.2.3.4', 1, 20).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(hitRateLimit('ai:1.2.3.4', 1, 20).ok, true);
});
