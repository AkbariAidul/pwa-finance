import { DEFAULT_CATEGORIES } from './constants.js';
import { InputError } from './env.js';
import type { Category, CategoryType, ItemDraft, ParsedResult, TransactionDraft, TxSource, TxType } from './types.js';

export function todayJakarta(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function coerceNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let text = value.trim().replace(/rp\.?/i, '').replace(/\s/g, '');
  if (!text) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else {
    text = text.replace(/,/g, '');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundRupiah(value: number): number {
  return Math.round(value);
}

function nonNegativeInt(value: unknown): number | null {
  const parsed = coerceNumber(value);
  if (parsed === null || parsed < 0) return null;
  return roundRupiah(parsed);
}

function textValue(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeType(value: unknown): TxType {
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  return text === 'income' || text === 'pemasukan' || text === 'masuk' ? 'income' : 'expense';
}

function categoryAllowed(category: Category, type: TxType): boolean {
  return category.tipe === 'both' || (type === 'expense' ? category.tipe === 'expense' : category.tipe === 'income');
}

export function allowedCategories(categories: Category[], type: TxType): Category[] {
  const list = categories.length ? categories : DEFAULT_CATEGORIES;
  return list.filter((category) => categoryAllowed(category, type));
}

export function resolveCategory(raw: unknown, type: TxType, categories: Category[]): string {
  const list = categories.length ? categories : DEFAULT_CATEGORIES;
  const requested = textValue(raw, 60).toLowerCase();
  const match = list.find((category) => category.nama.toLowerCase() === requested && categoryAllowed(category, type));
  if (match) return match.nama;
  const fallback = list.find((category) => categoryAllowed(category, type) && category.nama.toLowerCase() === 'lainnya');
  if (fallback) return fallback.nama;
  return list.find((category) => categoryAllowed(category, type))?.nama ?? (type === 'income' ? 'Pemasukan Lain' : 'Lainnya');
}

export function normalizeItems(raw: unknown): ItemDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 100)
    .map((item): ItemDraft | null => {
      if (!item || typeof item !== 'object') return null;
      const source = item as Record<string, unknown>;
      const name = textValue(source.name, 160);
      if (!name) return null;
      const qtyRaw = coerceNumber(source.qty);
      const qty = qtyRaw && qtyRaw > 0 ? Math.round(qtyRaw * 1000) / 1000 : 1;
      const unitPrice = nonNegativeInt(source.unit_price) ?? 0;
      const lineTotal = nonNegativeInt(source.line_total) ?? roundRupiah(qty * unitPrice);
      return { name, qty, unit_price: unitPrice, line_total: lineTotal };
    })
    .filter((item): item is ItemDraft => item !== null);
}

function normalizeDraft(
  raw: unknown,
  categories: Category[],
  fallbackDate: string
): TransactionDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const amountRaw = coerceNumber(source.amount ?? source.total);
  if (amountRaw === null) return null;
  const amount = roundRupiah(amountRaw);
  if (amount <= 0) return null;
  const type = normalizeType(source.type);
  const rawDate = textValue(source.date ?? source.tx_date, 10);
  const date = isValidDate(rawDate) ? rawDate : fallbackDate;
  return {
    type,
    amount,
    category: resolveCategory(source.category, type, categories),
    date,
    note: textValue(source.note ?? source.description, 500),
    merchant: textValue(source.merchant ?? source.store, 120),
    subtotal: nonNegativeInt(source.subtotal),
    tax: nonNegativeInt(source.tax),
    discount: nonNegativeInt(source.discount),
    items: normalizeItems(source.items)
  };
}

export function normalizeParsed(raw: unknown, categories: Category[], fallbackDate = todayJakarta()): ParsedResult {
  let rawTransactions: unknown[] = [];
  let clarification: string | null = null;
  if (raw && typeof raw === 'object') {
    const root = raw as Record<string, unknown>;
    if (Array.isArray(root.transactions)) rawTransactions = root.transactions;
    else if (root.transaction && typeof root.transaction === 'object') rawTransactions = [root.transaction];
    else if ('amount' in root || 'total' in root) rawTransactions = [root];
    clarification = textValue(root.clarification, 500) || null;
  }
  const transactions = rawTransactions
    .map((item) => normalizeDraft(item, categories, fallbackDate))
    .filter((item): item is TransactionDraft => item !== null)
    .slice(0, 20);
  if (!transactions.length && !clarification) {
    clarification = 'Nominal atau transaksinya belum jelas. Coba tulis ulang, misalnya "makan siang 25rb".';
  }
  return { transactions, clarification };
}

const SOURCES: TxSource[] = ['manual', 'text', 'voice', 'receipt'];

export function draftFromClient(payload: unknown, categories: Category[]): TransactionDraft {
  if (!payload || typeof payload !== 'object') throw new InputError('Data transaksi tidak valid.');
  const source = payload as Record<string, unknown>;
  const typeRaw = source.type;
  if (typeRaw !== 'expense' && typeRaw !== 'income') throw new InputError('Tipe transaksi tidak valid.');
  const amountRaw = coerceNumber(source.amount);
  if (amountRaw === null) throw new InputError('Nominal tidak valid.');
  const amount = roundRupiah(amountRaw);
  if (amount <= 0 || amount > 1_000_000_000_000) throw new InputError('Nominal harus lebih dari 0 dan masuk akal.');
  const date = typeof source.date === 'string' && isValidDate(source.date) ? source.date : '';
  if (!date) throw new InputError('Tanggal tidak valid.');
  const note = textValue(source.note, 500);
  const merchant = textValue(source.merchant, 120);
  const subtotal = nonNegativeInt(source.subtotal);
  const tax = nonNegativeInt(source.tax);
  const discount = nonNegativeInt(source.discount);
  return {
    type: typeRaw,
    amount,
    category: resolveCategory(source.category, typeRaw, categories),
    date,
    note,
    merchant,
    subtotal,
    tax,
    discount,
    items: normalizeItems(source.items)
  };
}

export function sourceFromClient(value: unknown, fallback: TxSource): TxSource {
  return typeof value === 'string' && (SOURCES as string[]).includes(value) ? (value as TxSource) : fallback;
}

function matchesImageMagic(mime: string, buffer: Buffer): boolean {
  if (mime === 'image/jpeg') {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mime === 'image/webp') {
    return buffer.length > 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

export function decodeImageDataUrl(dataUrl: unknown): { mime: string; buffer: Buffer } {
  if (typeof dataUrl !== 'string') throw new InputError('Foto struk tidak ditemukan.');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new InputError('Format foto harus JPEG, PNG, atau WebP.');
  const mime = match[1];
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length) throw new InputError('Foto struk kosong.');
  if (buffer.length > 2_500_000) throw new InputError('Foto terlalu besar. Maksimal 2,5 MB.');
  if (!matchesImageMagic(mime, buffer)) throw new InputError('Isi file bukan gambar yang valid.');
  return { mime, buffer };
}

export function itemsMismatch(draft: Pick<TransactionDraft, 'amount' | 'items' | 'tax' | 'discount'>): boolean {
  if (!draft.items.length) return false;
  const itemsTotal = draft.items.reduce((total, item) => total + item.line_total, 0);
  const expected = itemsTotal + (draft.tax ?? 0) - (draft.discount ?? 0);
  return Math.abs(expected - draft.amount) > 100;
}

export function categoryTypeFromClient(value: unknown): CategoryType {
  if (value === 'expense' || value === 'income' || value === 'both') return value;
  throw new InputError('Tipe kategori tidak valid.');
}
