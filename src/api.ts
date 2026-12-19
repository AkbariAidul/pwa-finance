import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from '@simplewebauthn/browser';
import type {
  AuthStatus,
  Category,
  CategoryType,
  ParseResponse,
  Transaction,
  TransactionInput,
  TxSource
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const PUBLIC_AUTH_PATHS = new Set([
  '/api/auth/status',
  '/api/auth/pin',
  '/api/auth/logout',
  '/api/auth/passkey/login/options',
  '/api/auth/passkey/login/verify'
]);

interface RequestOptions {
  method?: string;
  body?: unknown;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
  } catch {
    throw new ApiError('Tidak bisa terhubung ke server. Cek koneksi internet.', 0, 'network');
  }

  const text = await response.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = typeof data?.message === 'string' ? data.message : 'Permintaan gagal. Coba lagi.';
    const code = typeof data?.error === 'string' ? data.error : '';
    if (response.status === 401 && !PUBLIC_AUTH_PATHS.has(path)) {
      window.dispatchEvent(new Event('sakoo:unauthorized'));
    }
    throw new ApiError(message, response.status, code);
  }

  return data as T;
}

export const api = {
  status: () => request<AuthStatus>('/api/auth/status'),
  loginPin: (pin: string) => request<{ ok: true }>('/api/auth/pin', { method: 'POST', body: { pin } }),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  passkeyLoginOptions: () =>
    request<PublicKeyCredentialRequestOptionsJSON>('/api/auth/passkey/login/options', { method: 'POST' }),
  passkeyLoginVerify: (response: AuthenticationResponseJSON) =>
    request<{ verified: true }>('/api/auth/passkey/login/verify', { method: 'POST', body: response }),
  passkeyRegisterOptions: () =>
    request<import('@simplewebauthn/browser').PublicKeyCredentialCreationOptionsJSON>(
      '/api/auth/passkey/register/options',
      { method: 'POST' }
    ),
  passkeyRegisterVerify: (response: RegistrationResponseJSON) =>
    request<{ verified: true }>('/api/auth/passkey/register/verify', { method: 'POST', body: response }),
  transactions: () => request<{ transactions: Transaction[] }>('/api/transactions'),
  createTransaction: (body: { transaction: TransactionInput; receiptImage?: string }) =>
    request<{ transaction: Transaction }>('/api/transactions', { method: 'POST', body }),
  updateTransaction: (id: string, transaction: Partial<TransactionInput>) =>
    request<{ transaction: Transaction }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { transaction }
    }),
  deleteTransaction: (id: string) =>
    request<{ ok: true }>(`/api/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  categories: () => request<{ categories: Category[] }>('/api/categories'),
  addCategory: (nama: string, tipe: CategoryType) =>
    request<{ category: Category }>('/api/categories', { method: 'POST', body: { nama, tipe } }),
  parseText: (text: string, source: Extract<TxSource, 'text' | 'voice'>) =>
    request<ParseResponse>('/api/parse', { method: 'POST', body: { text, source } }),
  parseReceipt: (image: string) => request<ParseResponse>('/api/receipt', { method: 'POST', body: { image } })
};
