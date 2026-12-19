import test from 'node:test';
import assert from 'node:assert/strict';
import { InputError } from './env.js';
import { DEFAULT_CATEGORIES } from './constants.js';
import {
  allowedCategories,
  coerceNumber,
  decodeImageDataUrl,
  draftFromClient,
  isValidDate,
  itemsMismatch,
  normalizeItems,
  normalizeParsed,
  resolveCategory,
  sourceFromClient
} from './validate.js';

test('coerceNumber understands Indonesian and plain formats', () => {
  assert.equal(coerceNumber('25.000'), 25000);
  assert.equal(coerceNumber('1.250,50'), 1250.5);
  assert.equal(coerceNumber('Rp 25.000'), 25000);
  assert.equal(coerceNumber('25,000'), 25000);
  assert.equal(coerceNumber(12.5), 12.5);
  assert.equal(coerceNumber('abc'), null);
  assert.equal(coerceNumber(''), null);
  assert.equal(coerceNumber(undefined), null);
  assert.equal(coerceNumber(NaN), null);
});

test('isValidDate rejects impossible dates', () => {
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-29'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('26-01-01'), false);
  assert.equal(isValidDate('2026-1-1'), false);
});

test('resolveCategory only accepts categories matching the transaction type', () => {
  const categories = [
    { nama: 'Makan', tipe: 'expense' as const },
    { nama: 'Gaji', tipe: 'income' as const },
    { nama: 'Lainnya', tipe: 'both' as const }
  ];
  assert.equal(resolveCategory('makan', 'expense', categories), 'Makan');
  assert.equal(resolveCategory('Gaji', 'expense', categories), 'Lainnya');
  assert.equal(resolveCategory('Gaji', 'income', categories), 'Gaji');
  assert.equal(resolveCategory('Tidak Ada', 'income', categories), 'Lainnya');
  assert.deepEqual(
    allowedCategories(categories, 'expense').map((category) => category.nama),
    ['Makan', 'Lainnya']
  );
  assert.equal(resolveCategory('Gaji', 'income', []), 'Gaji');
  assert.equal(DEFAULT_CATEGORIES.some((category) => category.nama === 'Lainnya' && category.tipe === 'both'), true);
});

test('normalizeItems drops nameless rows and fills safe defaults', () => {
  const items = normalizeItems([
    { name: '  Kopi ', qty: '2', unit_price: '15.000', line_total: '30000' },
    { name: '', qty: 1, unit_price: 1000 },
    { name: 'Roti', qty: 0 },
    { name: 'Teh', qty: 2, unit_price: 5000 },
    'bukan objek',
    null
  ]);
  assert.deepEqual(items, [
    { name: 'Kopi', qty: 2, unit_price: 15000, line_total: 30000 },
    { name: 'Roti', qty: 1, unit_price: 0, line_total: 0 },
    { name: 'Teh', qty: 2, unit_price: 5000, line_total: 10000 }
  ]);
  assert.deepEqual(normalizeItems('nope'), []);
});

test('normalizeParsed handles array, single transaction and clarification', () => {
  const parsed = normalizeParsed(
    {
      transactions: [
        { type: 'expense', amount: '25.000', category: 'Makan', date: '2026-12-18', note: ' siang ', items: [] },
        { type: 'pemasukan', total: 5000000, category: 'Gaji', date: 'bukan tanggal', merchant: 'Kantor' },
        { type: 'expense', amount: 0 },
        { type: 'expense', amount: -100 }
      ],
      clarification: ''
    },
    DEFAULT_CATEGORIES,
    '2026-12-19'
  );
  assert.equal(parsed.clarification, null);
  assert.equal(parsed.transactions.length, 2);
  assert.deepEqual(parsed.transactions[0], {
    type: 'expense',
    amount: 25000,
    category: 'Makan',
    date: '2026-12-18',
    note: 'siang',
    merchant: '',
    subtotal: null,
    tax: null,
    discount: null,
    items: []
  });
  assert.equal(parsed.transactions[1].type, 'income');
  assert.equal(parsed.transactions[1].amount, 5000000);
  assert.equal(parsed.transactions[1].date, '2026-12-19');
  assert.equal(parsed.transactions[1].category, 'Gaji');
  assert.equal(parsed.transactions[1].merchant, 'Kantor');
});

