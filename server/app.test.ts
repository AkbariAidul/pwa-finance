import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InputError, NotFoundError } from './env.js';
import { createApp } from './app.js';
import { hashPin, resetRateLimitStore } from './auth.js';
import { DEFAULT_CATEGORIES } from './constants.js';
import type { Store } from './store.js';
import type { Category, StoredCredential, Transaction } from './types.js';

class MemoryStore implements Store {
  transactions: Transaction[] = [];
  categories: Category[] = [...DEFAULT_CATEGORIES];
  credentials: StoredCredential[] = [];
  uploads: Array<{ id: string; date: string; size: number; mime: string }> = [];
  trashed: string[] = [];
  failNextAdd = false;

  async listTransactions(): Promise<Transaction[]> {
    return this.transactions.map((transaction) => ({ ...transaction }));
  }
  async addTransaction(tx: Transaction): Promise<void> {
    if (this.failNextAdd) {
      this.failNextAdd = false;
      throw new Error('sheet down');
    }
    this.transactions.push(tx);
  }
  async updateTransaction(tx: Transaction): Promise<void> {
    const index = this.transactions.findIndex((item) => item.id === tx.id);
    if (index < 0) throw new NotFoundError('Transaksi tidak ditemukan.');
    this.transactions[index] = tx;
  }
  async deleteTransaction(tx: Transaction): Promise<void> {
    this.transactions = this.transactions.filter((item) => item.id !== tx.id);
    if (tx.receipt_file_id) await this.trashFile(tx.receipt_file_id);
  }
  async listCategories(): Promise<Category[]> {
    return this.categories.map((category) => ({ ...category }));
  }
  async addCategory(category: Category): Promise<void> {
    if (this.categories.some((item) => item.nama.toLowerCase() === category.nama.toLowerCase())) {
      throw new InputError('Kategori sudah ada.');
    }
    this.categories.push(category);
  }
  async listCredentials(): Promise<StoredCredential[]> {
    return this.credentials.map((credential) => ({ ...credential }));
  }
  async addCredential(credential: StoredCredential): Promise<void> {
    this.credentials.push(credential);
  }
  async updateCredentialCounter(id: string, counter: number): Promise<void> {
    const found = this.credentials.find((item) => item.id === id);
    if (!found) throw new NotFoundError('Passkey tidak ditemukan.');
    found.counter = counter;
  }
  async uploadReceipt(id: string, txDate: string, buffer: Buffer, mime: string) {
    this.uploads.push({ id, date: txDate, size: buffer.length, mime });
    return { fileId: `drive-${id}`, url: `https://drive.google.com/file/d/drive-${id}/view` };
  }
  async trashFile(fileId: string): Promise<void> {
    this.trashed.push(fileId);
  }
}

const PIN = '123456';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

function setup() {
  process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
  process.env.PIN_HASH = hashPin(PIN);
  process.env.GROQ_API_KEY = 'test-key';
  process.env.GROQ_MODEL = 'test-model';
  process.env.GOOGLE_CLIENT_ID = 'test-client';
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  process.env.GOOGLE_REFRESH_TOKEN = 'test-refresh';
  process.env.SPREADSHEET_ID = 'test-sheet';
  delete process.env.APP_ORIGIN;
  resetRateLimitStore();
  const store = new MemoryStore();
  const app = createApp({ getStore: () => store });
  return { store, app };
}

function cookieFrom(response: Response): string {
  const raw = response.headers.getSetCookie().find((value) => value.startsWith('sakoo_session='));
  assert.ok(raw, 'session cookie must be set');
  return raw.split(';')[0];
}

