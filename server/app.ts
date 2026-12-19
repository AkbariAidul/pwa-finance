import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { extractFromReceipt, extractFromText } from './ai.js';
import {
  CHALLENGE_COOKIE,
  SESSION_COOKIE,
  clearRateLimit,
  createChallengeToken,
  createSessionToken,
  hitRateLimit,
  isHttps,
  peekRateLimit,
  readChallengeToken,
  recordRateLimitFailure,
  verifyPin,
  verifySessionToken
} from './auth.js';
import { AiError, ConfigError, InputError, NotFoundError, missingConfig, originFromRequest, requireEnv } from './env.js';
import { getStore } from './google.js';
import type { Store } from './store.js';
import type { Category, StoredCredential, Transaction } from './types.js';
import {
  categoryTypeFromClient,
  decodeImageDataUrl,
  draftFromClient,
  sourceFromClient
} from './validate.js';

interface AppDeps {
  getStore: () => Store;
}

const SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const PASSKEY_TRANSPORTS = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);
type PasskeyTransport = 'ble' | 'cable' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb';

function toTransports(values: string[]): PasskeyTransport[] {
  return values.filter((value): value is PasskeyTransport => PASSKEY_TRANSPORTS.has(value));
}

function cookieOptions(origin: string, maxAge: number) {
  return {
    httpOnly: true,
    secure: isHttps(origin),
    sameSite: 'Lax' as const,
    path: '/',
    maxAge
  };
}

function clientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return c.req.header('x-real-ip')?.trim() || 'local';
}

function secret(): string {
  return requireEnv('SESSION_SECRET');
}

function safeIsAuthed(c: Context): boolean {
  const value = process.env.SESSION_SECRET?.trim();
  if (!value || value.length < 32) return false;
  return verifySessionToken(getCookie(c, SESSION_COOKIE), value);
}

function sessionOrigin(c: Context): string {
  return originFromRequest(c.req.url);
}

function passkeyRpID(origin: string): string {
  return new URL(origin).hostname;
}

function startPasskeyLimit(c: Context): { ok: boolean; retryAfterSec: number } {
  return hitRateLimit(`passkey:${clientIp(c)}`, 20, 5 * 60 * 1000);
}

function passkeyLimitResponse(c: Context, result: { retryAfterSec: number }) {
  c.header('Retry-After', String(result.retryAfterSec));
  return c.json(
    { error: 'rate_limited', message: `Terlalu banyak percobaan. Coba lagi dalam ${result.retryAfterSec} detik.` },
    429
  );
}

function requireSessionCookie(c: Context, token: string, origin: string): void {
  setCookie(c, SESSION_COOKIE, token, cookieOptions(origin, SESSION_TTL_SEC));
}

function storedCredentialForWebAuthn(credential: StoredCredential) {
  return {
    id: credential.id,
    publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')),
    counter: credential.counter,
    transports: toTransports(credential.transports)
  };
}

