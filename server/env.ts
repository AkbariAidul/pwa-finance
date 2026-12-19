export class ConfigError extends Error {}
export class AiError extends Error {}
export class InputError extends Error {}
export class NotFoundError extends Error {}

const REQUIRED_ENV = [
  'SESSION_SECRET',
  'PIN_HASH',
  'GROQ_API_KEY',
  'GROQ_MODEL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REFRESH_TOKEN',
  'SPREADSHEET_ID'
] as const;

export type RequiredEnv = (typeof REQUIRED_ENV)[number];

export function missingConfig(): string[] {
  const missing: string[] = REQUIRED_ENV.filter((key) => !process.env[key]?.trim());
  if (!missing.includes('SESSION_SECRET') && (process.env.SESSION_SECRET ?? '').length < 32) {
    missing.push('SESSION_SECRET (min 32 karakter)');
  }
  return missing;
}

export function isConfigured(): boolean {
  return missingConfig().length === 0;
}

export function requireEnv(name: RequiredEnv): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ConfigError(`Env ${name} belum diisi.`);
  return value;
}

export function optionalEnv(name: string): string {
  return process.env[name]?.trim() ?? '';
}

export function originFromRequest(requestUrl: string): string {
  const configured = process.env.APP_ORIGIN?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  return new URL(requestUrl).origin;
}