function jsonRequest(path: string, method: string, body: unknown, cookie?: string, ip?: string): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (ip) headers['X-Forwarded-For'] = ip;
  return new Request(`https://sakoo.test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function login(app: ReturnType<typeof createApp>): Promise<{ cookie: string; setCookies: string[] }> {
  const response = await app.request(jsonRequest('/api/auth/pin', 'POST', { pin: PIN }, undefined, '10.0.0.1'));
  assert.equal(response.status, 200);
  const setCookies = response.headers.getSetCookie();
  return { cookie: cookieFrom(response), setCookies };
}

function sampleTransaction(overrides: Record<string, unknown> = {}) {
  return {
    type: 'expense',
    amount: 25000,
    category: 'Makan',
    date: '2026-12-19',
    note: 'makan siang',
    merchant: 'Warung Bu Sri',
    source: 'manual',
    subtotal: null,
    tax: null,
    discount: null,
    items: [],
    ...overrides
  };
}

beforeEach(() => {
  resetRateLimitStore();
});

test('auth status and middleware protect private routes', async () => {
  const { app } = setup();
  const status = await app.request('https://sakoo.test/api/auth/status');
  assert.equal(status.status, 200);
  const body = (await status.json()) as Record<string, unknown>;
  assert.equal(body.configured, true);
  assert.equal(body.authenticated, false);
  assert.equal(body.hasPasskey, false);

  const denied = await app.request('https://sakoo.test/api/transactions');
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.equal(denied.headers.get('x-content-type-options'), 'nosniff');

  const logout = await app.request('https://sakoo.test/api/auth/logout', { method: 'POST' });
  assert.equal(logout.status, 200);
});

test('PIN login issues session cookie and respects rate limit', async () => {
  const { app } = setup();
  const wrong = await app.request(jsonRequest('/api/auth/pin', 'POST', { pin: '000000' }, undefined, '10.0.0.2'));
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.getSetCookie().length, 0);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const failed = await app.request(jsonRequest('/api/auth/pin', 'POST', { pin: '000000' }, undefined, '10.0.0.2'));
    assert.equal(failed.status, 401);
  }
  const blocked = await app.request(jsonRequest('/api/auth/pin', 'POST', { pin: PIN }, undefined, '10.0.0.2'));
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);

  const { setCookies, cookie } = await login(app);
  const sessionCookie = setCookies.find((value) => value.startsWith('sakoo_session=')) ?? '';
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /Secure/i);
  assert.match(sessionCookie, /SameSite=Lax/i);

  const status = await app.request(new Request('https://sakoo.test/api/auth/status', { headers: { Cookie: cookie } }));
  const body = (await status.json()) as Record<string, unknown>;
  assert.equal(body.authenticated, true);
});

test('transaction CRUD works and never auto-trusts client receipt fields', async () => {
  const { app, store } = setup();
  const { cookie } = await login(app);

  const empty = await app.request(new Request('https://sakoo.test/api/transactions', { headers: { Cookie: cookie } }));
  assert.deepEqual(await empty.json(), { transactions: [] });

  const created = await app.request(
    jsonRequest(
      '/api/transactions',
      'POST',
      {
        transaction: sampleTransaction({
          source: 'receipt',
          items: [{ name: 'Kopi', qty: 1, unit_price: 15000, line_total: 15000 }],
          subtotal: 15000,
          tax: 0
        }),
        receiptImage: JPEG
      },
      cookie
    )
  );
  assert.equal(created.status, 201);
  const createdBody = (await created.json()) as { transaction: Transaction };
  const tx = createdBody.transaction;
  assert.equal(tx.tx_date, '2026-12-19');
  assert.match(tx.id, /^[0-9a-f-]{36}$/);
  assert.equal(tx.receipt_file_id, `drive-${tx.id}`);
  assert.equal(store.uploads.length, 1);
  assert.equal(store.uploads[0].mime, 'image/jpeg');
  assert.equal(store.uploads[0].date, '2026-12-19');
  assert.equal(tx.items[0].id.length > 0, true);

  const patched = await app.request(
    jsonRequest('/api/transactions/' + tx.id, 'PATCH', { transaction: { amount: 30000, note: 'revisi', type: 'income' } }, cookie)
  );
  assert.equal(patched.status, 200);
  const patchedBody = (await patched.json()) as { transaction: Transaction };
  assert.equal(patchedBody.transaction.amount, 30000);
  assert.equal(patchedBody.transaction.note, 'revisi');
  assert.equal(patchedBody.transaction.type, 'income');
  assert.equal(patchedBody.transaction.category, 'Lainnya');
  assert.equal(patchedBody.transaction.tx_date, '2026-12-19');
  assert.equal(patchedBody.transaction.items.length, 1);

  const missing = await app.request(jsonRequest('/api/transactions/nope', 'PATCH', { transaction: { amount: 1 } }, cookie));
  assert.equal(missing.status, 404);

  const removed = await app.request(
    new Request(`https://sakoo.test/api/transactions/${tx.id}`, { method: 'DELETE', headers: { Cookie: cookie } })
  );
  assert.equal(removed.status, 200);
  assert.equal(store.transactions.length, 0);
  assert.deepEqual(store.trashed, [`drive-${tx.id}`]);
});

test('failed sheet write after receipt upload trashes uploaded file', async () => {
  const { app, store } = setup();
  const { cookie } = await login(app);
  store.failNextAdd = true;

  const response = await app.request(
    jsonRequest('/api/transactions', 'POST', { transaction: sampleTransaction({ source: 'receipt' }), receiptImage: JPEG }, cookie)
  );
  assert.equal(response.status, 500);
  assert.equal(store.uploads.length, 1);
  assert.deepEqual(store.trashed, [`drive-${store.uploads[0].id}`]);
  assert.equal(store.transactions.length, 0);
});

