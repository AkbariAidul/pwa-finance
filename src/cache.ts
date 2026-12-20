import type { AuthStatus, Category, Transaction } from './types';

const STATUS_KEY = 'sakoo:status:v1';
const DATA_KEY = 'sakoo:data:v1';

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Cache is best-effort when storage is full or disabled.
  }
}

export function readStatusCache(): AuthStatus | null {
  const value = readJson(STATUS_KEY);
  if (!value || typeof value !== 'object') return null;
  const status = value as AuthStatus;
  if (typeof status.configured !== 'boolean' || typeof status.authenticated !== 'boolean') return null;
  if (typeof status.hasPasskey !== 'boolean' || typeof status.passkeyCount !== 'number') return null;
  if (!Array.isArray(status.missing)) return null;
  // Cached state may only feed lock/login screens, never expose data before a live check.
  if (status.configured && status.authenticated && !status.hasPasskey) return null;
  return status;
}

export function writeStatusCache(status: AuthStatus): void {
  writeJson(STATUS_KEY, status);
}

export function clearStatusCache(): void {
  writeJson(STATUS_KEY, null);
}

export interface DataCache {
  transactions: Transaction[];
  categories: Category[];
}

export function readDataCache(): DataCache | null {
  const value = readJson(DATA_KEY);
  if (!value || typeof value !== 'object') return null;
  const data = value as DataCache;
  if (!Array.isArray(data.transactions) || !Array.isArray(data.categories)) return null;
  return data;
}

export function writeDataCache(data: DataCache): void {
  writeJson(DATA_KEY, data);
}

export function clearDataCache(): void {
  writeJson(DATA_KEY, null);
}