export function createApp(deps: Partial<AppDeps> = {}): Hono {
  const app = new Hono();
  const api = new Hono();
  const storeOf = deps.getStore ?? getStore;

  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    if (error instanceof SyntaxError) {
      return c.json({ error: 'invalid_input', message: 'Format JSON tidak valid.' }, 400);
    }
    if (error instanceof InputError) return c.json({ error: 'invalid_input', message: error.message }, 400);
    if (error instanceof NotFoundError) return c.json({ error: 'not_found', message: error.message }, 404);
    if (error instanceof AiError) return c.json({ error: 'ai_failed', message: error.message }, 502);
    if (error instanceof ConfigError) {
      console.error('Config error:', error.message);
      return c.json({ error: 'config', message: error.message }, 500);
    }
    console.error('Unhandled API error:', error instanceof Error ? error.message : 'unknown');
    return c.json({ error: 'server_error', message: 'Terjadi kesalahan server. Coba lagi.' }, 500);
  });

  api.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  const publicPaths = new Set([
    '/api/health',
    '/api/auth/status',
    '/api/auth/pin',
    '/api/auth/logout',
    '/api/auth/passkey/login/options',
    '/api/auth/passkey/login/verify'
  ]);

  api.use('*', async (c, next) => {
    if (publicPaths.has(c.req.path)) return next();
    if (!safeIsAuthed(c)) {
      return c.json({ error: 'unauthorized', message: 'Sesi tidak valid atau sudah berakhir. Silakan masuk lagi.' }, 401);
    }
    return next();
  });

  api.get('/health', (c) => c.json({ ok: true, configured: missingConfig().length === 0 }));

  api.get('/auth/status', async (c) => {
    const missing = missingConfig();
    const configured = missing.length === 0;
    let authenticated = false;
    let passkeys = 0;
    if (configured) {
      authenticated = safeIsAuthed(c);
      try {
        passkeys = (await storeOf().listCredentials()).length;
      } catch (error) {
        console.error('Status error:', error instanceof Error ? error.message : 'unknown');
      }
    }
    return c.json({
      configured,
      authenticated,
      missing,
      hasPasskey: passkeys > 0,
      passkeyCount: passkeys
    });
  });

  api.post('/auth/pin', async (c) => {
    const stored = requireEnv('PIN_HASH');
    const secretValue = secret();
    const ipKey = `pin:${clientIp(c)}`;
    const limit = peekRateLimit(ipKey, 5);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const body = (await c.req.json().catch(() => null)) as { pin?: unknown } | null;
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
    if (!/^\d{6,12}$/.test(pin) || !verifyPin(pin, stored)) {
      recordRateLimitFailure(ipKey, 10 * 60 * 1000);
      return c.json({ error: 'invalid_pin', message: 'PIN salah. Coba lagi.' }, 401);
    }
    clearRateLimit(ipKey);
    requireSessionCookie(c, createSessionToken(secretValue), sessionOrigin(c));
    return c.json({ ok: true });
  });

  api.post('/auth/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  api.post('/auth/passkey/register/options', async (c) => {
    const limit = startPasskeyLimit(c);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const origin = sessionOrigin(c);
    const store = storeOf();
    const credentials = await store.listCredentials();
    const options = await generateRegistrationOptions({
      rpName: 'Sakoo',
      rpID: passkeyRpID(origin),
      userName: 'pemilik',
      userDisplayName: 'Pemilik Sakoo',
      userID: new TextEncoder().encode('sakoo-owner'),
      excludeCredentials: credentials.map((credential) => ({
        id: credential.id,
        transports: toTransports(credential.transports)
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required'
      }
    });
    setCookie(c, CHALLENGE_COOKIE, createChallengeToken(options.challenge, secret()), cookieOptions(origin, 300));
    return c.json(options);
  });

  api.post('/auth/passkey/register/verify', async (c) => {
    const limit = startPasskeyLimit(c);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const origin = sessionOrigin(c);
    const expectedChallenge = readChallengeToken(getCookie(c, CHALLENGE_COOKIE), secret());
    if (!expectedChallenge) {
      return c.json({ error: 'challenge_expired', message: 'Sesi pendaftaran habis. Coba lagi.' }, 400);
    }
    const body = (await c.req.json().catch(() => null)) as RegistrationResponseJSON | null;
    if (!body) return c.json({ error: 'invalid_input', message: 'Data passkey tidak valid.' }, 400);
    try {
      const verification = await verifyRegistrationResponse({
        response: body,
        expectedChallenge,
        expectedOrigin: origin,
        expectedRPID: passkeyRpID(origin),
        requireUserVerification: true
      });
      if (!verification.verified || !verification.registrationInfo) {
        return c.json({ error: 'passkey_failed', message: 'Passkey gagal diverifikasi.' }, 400);
      }
      const credential = verification.registrationInfo.credential;
      const transports = credential.transports ?? body.response.transports ?? [];
      await storeOf().addCredential({
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: toTransports(transports),
        created_at: new Date().toISOString()
      });
      deleteCookie(c, CHALLENGE_COOKIE, { path: '/' });
      return c.json({ verified: true });
    } catch (error) {
      console.error('Passkey register failed:', error instanceof Error ? error.message : 'unknown');
      return c.json({ error: 'passkey_failed', message: 'Passkey tidak bisa didaftarkan di perangkat ini.' }, 400);
    }
  });

  api.post('/auth/passkey/login/options', async (c) => {
    const limit = startPasskeyLimit(c);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const origin = sessionOrigin(c);
    const credentials = await storeOf().listCredentials();
    if (!credentials.length) {
      return c.json({ error: 'no_passkey', message: 'Belum ada passkey. Masuk pakai PIN lalu daftarkan Face ID atau sidik jari di Pengaturan.' }, 400);
    }
    const options = await generateAuthenticationOptions({
      rpID: passkeyRpID(origin),
      allowCredentials: credentials.map((credential) => ({
        id: credential.id,
        transports: toTransports(credential.transports)
      })),
      userVerification: 'required'
    });
    setCookie(c, CHALLENGE_COOKIE, createChallengeToken(options.challenge, secret()), cookieOptions(origin, 300));
    return c.json(options);
  });

  api.post('/auth/passkey/login/verify', async (c) => {
    const limit = startPasskeyLimit(c);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const origin = sessionOrigin(c);
    const expectedChallenge = readChallengeToken(getCookie(c, CHALLENGE_COOKIE), secret());
    if (!expectedChallenge) {
      return c.json({ error: 'challenge_expired', message: 'Sesi login habis. Coba lagi.' }, 400);
    }
    const body = (await c.req.json().catch(() => null)) as AuthenticationResponseJSON | null;
    if (!body || typeof body.id !== 'string') {
      return c.json({ error: 'invalid_input', message: 'Data passkey tidak valid.' }, 400);
    }
    try {
      const credentials = await storeOf().listCredentials();
      const stored = credentials.find((credential) => credential.id === body.id);
      if (!stored) return c.json({ error: 'passkey_failed', message: 'Passkey tidak dikenali.' }, 401);
      const verification = await verifyAuthenticationResponse({
        response: body,
        expectedChallenge,
        expectedOrigin: origin,
        expectedRPID: passkeyRpID(origin),
        credential: storedCredentialForWebAuthn(stored),
        requireUserVerification: true
      });
      if (!verification.verified) {
        return c.json({ error: 'passkey_failed', message: 'Passkey gagal diverifikasi.' }, 401);
      }
      await storeOf().updateCredentialCounter(stored.id, verification.authenticationInfo.newCounter);
      requireSessionCookie(c, createSessionToken(secret()), origin);
      deleteCookie(c, CHALLENGE_COOKIE, { path: '/' });
      return c.json({ verified: true });
    } catch (error) {
      console.error('Passkey login failed:', error instanceof Error ? error.message : 'unknown');
      return c.json({ error: 'passkey_failed', message: 'Login dengan passkey gagal. Pakai PIN atau coba lagi.' }, 401);
    }
  });

  api.get('/categories', async (c) => {
    return c.json({ categories: await storeOf().listCategories() });
  });

  api.post('/categories', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { nama?: unknown; tipe?: unknown } | null;
    const nama = typeof body?.nama === 'string' ? body.nama.trim().replace(/\s+/g, ' ') : '';
    if (!nama || nama.length > 40) throw new InputError('Nama kategori harus 1-40 karakter.');
    const tipe = categoryTypeFromClient(body?.tipe);
    const category: Category = { nama, tipe };
    await storeOf().addCategory(category);
    return c.json({ category }, 201);
  });

  api.get('/transactions', async (c) => {
    return c.json({ transactions: await storeOf().listTransactions() });
  });

  api.post('/transactions', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      transaction?: Record<string, unknown>;
      receiptImage?: unknown;
    } | null;
    if (!body || !body.transaction) throw new InputError('Data transaksi tidak ditemukan.');
    const store = storeOf();
    const categories = await store.listCategories();
    const draft = draftFromClient(body.transaction, categories);
    const source = sourceFromClient(body.transaction.source, 'manual');
    const id = randomUUID();
    let receiptFileId = '';
    let receiptUrl = '';

    const hasReceiptImage =
      body.receiptImage !== undefined && body.receiptImage !== null && body.receiptImage !== '';
    if (source === 'receipt' || hasReceiptImage) {
      const image = decodeImageDataUrl(body.receiptImage);
      const uploaded = await store.uploadReceipt(id, draft.date, image.buffer, image.mime);
      receiptFileId = uploaded.fileId;
      receiptUrl = uploaded.url;
    }

    const transaction: Transaction = {
      id,
      created_at: new Date().toISOString(),
      tx_date: draft.date,
      type: draft.type,
      amount: draft.amount,
      category: draft.category,
      note: draft.note,
      merchant: draft.merchant,
      source,
      receipt_file_id: receiptFileId,
      receipt_url: receiptUrl,
      subtotal: draft.subtotal,
      tax: draft.tax,
      discount: draft.discount,
      items: draft.items.map((item) => ({ ...item, id: randomUUID() }))
    };

    try {
      await store.addTransaction(transaction);
    } catch (error) {
      if (receiptFileId) {
        try {
          await store.trashFile(receiptFileId);
        } catch {
          // best-effort cleanup
        }
      }
      throw error;
    }
    return c.json({ transaction }, 201);
  });

  api.patch('/transactions/:id', async (c) => {
    const id = c.req.param('id');
    const store = storeOf();
    const existing = (await store.listTransactions()).find((item) => item.id === id);
    if (!existing) throw new NotFoundError('Transaksi tidak ditemukan.');
    const body = (await c.req.json().catch(() => null)) as { transaction?: Record<string, unknown> } | null;
    const incoming = body?.transaction ?? (body as Record<string, unknown> | null);
    if (!incoming) throw new InputError('Data perubahan tidak ditemukan.');
    const categories = await store.listCategories();
    const has = (key: string) => Object.prototype.hasOwnProperty.call(incoming, key);
    const draft = draftFromClient(
      {
        type: has('type') ? incoming.type : existing.type,
        amount: has('amount') ? incoming.amount : existing.amount,
        category: has('category') ? incoming.category : existing.category,
        date: has('date') ? incoming.date : existing.tx_date,
        note: has('note') ? incoming.note : existing.note,
        merchant: has('merchant') ? incoming.merchant : existing.merchant,
        subtotal: has('subtotal') ? incoming.subtotal : existing.subtotal,
        tax: has('tax') ? incoming.tax : existing.tax,
        discount: has('discount') ? incoming.discount : existing.discount,
        items: existing.items
      },
      categories
    );
    const updated: Transaction = {
      ...existing,
      tx_date: draft.date,
      type: draft.type,
      amount: draft.amount,
      category: draft.category,
      note: draft.note,
      merchant: draft.merchant,
      subtotal: draft.subtotal,
      tax: draft.tax,
      discount: draft.discount
    };
    await store.updateTransaction(updated);
    return c.json({ transaction: updated });
  });

  api.delete('/transactions/:id', async (c) => {
    const id = c.req.param('id');
    const store = storeOf();
    const existing = (await store.listTransactions()).find((item) => item.id === id);
    if (!existing) throw new NotFoundError('Transaksi tidak ditemukan.');
    await store.deleteTransaction(existing);
    return c.json({ ok: true });
  });

  api.post('/parse', async (c) => {
    const limit = hitRateLimit(`ai:${clientIp(c)}`, 30, 5 * 60 * 1000);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const body = (await c.req.json().catch(() => null)) as { text?: unknown; source?: unknown } | null;
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2000) throw new InputError('Teks harus 1-2000 karakter.');
    const source = body?.source === 'voice' ? 'voice' : 'text';
    const categories = await storeOf().listCategories();
    const result = await extractFromText({ text, categories });
    return c.json({ ...result, source });
  });

  api.post('/receipt', async (c) => {
    const limit = hitRateLimit(`ai:${clientIp(c)}`, 30, 5 * 60 * 1000);
    if (!limit.ok) return passkeyLimitResponse(c, limit);
    const body = (await c.req.json().catch(() => null)) as { image?: unknown } | null;
    const decoded = decodeImageDataUrl(body?.image);
    const dataUrl = `data:${decoded.mime};base64,${decoded.buffer.toString('base64')}`;
    const categories = await storeOf().listCategories();
    const result = await extractFromReceipt(dataUrl, categories);
    return c.json({ ...result, source: 'receipt' });
  });

  app.route('/api', api);
  return app;
}

export const app = createApp();
