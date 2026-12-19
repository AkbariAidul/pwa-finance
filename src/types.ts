export type TxType = 'expense' | 'income';
export type TxSource = 'manual' | 'text' | 'voice' | 'receipt';
export type CategoryType = 'expense' | 'income' | 'both';

export interface Category {
  nama: string;
  tipe: CategoryType;
}

export interface ItemDraft {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
  id?: string;
}

export interface Item extends ItemDraft {
  id: string;
}

export interface Transaction {
  id: string;
  created_at: string;
  tx_date: string;
  type: TxType;
  amount: number;
  category: string;
  note: string;
  merchant: string;
  source: TxSource;
  receipt_file_id: string;
  receipt_url: string;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  items: Item[];
}

export interface Draft {
  key: string;
  type: TxType;
  amount: number;
  category: string;
  date: string;
  note: string;
  merchant: string;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  items: ItemDraft[];
  source: TxSource;
  receiptImage?: string;
}

export interface ParsedDraft {
  type: TxType;
  amount: number;
  category: string;
  date: string;
  note: string;
  merchant: string;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  items: ItemDraft[];
}

export interface ParseResponse {
  transactions: ParsedDraft[];
  clarification: string | null;
  source: TxSource;
}

export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
  missing: string[];
  hasPasskey: boolean;
  passkeyCount: number;
}

export interface TransactionInput {
  type: TxType;
  amount: number;
  category: string;
  date: string;
  note: string;
  merchant: string;
  source: TxSource;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  items: ItemDraft[];
}

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
