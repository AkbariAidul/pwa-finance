import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { api } from '../api';
import {
  allowedCategories,
  categoryTone,
  currencyInputValue,
  defaultCategory,
  formatRupiah,
  monthLabel,
  parseCurrencyInput,
  todayLocal
} from '../format';
import { Icon } from '../icons';
import { compressReceiptImage } from '../image';
import type { Category, Draft, Transaction, TxType } from '../types';
import { useSpeech } from '../useSpeech';
import { DraftCard } from './DraftCard';

interface DashboardProps {
  transactions: Transaction[];
  categories: Category[];
  month: string;
  onAdded: (transaction: Transaction) => void;
  onToast: (message: string, tone?: 'ok' | 'err') => void;
}

type InputMode = 'text' | 'voice' | 'receipt' | 'manual';

function draftKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function Dashboard({ transactions, categories, month, onAdded, onToast }: DashboardProps) {
  const [mode, setMode] = useState<InputMode>('text');
  const [text, setText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [error, setError] = useState('');
  const [draftError, setDraftError] = useState('');
  const [clarification, setClarification] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const speech = useSpeech((value) => setText(value));

  const [manualType, setManualType] = useState<TxType>('expense');
  const [manualAmount, setManualAmount] = useState(0);
  const [manualCategory, setManualCategory] = useState('');
  const [manualDate, setManualDate] = useState(todayLocal());
  const [manualNote, setManualNote] = useState('');
  const [manualMerchant, setManualMerchant] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  useEffect(() => {
    const allowed = allowedCategories(categories, manualType);
    if (!allowed.some((category) => category.nama === manualCategory)) {
      setManualCategory(defaultCategory(categories, manualType));
    }
  }, [categories, manualType, manualCategory]);

  useEffect(() => {
    if (mode !== 'voice') speech.stop();
  }, [mode, speech.stop]);

  useEffect(() => {
    setError('');
    setClarification('');
    setDraftError('');
    speech.clearError();
  }, [mode, speech.clearError]);

  const monthTransactions = useMemo(
    () => transactions.filter((transaction) => transaction.tx_date.startsWith(month)),
    [transactions, month]
  );

  const summary = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const transaction of monthTransactions) {
      if (transaction.type === 'income') income += transaction.amount;
      else expense += transaction.amount;
    }
    return { income, expense, balance: income - expense };
  }, [monthTransactions]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of monthTransactions) {
      if (transaction.type !== 'expense') continue;
      totals.set(transaction.category, (totals.get(transaction.category) ?? 0) + transaction.amount);
    }
    const sorted = [...totals.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
    if (sorted.length <= 5) return sorted;
    const top = sorted.slice(0, 4);
    const rest = sorted.slice(4).reduce((total, entry) => total + entry.amount, 0);
    return [...top, { name: 'Kategori lain', amount: rest }];
  }, [monthTransactions]);

  const manualAllowed = allowedCategories(categories, manualType);

  const changeManualType = (nextType: TxType) => {
    if (nextType === manualType) return;
    const allowed = allowedCategories(categories, nextType);
    const keep = allowed.some((category) => category.nama === manualCategory);
    setManualType(nextType);
    setManualCategory(keep ? manualCategory : defaultCategory(categories, nextType));
  };

  const addDrafts = (incoming: Draft[]) => {
    if (!incoming.length) return;
    setDrafts((previous) => [...incoming, ...previous]);
    setClarification('');
  };

  const parseTextInput = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError(mode === 'voice' ? 'Ucapkan atau tulis transaksi dulu.' : 'Tulis transaksi dulu, misalnya "makan siang 25rb".');
      return;
    }
    if (speech.listening) speech.stop();
    setProcessing(true);
    setError('');
    setClarification('');
    try {
      const source = mode === 'voice' ? 'voice' : 'text';
      const result = await api.parseText(trimmed, source);
      if (result.clarification) setClarification(result.clarification);
      if (result.transactions.length) {
        addDrafts(
          result.transactions.map((parsed) => ({
            ...parsed,
            key: draftKey(),
            source: result.source
          }))
        );
        setText('');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal memproses transaksi.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReceiptFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const dataUrl = await compressReceiptImage(file);
      setReceiptPreview(dataUrl);
      setReceiptName(file.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal membaca foto struk.');
    } finally {
      setCompressing(false);
    }
  };

  const analyzeReceipt = async () => {
    if (!receiptPreview) {
      setError('Pilih atau foto struk dulu.');
      return;
    }
    setProcessing(true);
    setError('');
    setClarification('');
    try {
      const result = await api.parseReceipt(receiptPreview);
      if (result.clarification) setClarification(result.clarification);
      if (result.transactions.length) {
        addDrafts(
          result.transactions.map((parsed) => ({
            ...parsed,
            key: draftKey(),
            source: 'receipt',
            receiptImage: receiptPreview
          }))
        );
        setReceiptPreview('');
        setReceiptName('');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal menganalisa struk.');
    } finally {
      setProcessing(false);
    }
  };

  const submitManual = async (event: FormEvent) => {
    event.preventDefault();
    if (manualAmount <= 0) {
      setError('Nominal harus lebih dari 0.');
      return;
    }
    if (!manualDate) {
      setError('Tanggal wajib diisi.');
      return;
    }
    setManualSaving(true);
    setError('');
    try {
      const result = await api.createTransaction({
        transaction: {
          type: manualType,
          amount: manualAmount,
          category: manualCategory,
          date: manualDate,
          note: manualNote.trim(),
          merchant: manualMerchant.trim(),
          source: 'manual',
          subtotal: null,
          tax: null,
          discount: null,
          items: []
        }
      });
      onAdded(result.transaction);
      onToast('Transaksi tersimpan.');
      setManualAmount(0);
      setManualNote('');
      setManualMerchant('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal menyimpan transaksi.');
    } finally {
      setManualSaving(false);
    }
  };

  const updateDraft = (key: string, patch: Partial<Draft>) => {
    setDrafts((previous) => previous.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  };

  const removeDraft = (key: string) => {
    setDrafts((previous) => previous.filter((draft) => draft.key !== key));
    setDraftError('');
  };

  const saveDraft = async (draft: Draft) => {
    setSavingKey(draft.key);
    setDraftError('');
    try {
      const result = await api.createTransaction({
        transaction: {
          type: draft.type,
          amount: draft.amount,
          category: draft.category,
          date: draft.date,
          note: draft.note,
          merchant: draft.merchant,
          source: draft.source,
          subtotal: draft.subtotal,
          tax: draft.tax,
          discount: draft.discount,
          items: draft.items.map(({ name, qty, unit_price, line_total }) => ({ name, qty, unit_price, line_total }))
        },
        receiptImage: draft.source === 'receipt' ? draft.receiptImage : undefined
      });
      setDrafts((previous) => previous.filter((item) => item.key !== draft.key));
      onAdded(result.transaction);
      onToast('Transaksi tersimpan.');
    } catch (caught) {
      setDraftError(caught instanceof Error ? caught.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSavingKey(null);
    }
  };

  const busy = processing || compressing;
  const panelError = error || (mode === 'voice' ? speech.error : '');

  return (
    <div className="dashboard">
      <section className="hero-card" aria-label="Ringkasan bulan ini">
        <div className="hero-orbit hero-orbit--one" aria-hidden="true" />
        <div className="hero-orbit hero-orbit--two" aria-hidden="true" />
        <div className="hero-head">
          <div>
            <p className="eyebrow eyebrow--light">Saldo · {monthLabel(month)}</p>
            <h1 className={`hero-balance ${summary.balance < 0 ? 'is-negative' : ''}`}>
              {formatRupiah(summary.balance)}
            </h1>
          </div>
          <div className="hero-seal" aria-hidden="true">
            <Icon name="wallet" size={24} />
            <span>SAKU</span>
          </div>
        </div>
        <div className="hero-stats">
          <div className="hero-stat">
            <span className="hero-stat-icon hero-stat-icon--in">
              <Icon name="arrowUp" size={15} />
            </span>
            <div>
              <span className="hero-stat-label">Pemasukan</span>
              <strong>{formatRupiah(summary.income)}</strong>
            </div>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-icon hero-stat-icon--out">
              <Icon name="arrowDown" size={15} />
            </span>
            <div>
              <span className="hero-stat-label">Pengeluaran</span>
              <strong>{formatRupiah(summary.expense)}</strong>
            </div>
          </div>
          <div className="hero-stat hero-stat--muted">
            <div>
              <span className="hero-stat-label">Transaksi</span>
              <strong>{monthTransactions.length} catatan</strong>
            </div>
          </div>
        </div>
      </section>

      <div className="dashboard-columns">
        <div className="composer-column">
          <section className="panel composer" aria-label="Catat transaksi">
            <div className="section-head">
              <div>
                <p className="eyebrow">Catat cepat</p>
                <h2>Mau catat apa?</h2>
              </div>
              <span className="ai-pill">
                <Icon name="sparkles" size={14} /> Groq
              </span>
            </div>

            <div className="segmented segmented--modes" role="tablist" aria-label="Cara input">
              {(
                [
                  ['text', 'Teks', 'keyboard'],
                  ['voice', 'Suara', 'mic'],
                  ['receipt', 'Struk', 'camera'],
                  ['manual', 'Manual', 'edit']
                ] as Array<[InputMode, string, 'keyboard' | 'mic' | 'camera' | 'edit']>
              ).map(([value, label, icon]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  className={mode === value ? 'is-active' : ''}
                  onClick={() => setMode(value)}
                >
                  <Icon name={icon} size={17} />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {mode === 'text' && (
              <div className="input-panel">
                <label className="sr-only" htmlFor="ai-text">
                  Tulis transaksi
                </label>
                <textarea
                  id="ai-text"
                  className="composer-textarea"
                  rows={3}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder={'Contoh: makan siang 25rb, ojek ke kantor 12rb\nAtau: gaji masuk 5jt'}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      void parseTextInput();
                    }
                  }}
                />
                <div className="composer-foot">
                  <span className="hint">Tulis bebas. Bisa beberapa transaksi sekaligus.</span>
                  <button type="button" className="button button--primary" onClick={() => void parseTextInput()} disabled={busy}>
                    {processing ? <span className="spinner" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                    {processing ? 'Membaca...' : 'Proses'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'voice' && (
              <div className="input-panel voice-panel">
                <div className="voice-stage">
                  <button
                    type="button"
                    className={`mic-button ${speech.listening ? 'is-listening' : ''}`}
                    onClick={() => (speech.listening ? speech.stop() : speech.start(text))}
                    disabled={processing}
                    aria-label={speech.listening ? 'Berhenti merekam' : 'Mulai bicara'}
                  >
                    <Icon name={speech.listening ? 'stop' : 'mic'} size={30} />
                  </button>
                  <div className="voice-copy">
                    <strong>{speech.listening ? 'Mendengarkan...' : 'Ketuk mikrofon lalu bicara'}</strong>
                    <span>
                      {speech.supported
                        ? 'Contoh: "beli kopi dua puluh lima ribu, bayar pakai qris".'
                        : 'Browser ini belum mendukung input suara. Ketik saja di kotak bawah.'}
                    </span>
                  </div>
                </div>
                <label className="sr-only" htmlFor="voice-text">
                  Hasil suara
                </label>
                <textarea
                  id="voice-text"
                  className="composer-textarea composer-textarea--voice"
                  rows={3}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Hasil suara akan muncul di sini dan bisa diedit."
                />
                <div className="composer-foot">
                  <span className="hint">Suara diproses browser. Cek transkrip sebelum diproses.</span>
                  <button type="button" className="button button--primary" onClick={() => void parseTextInput()} disabled={busy}>
                    {processing ? <span className="spinner" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                    {processing ? 'Membaca...' : 'Proses'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'receipt' && (
              <div className="input-panel">
                <input
                  ref={receiptInputRef}
                  id="receipt-file"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => void handleReceiptFile(event)}
                />
                {!receiptPreview ? (
                  <label htmlFor="receipt-file" className="upload-zone">
                    <span className="upload-icon">{compressing ? <span className="spinner" /> : <Icon name="camera" size={28} />}</span>
                    <strong>{compressing ? 'Menyiapkan foto...' : 'Foto atau pilih struk'}</strong>
                    <span>JPEG, PNG, atau WebP. Satu struk per foto.</span>
                  </label>
                ) : (
                  <div className="receipt-preview-wrap">
                    <img src={receiptPreview} alt="Pratinjau struk" className="receipt-preview" />
                    <div className="receipt-preview-meta">
                      <div>
                        <strong>{receiptName || 'Foto struk siap'}</strong>
                        <span>Foto dikompres otomatis sebelum dikirim.</span>
                      </div>
                      <button
                        type="button"
                        className="button button--ghost button--small"
                        onClick={() => receiptInputRef.current?.click()}
                        disabled={busy}
                      >
                        Ganti foto
                      </button>
                    </div>
                  </div>
                )}
                <div className="composer-foot">
                  <span className="hint">Foto disimpan ke Google Drive setelah kamu konfirmasi.</span>
                  <button type="button" className="button button--primary" onClick={() => void analyzeReceipt()} disabled={busy || !receiptPreview}>
                    {processing ? <span className="spinner" aria-hidden="true" /> : <Icon name="sparkles" size={18} />}
                    {processing ? 'Menganalisa...' : 'Analisa struk'}
                  </button>
                </div>
              </div>
            )}

            {mode === 'manual' && (
              <form className="input-panel manual-form" onSubmit={(event) => void submitManual(event)}>
                <div className="segmented segmented--type" role="group" aria-label="Tipe transaksi">
                  <button
                    type="button"
                    className={manualType === 'expense' ? 'is-active' : ''}
                    onClick={() => changeManualType('expense')}
                    aria-pressed={manualType === 'expense'}
                  >
                    Pengeluaran
                  </button>
                  <button
                    type="button"
                    className={manualType === 'income' ? 'is-active' : ''}
                    onClick={() => changeManualType('income')}
                    aria-pressed={manualType === 'income'}
                  >
                    Pemasukan
                  </button>
                </div>
                <div className="field-grid field-grid--manual">
                  <label className="field">
                    <span>Nominal</span>
                    <div className="amount-input">
                      <span>Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={currencyInputValue(manualAmount)}
                        onChange={(event) => setManualAmount(parseCurrencyInput(event.target.value))}
                        placeholder="0"
                        required
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span>Kategori</span>
                    <select value={manualCategory} onChange={(event) => setManualCategory(event.target.value)}>
                      {manualAllowed.map((category) => (
                        <option key={category.nama} value={category.nama}>
                          {category.nama}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tanggal</span>
                    <input type="date" value={manualDate} onChange={(event) => setManualDate(event.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Merchant</span>
                    <input
                      type="text"
                      value={manualMerchant}
                      onChange={(event) => setManualMerchant(event.target.value)}
                      placeholder="Opsional"
                      maxLength={120}
                    />
                  </label>
                  <label className="field field--wide">
                    <span>Catatan</span>
                    <input
                      type="text"
                      value={manualNote}
                      onChange={(event) => setManualNote(event.target.value)}
                      placeholder="Contoh: jajan pasar"
                      maxLength={500}
                    />
                  </label>
                </div>
                <div className="composer-foot">
                  <span className="hint">Tanpa AI. Langsung tersimpan ke Google Sheets.</span>
                  <button type="submit" className="button button--primary" disabled={manualSaving}>
                    {manualSaving ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={18} />}
                    {manualSaving ? 'Menyimpan...' : 'Simpan manual'}
                  </button>
                </div>
              </form>
            )}

            {panelError && (
              <div className="notice notice--error" role="alert">
                <Icon name="alert" size={17} />
                <span>{panelError}</span>
              </div>
            )}
            {clarification && (
              <div className="notice notice--ai" role="status">
                <Icon name="sparkles" size={17} />
                <span>
                  <strong>Groq butuh detail:</strong> {clarification}
                </span>
              </div>
            )}
          </section>

          {(drafts.length > 0 || draftError) && (
            <section className="drafts-section" aria-label="Menunggu konfirmasi">
              <div className="section-head section-head--drafts">
                <div>
                  <p className="eyebrow">Sebelum masuk catatan</p>
                  <h2>Menunggu konfirmasi</h2>
                </div>
                {drafts.length > 0 && <span className="count-badge">{drafts.length}</span>}
              </div>
              {draftError && (
                <div className="notice notice--error" role="alert">
                  <Icon name="alert" size={17} />
                  <span>{draftError}</span>
                </div>
              )}
              {drafts.map((draft, index) => (
                <DraftCard
                  key={draft.key}
                  draft={draft}
                  index={index}
                  total={drafts.length}
                  categories={categories}
                  saving={savingKey === draft.key}
                  onChange={(patch) => updateDraft(draft.key, patch)}
                  onRemove={() => removeDraft(draft.key)}
                  onSave={() => void saveDraft(draft)}
                />
              ))}
            </section>
          )}
        </div>

        <aside className="insight-column">
          <section className="panel category-panel" aria-label="Pengeluaran per kategori">
            <div className="section-head">
              <div>
                <p className="eyebrow">Pola bulan ini</p>
                <h2>Ke mana duitnya?</h2>
              </div>
              <Icon name="receipt" size={20} />
            </div>
            {categoryBreakdown.length === 0 ? (
              <div className="empty-mini">
                <span className="empty-mini-icon">
                  <Icon name="wallet" size={22} />
                </span>
                <p>Belum ada pengeluaran di {monthLabel(month)}.</p>
              </div>
            ) : (
              <div className="category-list">
                {categoryBreakdown.map((entry) => {
                  const percent = summary.expense > 0 ? (entry.amount / summary.expense) * 100 : 0;
                  return (
                    <div className="category-row" key={entry.name}>
                      <div className="category-row-head">
                        <span className="category-label">
                          <span className={`category-dot cat-tone-${categoryTone(entry.name)}`} />
                          {entry.name}
                        </span>
                        <strong>{formatRupiah(entry.amount)}</strong>
                      </div>
                      <div className="category-bar-track" aria-hidden="true">
                        <div
                          className={`category-bar-fill cat-fill-${categoryTone(entry.name)}`}
                          style={{ width: `${Math.max(3, percent)}%` }}
                        />
                      </div>
                      <span className="category-percent">{percent.toFixed(percent >= 10 ? 0 : 1)}%</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
