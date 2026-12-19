import type { Category } from './types.js';

export const DEFAULT_CATEGORIES: Category[] = [
  { nama: 'Makan', tipe: 'expense' },
  { nama: 'Transport', tipe: 'expense' },
  { nama: 'Tagihan', tipe: 'expense' },
  { nama: 'Belanja', tipe: 'expense' },
  { nama: 'Hiburan', tipe: 'expense' },
  { nama: 'Kesehatan', tipe: 'expense' },
  { nama: 'Pendidikan', tipe: 'expense' },
  { nama: 'Lainnya', tipe: 'both' },
  { nama: 'Gaji', tipe: 'income' },
  { nama: 'Bonus', tipe: 'income' },
  { nama: 'Pemasukan Lain', tipe: 'income' }
];

export const SHEET_HEADERS = {
  Transaksi: [
    'id',
    'created_at',
    'tx_date',
    'type',
    'amount',
    'category',
    'note',
    'merchant',
    'source',
    'receipt_file_id',
    'receipt_url',
    'subtotal',
    'tax',
    'discount'
  ],
  Item: ['id', 'transaction_id', 'name', 'qty', 'unit_price', 'line_total'],
  Kategori: ['nama', 'tipe'],
  Auth: ['credential_id', 'public_key', 'counter', 'transports', 'created_at']
} as const;
