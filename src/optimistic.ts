import type { Transaction, TransactionInput } from './types';

export function tempId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `tmp-${crypto.randomUUID()}`;
  return `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function optimisticTransaction(input: TransactionInput): Transaction {
  return {
    id: tempId(),
    created_at: new Date().toISOString(),
    tx_date: input.date,
    type: input.type,
    amount: input.amount,
    category: input.category,
    note: input.note,
    merchant: input.merchant,
    source: input.source,
    receipt_file_id: '',
    receipt_url: '',
    subtotal: input.subtotal,
    tax: input.tax,
    discount: input.discount,
    items: input.items.map((item) => ({
      id: item.id ?? tempId(),
      name: item.name,
      qty: item.qty,
      unit_price: item.unit_price,
      line_total: item.line_total
    }))
  };
}