test('normalizeParsed returns clarification when nothing usable', () => {
  assert.match(String(normalizeParsed({ transactions: [] }, DEFAULT_CATEGORIES).clarification), /belum jelas/);
  assert.equal(normalizeParsed({ clarification: 'Berapa totalnya?' }, DEFAULT_CATEGORIES).clarification, 'Berapa totalnya?');
  const single = normalizeParsed({ transaction: { amount: 10000, type: 'expense' } }, DEFAULT_CATEGORIES, '2026-12-19');
  assert.equal(single.transactions.length, 1);
  assert.equal(single.transactions[0].amount, 10000);
});

test('draftFromClient validates core fields and falls back category', () => {
  const draft = draftFromClient(
    {
      type: 'expense',
      amount: '15000',
      category: 'Gaji',
      date: '2026-12-19',
      note: 'kopi',
      merchant: 'Warung',
      subtotal: 15000,
      tax: 0,
      discount: null,
      items: [{ name: 'Kopi', qty: 1, unit_price: 15000 }]
    },
    DEFAULT_CATEGORIES
  );
  assert.equal(draft.category, 'Lainnya');
  assert.equal(draft.amount, 15000);
  assert.equal(draft.items[0].line_total, 15000);
  assert.equal(draft.discount, null);

  const bad = { type: 'expense', amount: 1000, category: 'Makan', date: '2026-12-19' };
  assert.throws(() => draftFromClient({ ...bad, type: 'transfer' }, DEFAULT_CATEGORIES), InputError);
  assert.throws(() => draftFromClient({ ...bad, amount: 0 }, DEFAULT_CATEGORIES), InputError);
  assert.throws(() => draftFromClient({ ...bad, amount: 2_000_000_000_000 }, DEFAULT_CATEGORIES), InputError);
  assert.throws(() => draftFromClient({ ...bad, date: '2026-02-30' }, DEFAULT_CATEGORIES), InputError);
  assert.throws(() => draftFromClient(null, DEFAULT_CATEGORIES), InputError);
});

test('sourceFromClient keeps known sources only', () => {
  assert.equal(sourceFromClient('receipt', 'manual'), 'receipt');
  assert.equal(sourceFromClient('voice', 'manual'), 'voice');
  assert.equal(sourceFromClient('evil', 'text'), 'text');
  assert.equal(sourceFromClient(undefined, 'manual'), 'manual');
});

test('itemsMismatch uses tolerance of 100 rupiah and accounts for tax/discount', () => {
  const items = [{ name: 'A', qty: 1, unit_price: 10000, line_total: 10000 }];
  assert.equal(itemsMismatch({ amount: 10000, items, tax: null, discount: null }), false);
  assert.equal(itemsMismatch({ amount: 10099, items, tax: null, discount: null }), false);
  assert.equal(itemsMismatch({ amount: 10101, items, tax: null, discount: null }), true);
  assert.equal(itemsMismatch({ amount: 11100, items, tax: 1100, discount: null }), false);
  assert.equal(itemsMismatch({ amount: 9000, items, tax: null, discount: 1000 }), false);
  assert.equal(itemsMismatch({ amount: 9999, items: [], tax: null, discount: null }), false);
});

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

test('decodeImageDataUrl accepts matching magic bytes and rejects fakes', () => {
  const jpeg = decodeImageDataUrl(`data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`);
  assert.equal(jpeg.mime, 'image/jpeg');
  assert.deepEqual(jpeg.buffer, JPEG_BYTES);
  const png = decodeImageDataUrl(`data:image/png;base64,${PNG_BYTES.toString('base64')}`);
  assert.equal(png.mime, 'image/png');

  assert.throws(() => decodeImageDataUrl(`data:image/png;base64,${JPEG_BYTES.toString('base64')}`), InputError);
  assert.throws(() => decodeImageDataUrl(`data:image/gif;base64,${JPEG_BYTES.toString('base64')}`), InputError);
  assert.throws(() => decodeImageDataUrl('data:image/jpeg;base64,'), InputError);
  assert.throws(() => decodeImageDataUrl(undefined), InputError);
  const huge = `data:image/jpeg;base64,${Buffer.concat([JPEG_BYTES, Buffer.alloc(2_500_000)]).toString('base64')}`;
  assert.throws(() => decodeImageDataUrl(huge), InputError);
});
