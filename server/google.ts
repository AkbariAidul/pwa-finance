import { Readable } from 'node:stream';
import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { ConfigError, InputError, NotFoundError, optionalEnv, requireEnv } from './env.js';
import { DEFAULT_CATEGORIES, SHEET_HEADERS } from './constants.js';
import type { Store } from './store.js';
import type { Category, CategoryType, Item, StoredCredential, Transaction, TxSource, TxType } from './types.js';

type SheetName = keyof typeof SHEET_HEADERS;

function normalizeSpreadsheetId(raw: string): string {
  const match = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(raw);
  return match ? match[1] : raw;
}

function str(cell: unknown): string {
  return cell === null || cell === undefined ? '' : String(cell);
}

function num(cell: unknown): number {
  const parsed = Number(str(cell));
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNum(cell: unknown): number | null {
  const text = str(cell).trim();
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export function transactionToRow(tx: Transaction): string[] {
  return [
    tx.id,
    tx.created_at,
    tx.tx_date,
    tx.type,
    String(tx.amount),
    tx.category,
    tx.note,
    tx.merchant,
    tx.source,
    tx.receipt_file_id,
    tx.receipt_url,
    tx.subtotal === null ? '' : String(tx.subtotal),
    tx.tax === null ? '' : String(tx.tax),
    tx.discount === null ? '' : String(tx.discount)
  ];
}

export function transactionFromRow(row: unknown[], items: Item[]): Transaction | null {
  const id = str(row[0]).trim();
  if (!id) return null;
  const typeRaw = str(row[3]);
  const sourceRaw = str(row[8]);
  return {
    id,
    created_at: str(row[1]),
    tx_date: str(row[2]),
    type: (typeRaw === 'income' ? 'income' : 'expense') as TxType,
    amount: num(row[4]),
    category: str(row[5]),
    note: str(row[6]),
    merchant: str(row[7]),
    source: (['manual', 'text', 'voice', 'receipt'].includes(sourceRaw) ? sourceRaw : 'manual') as TxSource,
    receipt_file_id: str(row[9]),
    receipt_url: str(row[10]),
    subtotal: nullableNum(row[11]),
    tax: nullableNum(row[12]),
    discount: nullableNum(row[13]),
    items
  };
}

export function itemToRow(item: Item, transactionId: string): string[] {
  return [item.id, transactionId, item.name, String(item.qty), String(item.unit_price), String(item.line_total)];
}

export function itemFromRow(row: unknown[]): { transactionId: string; item: Item } | null {
  const id = str(row[0]).trim();
  const transactionId = str(row[1]).trim();
  if (!id || !transactionId) return null;
  return {
    transactionId,
    item: {
      id,
      name: str(row[2]),
      qty: num(row[3]) || 1,
      unit_price: num(row[4]),
      line_total: num(row[5])
    }
  };
}

export function credentialToRow(credential: StoredCredential): string[] {
  return [
    credential.id,
    credential.publicKey,
    String(credential.counter),
    JSON.stringify(credential.transports),
    credential.created_at
  ];
}

export function credentialFromRow(row: unknown[]): StoredCredential | null {
  const id = str(row[0]).trim();
  const publicKey = str(row[1]).trim();
  if (!id || !publicKey) return null;
  let transports: string[] = [];
  try {
    const parsed = JSON.parse(str(row[3]));
    if (Array.isArray(parsed)) transports = parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    transports = [];
  }
  return {
    id,
    publicKey,
    counter: num(row[2]),
    transports,
    created_at: str(row[4])
  };
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleStore implements Store {
  private readonly spreadsheetId: string;
  private readonly sheets;
  private readonly drive;
  private schemaPromise: Promise<void> | null = null;
  private readonly folderCache = new Map<string, string>();
  private credentialsCache: { expires: number; promise: Promise<StoredCredential[]> } | null = null;
  private categoriesCache: { expires: number; promise: Promise<Category[]> } | null = null;

  constructor() {
    const clientId = requireEnv('GOOGLE_CLIENT_ID');
    const clientSecret = requireEnv('GOOGLE_CLIENT_SECRET');
    const refreshToken = requireEnv('GOOGLE_REFRESH_TOKEN');
    this.spreadsheetId = normalizeSpreadsheetId(requireEnv('SPREADSHEET_ID'));
    const auth = new google.auth.OAuth2(clientId, clientSecret);
    auth.setCredentials({ refresh_token: refreshToken });
    const client = auth as OAuth2Client;
    this.sheets = google.sheets({ version: 'v4', auth: client });
    this.drive = google.drive({ version: 'v3', auth: client });
  }

  private ensureSchema(): Promise<void> {
    if (!this.schemaPromise) {
      this.schemaPromise = this.setupSchema().catch((error) => {
        this.schemaPromise = null;
        throw error;
      });
    }
    return this.schemaPromise;
  }

  private async setupSchema(): Promise<void> {
    const sheetNames = Object.keys(SHEET_HEADERS) as SheetName[];
    const meta = await this.sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId,
      fields: 'sheets.properties.title'
    });
    const existing = new Set((meta.data.sheets ?? []).map((sheet) => sheet.properties?.title ?? ''));
    const missing = sheetNames.filter((title) => !existing.has(title));
    if (missing.length) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: missing.map((title) => ({ addSheet: { properties: { title } } }))
        }
      });
    }

    const headerRanges = sheetNames.map(
      (title) => `${title}!A1:${String.fromCharCode(64 + SHEET_HEADERS[title].length)}1`
    );
    const batch = await this.sheets.spreadsheets.values.batchGet({
      spreadsheetId: this.spreadsheetId,
      ranges: [...headerRanges, 'Kategori!A2:B']
    });
    const valueRanges = batch.data.valueRanges ?? [];

    await Promise.all(
      sheetNames.map(async (title, index) => {
        const expected = [...SHEET_HEADERS[title]];
        const current = (valueRanges[index]?.values?.[0] ?? []).map(str);
        if (!current.length || current.every((cell) => !cell.trim())) {
          await this.sheets.spreadsheets.values.update({
            spreadsheetId: this.spreadsheetId,
            range: `${title}!A1`,
            valueInputOption: 'RAW',
            requestBody: { values: [expected] }
          });
          return;
        }
        const mismatch = expected.some((header, headerIndex) => current[headerIndex] !== header);
        if (mismatch) {
          throw new ConfigError(`Header sheet "${title}" berubah. Kembalikan urutan kolom seperti semula.`);
        }
      })
    );

    const categoryRows = valueRanges[sheetNames.length]?.values ?? [];
    if (!categoryRows.some((row) => str(row[0]).trim())) {
      await this.appendRows(
        'Kategori!A1',
        DEFAULT_CATEGORIES.map((category) => [category.nama, category.tipe])
      );
    }
  }

  private async readValues(range: string): Promise<unknown[][]> {
    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range
    });
    return response.data.values ?? [];
  }

  private async appendRows(range: string, rows: (string | number)[][]): Promise<void> {
    if (!rows.length) return;
    await this.sheets.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: rows }
    });
  }

  private async writeRow(range: string, values: (string | number)[]): Promise<void> {
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [values] }
    });
  }

  private async clearRow(range: string): Promise<void> {
    await this.sheets.spreadsheets.values.clear({
      spreadsheetId: this.spreadsheetId,
      range
    });
  }

  async listTransactions(): Promise<Transaction[]> {
    await this.ensureSchema();
    const [txRows, itemRows] = await Promise.all([this.readValues('Transaksi!A2:N'), this.readValues('Item!A2:F')]);
    const itemsByTx = new Map<string, Item[]>();
    for (const row of itemRows) {
      const parsed = itemFromRow(row);
      if (!parsed) continue;
      const list = itemsByTx.get(parsed.transactionId) ?? [];
      list.push(parsed.item);
      itemsByTx.set(parsed.transactionId, list);
    }
    return txRows
      .map((row) => {
        const id = str(row[0]).trim();
        return transactionFromRow(row, itemsByTx.get(id) ?? []);
      })
      .filter((tx): tx is Transaction => tx !== null)
      .sort((a, b) => (a.tx_date === b.tx_date ? b.created_at.localeCompare(a.created_at) : b.tx_date.localeCompare(a.tx_date)));
  }

  async addTransaction(tx: Transaction): Promise<void> {
    await this.ensureSchema();
    await this.appendRows('Transaksi!A1', [transactionToRow(tx)]);
    try {
      if (tx.items.length) {
        await this.appendRows(
          'Item!A1',
          tx.items.map((item) => itemToRow(item, tx.id))
        );
      }
    } catch (error) {
      // Keep Sheets consistent when item append fails after transaction append.
      try {
        const rows = await this.readValues('Transaksi!A2:A');
        const index = rows.findIndex((row) => str(row[0]).trim() === tx.id);
        if (index >= 0) await this.clearRow(`Transaksi!A${index + 2}:N${index + 2}`);
      } catch {
        // best-effort rollback
      }
      throw error;
    }
  }

  async updateTransaction(tx: Transaction): Promise<void> {
    await this.ensureSchema();
    const rows = await this.readValues('Transaksi!A2:A');
    const index = rows.findIndex((row) => str(row[0]).trim() === tx.id);
    if (index < 0) throw new NotFoundError('Transaksi tidak ditemukan.');
    await this.writeRow(`Transaksi!A${index + 2}:N${index + 2}`, transactionToRow(tx));
  }

  async deleteTransaction(tx: Transaction): Promise<void> {
    await this.ensureSchema();
    const txRows = await this.readValues('Transaksi!A2:A');
    const txIndex = txRows.findIndex((row) => str(row[0]).trim() === tx.id);
    if (txIndex < 0) throw new NotFoundError('Transaksi tidak ditemukan.');
    // shortcut: clear cells instead of deleteDimension to avoid row-shift races; sheet keeps blank gaps.
    await this.clearRow(`Transaksi!A${txIndex + 2}:N${txIndex + 2}`);
    const itemRows = await this.readValues('Item!A2:B');
    for (let index = 0; index < itemRows.length; index += 1) {
      if (str(itemRows[index][1]).trim() === tx.id) {
        await this.clearRow(`Item!A${index + 2}:F${index + 2}`);
      }
    }
    if (tx.receipt_file_id) {
      try {
        await this.trashFile(tx.receipt_file_id);
      } catch {
        console.warn('Gagal memindahkan foto struk ke trash Drive.');
      }
    }
  }

  async listCategories(): Promise<Category[]> {
    await this.ensureSchema();
    const now = Date.now();
    if (this.categoriesCache && this.categoriesCache.expires > now) {
      const cached = await this.categoriesCache.promise;
      return cached.map((category) => ({ ...category }));
    }
    const promise = this.readValues('Kategori!A2:B').then((rows) => {
      const categories: Category[] = [];
      for (const row of rows) {
        const nama = str(row[0]).trim();
        const tipeRaw = str(row[1]).trim();
        if (!nama) continue;
        if (tipeRaw !== 'expense' && tipeRaw !== 'income' && tipeRaw !== 'both') continue;
        categories.push({ nama, tipe: tipeRaw as CategoryType });
      }
      return categories.length ? categories : DEFAULT_CATEGORIES.map((category) => ({ ...category }));
    });
    const entry = { expires: now + 30_000, promise };
    this.categoriesCache = entry;
    try {
      const list = await promise;
      return list.map((category) => ({ ...category }));
    } catch (error) {
      if (this.categoriesCache === entry) this.categoriesCache = null;
      throw error;
    }
  }

  async addCategory(category: Category): Promise<void> {
    await this.ensureSchema();
    const existing = await this.listCategories();
    if (existing.some((item) => item.nama.toLowerCase() === category.nama.toLowerCase())) {
      throw new InputError('Kategori sudah ada.');
    }
    await this.appendRows('Kategori!A1', [[category.nama, category.tipe]]);
    this.categoriesCache = null;
  }

  async listCredentials(): Promise<StoredCredential[]> {
    await this.ensureSchema();
    const now = Date.now();
    if (this.credentialsCache && this.credentialsCache.expires > now) {
      const cached = await this.credentialsCache.promise;
      return cached.map((credential) => ({ ...credential, transports: [...credential.transports] }));
    }
    const promise = this.readValues('Auth!A2:E').then((rows) =>
      rows.map(credentialFromRow).filter((credential): credential is StoredCredential => credential !== null)
    );
    const entry = { expires: now + 30_000, promise };
    this.credentialsCache = entry;
    try {
      const list = await promise;
      return list.map((credential) => ({ ...credential, transports: [...credential.transports] }));
    } catch (error) {
      if (this.credentialsCache === entry) this.credentialsCache = null;
      throw error;
    }
  }

  async addCredential(credential: StoredCredential): Promise<void> {
    await this.ensureSchema();
    const existing = await this.listCredentials();
    if (existing.some((item) => item.id === credential.id)) {
      throw new InputError('Passkey sudah terdaftar.');
    }
    await this.appendRows('Auth!A1', [credentialToRow(credential)]);
    this.credentialsCache = null;
  }

  async updateCredentialCounter(id: string, counter: number): Promise<void> {
    await this.ensureSchema();
    const rows = await this.readValues('Auth!A2:A');
    const index = rows.findIndex((row) => str(row[0]).trim() === id);
    if (index < 0) throw new NotFoundError('Passkey tidak ditemukan.');
    await this.writeRow(`Auth!C${index + 2}`, [String(counter)]);
    this.credentialsCache = null;
  }

  private async getOrCreateFolder(name: string, parentId: string): Promise<string> {
    const cacheKey = `${parentId}/${name}`;
    const cached = this.folderCache.get(cacheKey);
    if (cached) return cached;
    const response = await this.drive.files.list({
      q: `name='${escapeDriveQuery(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parentId}' in parents`,
      fields: 'files(id)',
      spaces: 'drive',
      pageSize: 10
    });
    const existingId = response.data.files?.[0]?.id;
    if (existingId) {
      this.folderCache.set(cacheKey, existingId);
      return existingId;
    }
    const created = await this.drive.files.create({
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId]
      },
      fields: 'id'
    });
    const id = created.data.id;
    if (!id) throw new Error('Gagal membuat folder Drive.');
    this.folderCache.set(cacheKey, id);
    return id;
  }

  private async receiptFolder(txDate: string): Promise<string> {
    const rootName = optionalEnv('DRIVE_FOLDER_NAME') || 'pwa-finance';
    const root = await this.getOrCreateFolder(rootName, 'root');
    const receipts = await this.getOrCreateFolder('struk', root);
    return this.getOrCreateFolder(txDate.slice(0, 7) || 'lainnya', receipts);
  }

  async uploadReceipt(id: string, txDate: string, buffer: Buffer, mime: string): Promise<{ fileId: string; url: string }> {
    const parentId = await this.receiptFolder(txDate);
    const extension = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const created = await this.drive.files.create({
      requestBody: {
        name: `${id}.${extension}`,
        parents: [parentId]
      },
      media: {
        mimeType: mime,
        body: Readable.from([buffer])
      },
      fields: 'id, webViewLink'
    });
    const fileId = created.data.id;
    if (!fileId) throw new Error('Gagal menyimpan foto struk ke Drive.');
    return { fileId, url: created.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view` };
  }

  async trashFile(fileId: string): Promise<void> {
    await this.drive.files.update({
      fileId,
      requestBody: { trashed: true }
    });
  }
}

let cachedStore: GoogleStore | null = null;

export function getStore(): Store {
  if (!cachedStore) cachedStore = new GoogleStore();
  return cachedStore;
}
