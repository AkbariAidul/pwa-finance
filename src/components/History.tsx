import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import {
  allowedCategories,
  categoryTone,
  currencyInputValue,
  dateHuman,
  dateLong,
  defaultCategory,
  formatNumber,
  formatRupiah,
  monthLabel,
  parseCurrencyInput,
  sourceLabel
} from '../format';
import { Icon } from '../icons';
import type { Category, Transaction, TxType } from '../types';

interface HistoryProps {
  transactions: Transaction[];
  categories: Category[];
  month: string;
  onUpdated: (transaction: Transaction) => void;
  onDeleted: (id: string) => void;
  onToast: (message: string, tone?: 'ok' | 'err') => void;
}

interface DetailSheetProps {
  transaction: Transaction;
  categories: Category[];
  onClose: () => void;
  onSaved: (transaction: Transaction) => void;
  onDeleted: (id: string) => void;
  onToast: (message: string, tone?: 'ok' | 'err') => void;
}

function DetailSheet({ transaction, categories, onClose, onSaved, onDeleted, onToast }: DetailSheetProps) {
  const [type, setType] = useState<TxType>(transaction.type);
  const [amount, setAmount] = useState(transaction.amount);
  const [category, setCategory] = useState(transaction.category);
  const [date, setDate] = useState(transaction.tx_date);
  const [note, setNote] = useState(transaction.note);
  const [merchant, setMerchant] = useState(transaction.merchant);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setType(transaction.type);
    setAmount(transaction.amount);
    setCategory(transaction.category);
    setDate(transaction.tx_date);
    setNote(transaction.note);
    setMerchant(transaction.merchant);
    setError('');
    setConfirmingDelete(false);
  }, [transaction]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const options = allowedCategories(categories, type);

  const changeType = (nextType: TxType) => {
    if (nextType === type) return;
    const nextOptions = allowedCategories(categories, nextType);
    const keep = nextOptions.some((option) => option.nama === category);
    setType(nextType);
    setCategory(keep ? category : defaultCategory(categories, nextType));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (amount <= 0) {
      setError('Nominal harus lebih dari 0.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await api.updateTransaction(transaction.id, {
        type,
        amount,
        category,
        date,
        note: note.trim(),
        merchant: merchant.trim()
      });
      onSaved(result.transaction);
      onToast('Perubahan tersimpan.');
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal menyimpan perubahan.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setError('');
    try {
      await api.deleteTransaction(transaction.id);
      onDeleted(transaction.id);
      onToast('Transaksi dihapus.');
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal menghapus transaksi.');
      setDeleting(false);
    }
  };

  const closeFromOverlay = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !saving && !deleting) onClose();
  };

  return createPortal(
    <div className="sheet-overlay" onMouseDown={closeFromOverlay}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="detail-sheet-title">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <p className="eyebrow">{dateLong(transaction.tx_date)}</p>
            <h2 id="detail-sheet-title">Detail transaksi</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup detail">
            <Icon name="close" size={20} />
          </button>
        </div>

        <form onSubmit={(event) => void save(event)} className="sheet-form">
          <div className="segmented segmented--type" role="group" aria-label="Tipe transaksi">
            <button
              type="button"
              className={type === 'expense' ? 'is-active' : ''}
              onClick={() => changeType('expense')}
              aria-pressed={type === 'expense'}
            >
              Pengeluaran
            </button>
            <button
              type="button"
              className={type === 'income' ? 'is-active' : ''}
              onClick={() => changeType('income')}
              aria-pressed={type === 'income'}
            >
              Pemasukan
            </button>
          </div>

          <div className="field-grid">
            <label className="field field--amount">
              <span>Nominal</span>
              <div className="amount-input">
                <span>Rp</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={currencyInputValue(amount)}
                  onChange={(event) => setAmount(parseCurrencyInput(event.target.value))}
                  required
                />
              </div>
            </label>
            <label className="field">
              <span>Kategori</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {options.map((option) => (
                  <option key={option.nama} value={option.nama}>
                    {option.nama}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tanggal</span>
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
            </label>
            <label className="field">
              <span>Merchant</span>
              <input
                type="text"
                value={merchant}
                onChange={(event) => setMerchant(event.target.value)}
                placeholder="Opsional"
                maxLength={120}
              />
            </label>
            <label className="field field--wide">
              <span>Catatan</span>
              <input
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Tambahkan catatan"
                maxLength={500}
              />
            </label>
          </div>

          {transaction.items.length > 0 && (
            <div className="detail-items">
              <div className="breakdown-head">
                <span>Rincian item</span>
                <span className="count-pill">{transaction.items.length} item</span>
              </div>
              <ul className="detail-item-list">
                {transaction.items.map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <span>
                        {formatNumber(item.qty)} × {formatRupiah(item.unit_price)}
                      </span>
                    </div>
                    <span>{formatRupiah(item.line_total)}</span>
                  </li>
                ))}
              </ul>
              {(transaction.subtotal !== null || transaction.tax !== null || transaction.discount !== null) && (
                <dl className="breakdown-totals">
                  {transaction.subtotal !== null && (
                    <div>
                      <dt>Subtotal</dt>
                      <dd>{formatRupiah(transaction.subtotal)}</dd>
                    </div>
                  )}
                  {transaction.tax !== null && transaction.tax > 0 && (
                    <div>
                      <dt>Pajak</dt>
                      <dd>{formatRupiah(transaction.tax)}</dd>
                    </div>
                  )}
                  {transaction.discount !== null && transaction.discount > 0 && (
                    <div>
                      <dt>Diskon</dt>
                      <dd>−{formatRupiah(transaction.discount)}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          )}

          <div className="detail-meta">
            <span>Dicatat dari {sourceLabel(transaction.source)}</span>
            {transaction.receipt_url && (
              <a href={transaction.receipt_url} target="_blank" rel="noreferrer" className="receipt-link">
                Lihat foto struk <Icon name="link" size={14} />
              </a>
            )}
          </div>

          {error && (
            <div className="notice notice--error" role="alert">
              <Icon name="alert" size={17} />
              <span>{error}</span>
            </div>
          )}

          {confirmingDelete ? (
            <div className="delete-confirm" role="group" aria-label="Konfirmasi hapus">
              <p>
                {transaction.receipt_file_id
                  ? 'Hapus transaksi ini? Rincian item ikut terhapus dan foto struk dipindah ke trash Drive.'
                  : 'Hapus transaksi ini? Rincian item ikut terhapus.'}
              </p>
              <div className="delete-confirm-actions">
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="button button--danger"
                  onClick={() => void remove()}
                  disabled={deleting}
                >
                  {deleting ? <span className="spinner" aria-hidden="true" /> : <Icon name="trash" size={17} />}
                  {deleting ? 'Menghapus...' : 'Ya, hapus'}
                </button>
              </div>
            </div>
          ) : (
            <div className="sheet-actions">
              <button
                type="button"
                className="button button--ghost button--danger-text"
                onClick={() => setConfirmingDelete(true)}
                disabled={saving}
              >
                <Icon name="trash" size={17} /> Hapus
              </button>
              <button type="submit" className="button button--primary" disabled={saving || amount <= 0}>
                {saving ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={18} />}
                {saving ? 'Menyimpan...' : 'Simpan perubahan'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>,
    document.body
  );
}

export function History({ transactions, categories, month, onUpdated, onDeleted, onToast }: HistoryProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TxType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = selectedId ? transactions.find((transaction) => transaction.id === selectedId) ?? null : null;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return transactions.filter((transaction) => {
      if (!transaction.tx_date.startsWith(month)) return false;
      if (typeFilter !== 'all' && transaction.type !== typeFilter) return false;
      if (!query) return true;
      return (
        transaction.note.toLowerCase().includes(query) ||
        transaction.merchant.toLowerCase().includes(query) ||
        transaction.category.toLowerCase().includes(query) ||
        String(transaction.amount).includes(query)
      );
    });
  }, [transactions, month, typeFilter, search]);

  const groups = useMemo(() => {
    const byDate = new Map<string, Transaction[]>();
    for (const transaction of filtered) {
      const list = byDate.get(transaction.tx_date) ?? [];
      list.push(transaction);
      byDate.set(transaction.tx_date, list);
    }
    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, list]) => {
        const total = list.reduce((sum, item) => sum + (item.type === 'income' ? item.amount : -item.amount), 0);
        return { date, list, total };
      });
  }, [filtered]);

  return (
    <div className="history-page">
      <div className="page-intro">
        <div>
          <p className="eyebrow">Jejak duitmu</p>
          <h1>Riwayat · {monthLabel(month)}</h1>
        </div>
        <span className="count-badge">{filtered.length}</span>
      </div>

      <div className="history-tools">
        <label className="search-box">
          <Icon name="search" size={18} />
          <span className="sr-only">Cari transaksi</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari catatan, merchant, kategori..."
          />
        </label>
        <div className="filter-chips" role="group" aria-label="Filter tipe transaksi">
          {(
            [
              ['all', 'Semua'],
              ['expense', 'Keluar'],
              ['income', 'Masuk']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`filter-chip ${typeFilter === value ? 'is-active' : ''}`}
              onClick={() => setTypeFilter(value)}
              aria-pressed={typeFilter === value}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon">
            <Icon name="receipt" size={30} />
          </span>
          <h2>{search || typeFilter !== 'all' ? 'Tidak ada yang cocok' : 'Belum ada catatan'}</h2>
          <p>
            {search || typeFilter !== 'all'
              ? 'Coba ubah kata kunci atau filter.'
              : `Belum ada transaksi di ${monthLabel(month)}. Mulai catat dari tab Catat.`}
          </p>
        </div>
      ) : (
        <div className="tx-groups">
          {groups.map((group) => (
            <section className="tx-group" key={group.date}>
              <div className="tx-group-head">
                <span>{dateHuman(group.date)}</span>
                <span className={group.total >= 0 ? 'is-income' : ''}>
                  {group.total >= 0 ? '+' : '−'}
                  {formatRupiah(Math.abs(group.total))}
                </span>
              </div>
              <div className="tx-list">
                {group.list.map((transaction) => (
                  <button
                    type="button"
                    className="tx-row"
                    key={transaction.id}
                    onClick={() => setSelectedId(transaction.id)}
                  >
                    <span className={`cat-badge cat-tone-${categoryTone(transaction.category)}`}>
                      {transaction.category.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="tx-main">
                      <strong>{transaction.note || transaction.merchant || transaction.category}</strong>
                      <span>
                        {transaction.category}
                        {transaction.merchant && transaction.note ? ` · ${transaction.merchant}` : ''}
                        {' · '}
                        {sourceLabel(transaction.source)}
                        {transaction.items.length > 0 ? ` · ${transaction.items.length} item` : ''}
                      </span>
                    </span>
                    <span className={`tx-amount ${transaction.type === 'income' ? 'is-income' : ''}`}>
                      {transaction.type === 'income' ? '+' : '−'}
                      {formatRupiah(transaction.amount)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {selected && (
        <DetailSheet
          transaction={selected}
          categories={categories}
          onClose={() => setSelectedId(null)}
          onSaved={onUpdated}
          onDeleted={onDeleted}
          onToast={onToast}
        />
      )}
    </div>
  );
}