test('receipt source requires a valid image and other sources accept optional image', async () => {
  const { app, store } = setup();
  const { cookie } = await login(app);

  const missingImage = await app.request(
    jsonRequest('/api/transactions', 'POST', { transaction: sampleTransaction({ source: 'receipt' }) }, cookie)
  );
  assert.equal(missingImage.status, 400);
  assert.equal(store.uploads.length, 0);

  const fakeImage = await app.request(
    jsonRequest('/api/transactions', 'POST', { transaction: sampleTransaction({ source: 'receipt' }), receiptImage: 'data:image/png;base64,/9j/4AAQ' }, cookie)
  );
  assert.equal(fakeImage.status, 400);

  const manual = await app.request(
    jsonRequest('/api/transactions', 'POST', { transaction: sampleTransaction({ source: 'manual' }), receiptImage: JPEG }, cookie)
  );
  assert.equal(manual.status, 201);
  const manualBody = (await manual.json()) as { transaction: Transaction };
  assert.equal(store.uploads.length, 1);
  assert.equal(manualBody.transaction.receipt_file_id, `drive-${manualBody.transaction.id}`);
  assert.match(manualBody.transaction.receipt_url, /^https:\/\/drive\.google\.com\//);
});

test('categories endpoint validates input and rejects duplicates', async () => {
  const { app } = setup();
  const { cookie } = await login(app);

  const list = await app.request(new Request('https://sakoo.test/api/categories', { headers: { Cookie: cookie } }));
  const listBody = (await list.json()) as { categories: Category[] };
  assert.equal(listBody.categories.length, DEFAULT_CATEGORIES.length);

  const created = await app.request(jsonRequest('/api/categories', 'POST', { nama: '  Donasi   Sosial ', tipe: 'expense' }, cookie));
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { category: { nama: 'Donasi Sosial', tipe: 'expense' } });

  const duplicate = await app.request(jsonRequest('/api/categories', 'POST', { nama: 'donasi sosial', tipe: 'both' }, cookie));
  assert.equal(duplicate.status, 400);

  const badType = await app.request(jsonRequest('/api/categories', 'POST', { nama: 'X', tipe: 'weird' }, cookie));
  assert.equal(badType.status, 400);
  const emptyName = await app.request(jsonRequest('/api/categories', 'POST', { nama: '   ', tipe: 'both' }, cookie));
  assert.equal(emptyName.status, 400);
});

test('parse routes validate payload before calling AI', async () => {
  const { app } = setup();
  const { cookie } = await login(app);

  const emptyText = await app.request(jsonRequest('/api/parse', 'POST', { text: '   ' }, cookie));
  assert.equal(emptyText.status, 400);
  const badReceipt = await app.request(jsonRequest('/api/receipt', 'POST', { image: 'data:text/plain;base64,aGVsbG8=' }, cookie));
  assert.equal(badReceipt.status, 400);
});

test('passkey login options require registered credentials', async () => {
  const { app, store } = setup();
  const { cookie } = await login(app);

  const none = await app.request(jsonRequest('/api/auth/passkey/login/options', 'POST', {}, undefined, '10.0.0.9'));
  assert.equal(none.status, 400);
  assert.equal(((await none.json()) as { error: string }).error, 'no_passkey');

  store.credentials.push({
    id: 'cred-1',
    publicKey: 'cHVibGlj',
    counter: 0,
    transports: ['internal'],
    created_at: '2026-12-19T00:00:00.000Z'
  });
  const options = await app.request(jsonRequest('/api/auth/passkey/login/options', 'POST', {}, undefined, '10.0.0.10'));
  assert.equal(options.status, 200);
  const body = (await options.json()) as { challenge: string; allowCredentials: Array<{ id: string }> };
  assert.ok(body.challenge.length > 10);
  assert.equal(body.allowCredentials[0].id, 'cred-1');
  assert.ok(options.headers.getSetCookie().some((value) => value.startsWith('sakoo_webauthn=')));

  const deniedRegister = await app.request(jsonRequest('/api/auth/passkey/register/options', 'POST', {}));
  assert.equal(deniedRegister.status, 401);
  const register = await app.request(jsonRequest('/api/auth/passkey/register/options', 'POST', {}, cookie, '10.0.0.11'));
  assert.equal(register.status, 200);
  const registerBody = (await register.json()) as { rp: { id: string }; excludeCredentials: Array<{ id: string }> };
  assert.equal(registerBody.rp.id, 'sakoo.test');
  assert.equal(registerBody.excludeCredentials[0].id, 'cred-1');
});

test('auth status hides unconfigured env names without leaking values', async () => {
  const { app } = setup();
  delete process.env.GROQ_API_KEY;
  process.env.SESSION_SECRET = 'short';
  const response = await app.request('https://sakoo.test/api/auth/status');
  const body = (await response.json()) as { configured: boolean; missing: string[] };
  assert.equal(body.configured, false);
  assert.ok(body.missing.includes('GROQ_API_KEY'));
  assert.ok(body.missing.some((name) => name.startsWith('SESSION_SECRET')));
  assert.equal(JSON.stringify(body).includes('short'), false);
});
