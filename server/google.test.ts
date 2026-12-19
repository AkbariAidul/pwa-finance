import test from 'node:test';
import assert from 'node:assert/strict';
import {
  credentialFromRow,
  credentialToRow,
  itemFromRow,
  itemToRow,
  transactionFromRow,
  transactionToRow
} from './google.js';
import type { Item, StoredCredential, Transaction } from './types.js';

const transaction: Transaction = {
  id: 'tx-1',
  created_at: '2026-12-19T03:04:05.000Z',
  tx_date: '2026-12-18',
  type: 'income',
  amount: 5000000,
  category: 'Gaji',
  note: 'gaji desember',
  merchant: 'Kantor',
  source: 'text',
  receipt_file_id: '',
  receipt_url: '',
  subtotal: null,
  tax: null,
  discount: null,
  items: []
};

test('transaction row round-trips all 14 columns', () => {
  const row = transactionToRow(transaction);
  assert.equal(row.length, 14);
  assert.equal(row[9], '');
  assert.equal(row[11], '');
  assert.deepEqual(transactionFromRow(row, []), transaction);
});

test('transaction row keeps breakdown values and normalizes bad enums', () => {
  const row = transactionToRow({
    ...transaction,
    subtotal: 25000,
    tax: 2500,
    discount: 1000,
    receipt_file_id: 'file-1',
    receipt_url: 'https://drive.google.com/file/d/file-1/view'
  });
  const parsed = transactionFromRow(row, []);
  assert.equal(parsed?.subtotal, 25000);
  assert.equal(parsed?.tax, 2500);
  assert.equal(parsed?.discount, 1000);
  assert.equal(parsed?.receipt_file_id, 'file-1');

  const oddRow = [...row];
  oddRow[3] = 'aneh';
  oddRow[8] = 'sms';
  oddRow[4] = 'bukan angka';
  const fallback = transactionFromRow(oddRow, []);
  assert.equal(fallback?.type, 'expense');
  assert.equal(fallback?.source, 'manual');
  assert.equal(fallback?.amount, 0);
  assert.equal(transactionFromRow([''], []), null);
  assert.equal(transactionFromRow([], []), null);
});

test('item row round-trips and rejects incomplete rows', () => {
  const item: Item = { id: 'item-1', name: 'Kopi susu', qty: 2, unit_price: 18000, line_total: 36000 };
  const row = itemToRow(item, 'tx-1');
  assert.deepEqual(row, ['item-1', 'tx-1', 'Kopi susu', '2', '18000', '36000']);
  assert.deepEqual(itemFromRow(row), { transactionId: 'tx-1', item });

  const zeroQty = itemFromRow(['item-2', 'tx-1', 'Roti', '0', '5000', '0']);
  assert.equal(zeroQty?.item.qty, 1);
  assert.equal(itemFromRow(['', 'tx-1', 'X', '1', '1', '1']), null);
  assert.equal(itemFromRow(['item-3', '', 'X', '1', '1', '1']), null);
});

test('credential row round-trips transports and tolerates broken JSON', () => {
  const credential: StoredCredential = {
    id: 'cred-1',
    publicKey: 'cHVibGlj',
    counter: 7,
    transports: ['internal', 'hybrid'],
    created_at: '2026-12-19T00:00:00.000Z'
  };
  const row = credentialToRow(credential);
  assert.equal(row[3], '["internal","hybrid"]');
  assert.deepEqual(credentialFromRow(row), credential);

  const broken = [...row];
  broken[3] = '{oops';
  assert.deepEqual(credentialFromRow(broken)?.transports, []);
  assert.equal(credentialFromRow(['', 'x', '0', '[]', '']), null);
});
