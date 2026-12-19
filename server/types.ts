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

export interface TransactionDraft {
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

export interface ParsedResult {
  transactions: TransactionDraft[];
  clarification: string | null;
}

export interface StoredCredential {
  id: string;
  publicKey: string;
  counter: number;
  transports: string[];
  created_at: string;
}
