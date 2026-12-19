import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Category, Draft, ItemDraft } from '../types';
import {
  allowedCategories,
  categoryTone,
  currencyInputValue,
  defaultCategory,
  draftMismatch,
  formatRupiah,
  parseCurrencyInput,
  parseDecimalInput,
  updatedItem
} from '../format';
import { Icon } from '../icons';
import { ReceiptUpload } from './ReceiptUpload';

interface DraftCardProps {
  draft: Draft;
  index: number;
  total: number;
  categories: Category[];
  saving: boolean;
  onChange: (patch: Partial<Draft>) => void;
  onRemove: () => void;
  onSave: () => void;
}

export function DraftCard({ draft, index, total, categories, saving, onChange, onRemove, onSave }: DraftCardProps) {
  const [receiptBusy, setReceiptBusy] = useState(false);
  const allowed = allowedCategories(categories, draft.type);
  const mismatch = draftMismatch(draft);
  const hasBreakdown = draft.items.length > 0 || draft.subtotal !== null || draft.tax !== null || draft.discount !== null;
  const busy = saving || receiptBusy;

  const changeType = (nextType: Draft['type']) => {
    if (nextType === draft.type) return;
    const nextAllowed = allowedCategories(categories, nextType);
    const keep = nextAllowed.some((category) => category.nama === draft.category);
    onChange({ type: nextType, category: keep ? draft.category : defaultCategory(categories, nextType) });
  };

  const changeItem = (itemIndex: number, patch: Partial<ItemDraft>, recalculate = false) => {
    onChange({
      items: draft.items.map((item, current) =>
        current === itemIndex ? updatedItem(item, patch, recalculate) : item
      )
    });
  };

  const addItem = () => {
    onChange({ items: [...draft.items, { name: '', qty: 1, unit_price: 0, line_total: 0 }] });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) onSave();
  };

  const sourceIcon = draft.source === 'receipt' ? 'receipt' : draft.source === 'voice' ? 'mic' : 'sparkles';

  return (
    <article className="draft-card">
      <div className="draft-head">
        <div className="draft-title">
          <span className={`source-chip source-chip--${draft.source}`}>
            <Icon name={sourceIcon} size={14} />
            {draft.source === 'receipt' ? 'Struk' : draft.source === 'voice' ? 'Suara' : 'Teks AI'}
          </span>
          <strong>{total > 1 ? `Transaksi ${index + 1} dari ${total}` : 'Perlu dicek dulu'}</strong>
        </div>
        <button type="button" className="icon-button" onClick={onRemove} aria-label="Buang transaksi ini" title="Buang">
          <Icon name="close" size={18} />
        </button>
      </div>

      <form onSubmit={submit} className="draft-form">
        <div className="draft-type-row">
          <div className="segmented segmented--type" role="group" aria-label="Tipe transaksi">
            <button
              type="button"
              className={draft.type === 'expense' ? 'is-active' : ''}
              onClick={() => changeType('expense')}
              aria-pressed={draft.type === 'expense'}
            >
              Pengeluaran
            </button>
            <button
              type="button"
              className={draft.type === 'income' ? 'is-active' : ''}
              onClick={() => changeType('income')}
              aria-pressed={draft.type === 'income'}
            >
              Pemasukan
            </button>
          </div>
        </div>

        <div className="field-grid">
          <label className="field field--amount">
            <span>Nominal</span>
            <div className="amount-input">
              <span>Rp</span>
              <input
                type="text"
                inputMode="numeric"
                value={currencyInputValue(draft.amount)}
                onChange={(event) => onChange({ amount: parseCurrencyInput(event.target.value) })}
                placeholder="0"
                aria-label="Nominal"
                required
              />
            </div>
          </label>
          <label className="field">
            <span>Kategori</span>
            <select
              value={draft.category}
              onChange={(event) => onChange({ category: event.target.value })}
              aria-label="Kategori"
            >
              {allowed.map((category) => (
                <option key={category.nama} value={category.nama}>
                  {category.nama}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Tanggal</span>
            <input
              type="date"
              value={draft.date}
              onChange={(event) => onChange({ date: event.target.value })}
              aria-label="Tanggal"
              required
            />
          </label>
          <label className="field">
            <span>Merchant</span>
            <input
              type="text"
              value={draft.merchant}
              onChange={(event) => onChange({ merchant: event.target.value })}
              placeholder="Opsional"
              maxLength={120}
            />
          </label>
          <label className="field field--wide">
            <span>Catatan</span>
            <input
              type="text"
              value={draft.note}
              onChange={(event) => onChange({ note: event.target.value })}
              placeholder="Contoh: makan siang bareng tim"
              maxLength={500}
            />
          </label>
        </div>

        <div className="receipt-field">
          <div className="receipt-field-head">
            <strong>{draft.source === 'receipt' ? 'Foto struk' : 'Foto struk (opsional)'}</strong>
            <span>
              {draft.source === 'receipt'
                ? 'Foto dari tab Struk yang dianalisa.'
                : 'Lampirkan foto struk ke transaksi ini.'}
            </span>
          </div>
          <ReceiptUpload
            value={draft.receiptImage}
            onChange={(image) => onChange({ receiptImage: image })}
            label="Upload foto struk"
            hint="JPEG, PNG, atau WebP. Opsional."
            removable={draft.source !== 'receipt'}
            compact
            disabled={saving}
            onBusyChange={setReceiptBusy}
          />
        </div>

        {hasBreakdown && (
          <div className="breakdown-box">
            <div className="breakdown-head">
              <span>Rincian item</span>
              {draft.items.length > 0 && <span className="count-pill">{draft.items.length} item</span>}
            </div>
            {draft.items.length > 0 && (
              <div className="item-editor">
                {draft.items.map((item, itemIndex) => (
                  <div className="item-edit-row" key={itemIndex}>
                    <div className="item-name-row">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(event) => changeItem(itemIndex, { name: event.target.value })}
                        placeholder="Nama item"
                        aria-label={`Nama item ${itemIndex + 1}`}
                      />
                      <button
                        type="button"
                        className="item-remove"
                        onClick={() => onChange({ items: draft.items.filter((_, i) => i !== itemIndex) })}
                        aria-label={`Hapus item ${itemIndex + 1}`}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </div>
                    <div className="item-numbers-row">
                      <label>
                        <span>Qty</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0.001"
                          step="any"
                          value={item.qty}
                          onChange={(event) =>
                            changeItem(itemIndex, { qty: parseDecimalInput(event.target.value) || 1 }, true)
                          }
                          aria-label={`Jumlah item ${itemIndex + 1}`}
                        />
                      </label>
                      <span className="times">×</span>
                      <label>
                        <span>Harga</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={currencyInputValue(item.unit_price)}
                          onChange={(event) =>
                            changeItem(itemIndex, { unit_price: parseCurrencyInput(event.target.value) }, true)
                          }
                          aria-label={`Harga satuan item ${itemIndex + 1}`}
                        />
                      </label>
                      <strong className="item-subtotal">{formatRupiah(item.line_total)}</strong>
                    </div>
                  </div>
                ))}
                <button type="button" className="text-button" onClick={addItem}>
                  <Icon name="plus" size={15} /> Tambah item
                </button>
              </div>
            )}
            {(draft.subtotal !== null || draft.tax !== null || draft.discount !== null) && (
              <dl className="breakdown-totals">
                {draft.subtotal !== null && (
                  <div>
                    <dt>Subtotal</dt>
                    <dd>{formatRupiah(draft.subtotal)}</dd>
                  </div>
                )}
                {draft.tax !== null && draft.tax > 0 && (
                  <div>
                    <dt>Pajak</dt>
                    <dd>{formatRupiah(draft.tax)}</dd>
                  </div>
                )}
                {draft.discount !== null && draft.discount > 0 && (
                  <div>
                    <dt>Diskon</dt>
                    <dd>−{formatRupiah(draft.discount)}</dd>
                  </div>
                )}
              </dl>
            )}
            {mismatch !== null && (
              <div className="inline-warning" role="status">
                <Icon name="alert" size={16} />
                <span>
                  Total item berbeda {formatRupiah(Math.abs(mismatch))} dari nominal. Cek lagi sebelum simpan.
                </span>
              </div>
            )}
          </div>
        )}

        <div className="draft-actions">
          <button type="button" className="button button--ghost" onClick={onRemove} disabled={busy}>
            Buang
          </button>
          <button type="submit" className="button button--primary" disabled={busy || draft.amount <= 0}>
            {saving ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={18} />}
            {saving ? 'Menyimpan...' : 'Simpan transaksi'}
          </button>
        </div>
      </form>
    </article>
  );
}
