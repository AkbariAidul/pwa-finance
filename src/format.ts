import type { Category, Draft, ItemDraft, TxType } from './types';

const numberFormatter = new Intl.NumberFormat('id-ID');

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.round(value));
}

export function formatRupiah(value: number): string {
  const rounded = Math.round(value);
  return rounded < 0 ? `-Rp ${numberFormatter.format(Math.abs(rounded))}` : `Rp ${numberFormatter.format(rounded)}`;
}

export function currencyInputValue(value: number): string {
  return value > 0 ? numberFormatter.format(Math.round(value)) : '';
}

export function parseCurrencyInput(value: string): number {
  const digits = value.replace(/\D/g, '').slice(0, 13);
  return digits ? Number(digits) : 0;
}

export function parseDecimalInput(value: string): number {
  const normalized = value.replace(',', '.').replace(/[^\d.]/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function todayLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  const date = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function dateHuman(dateString: string): string {
  const today = todayLocal();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;
  if (dateString === today) return 'Hari ini';
  if (dateString === yesterday) return 'Kemarin';
  const date = new Date(`${dateString}T12:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
  }).format(date);
}

export function dateLong(dateString: string): string {
  const date = new Date(`${dateString}T12:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(date);
}

export function allowedCategories(categories: Category[], type: TxType): Category[] {
  return categories.filter((category) => category.tipe === 'both' || category.tipe === type);
}

export function defaultCategory(categories: Category[], type: TxType): string {
  const allowed = allowedCategories(categories, type);
  return allowed.find((category) => category.nama.toLowerCase() === 'lainnya')?.nama ?? allowed[0]?.nama ?? 'Lainnya';
}

export function categoryTone(name: string): number {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return hash % 6;
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'voice':
      return 'Suara';
    case 'receipt':
      return 'Struk';
    case 'text':
      return 'Teks AI';
    default:
      return 'Manual';
  }
}

export function draftMismatch(draft: Draft): number | null {
  if (!draft.items.length) return null;
  const itemsTotal = draft.items.reduce((sum, item) => sum + item.line_total, 0);
  const expected = itemsTotal + (draft.tax ?? 0) - (draft.discount ?? 0);
  const difference = expected - draft.amount;
  return Math.abs(difference) > 100 ? difference : null;
}

export function updatedItem(item: ItemDraft, patch: Partial<ItemDraft>, recalculate: boolean): ItemDraft {
  const next = { ...item, ...patch };
  if (recalculate) {
    next.line_total = Math.round(next.qty * next.unit_price);
  }
  return next;
}
