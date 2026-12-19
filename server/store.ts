import type { Category, StoredCredential, Transaction } from './types.js';

export interface Store {
  listTransactions(): Promise<Transaction[]>;
  addTransaction(tx: Transaction): Promise<void>;
  updateTransaction(tx: Transaction): Promise<void>;
  deleteTransaction(tx: Transaction): Promise<void>;
  listCategories(): Promise<Category[]>;
  addCategory(category: Category): Promise<void>;
  listCredentials(): Promise<StoredCredential[]>;
  addCredential(credential: StoredCredential): Promise<void>;
  updateCredentialCounter(id: string, counter: number): Promise<void>;
  uploadReceipt(id: string, txDate: string, buffer: Buffer, mime: string): Promise<{ fileId: string; url: string }>;
  trashFile(fileId: string): Promise<void>;
}
