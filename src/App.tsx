import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError } from './api';
import { clearDataCache, readDataCache, readStatusCache, writeDataCache, writeStatusCache } from './cache';
import { AuthScreen } from './components/AuthScreen';
import { Dashboard } from './components/Dashboard';
import { History } from './components/History';
import { SetupScreen } from './components/SetupScreen';
import { Settings } from './components/Settings';
import { currentMonth, monthLabel, shiftMonth } from './format';
import { BrandMark, Icon } from './icons';
import type { AuthStatus, Category, InstallPromptEvent, Transaction } from './types';

type Tab = 'catat' | 'riwayat' | 'atur';

interface ToastState {
  id: number;
  message: string;
  tone: 'ok' | 'err';
}

function sortTransactions(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) =>
    a.tx_date === b.tx_date ? b.created_at.localeCompare(a.created_at) : b.tx_date.localeCompare(a.tx_date)
  );
}

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

function MonthSheet({
  value,
  minYear,
  onSelect,
  onClose
}: {
  value: string;
  minYear: number;
  onSelect: (month: string) => void;
  onClose: () => void;
}) {
  const [year, setYear] = useState(() => Number(value.slice(0, 4)));
  const maxYear = Math.max(Number(currentMonth().slice(0, 4)) + 1, year);
  const firstYear = Math.min(minYear, year);
  const years: number[] = [];
  for (let option = maxYear; option >= firstYear; option -= 1) years.push(option);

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

  return createPortal(
    <div
      className="sheet-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet month-sheet" role="dialog" aria-modal="true" aria-labelledby="month-sheet-title">
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <p className="eyebrow">Filter bulan</p>
            <h2 id="month-sheet-title">Pilih bulan</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Tutup pilih bulan">
            <Icon name="close" size={20} />
          </button>
        </div>
        <label className="field month-sheet-year">
          <span>Tahun</span>
          <select value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <div className="month-grid" role="group" aria-label={`Pilih bulan tahun ${year}`}>
          {MONTH_NAMES.map((name, index) => {
            const key = `${year}-${String(index + 1).padStart(2, '0')}`;
            const active = key === value;
            return (
              <button
                key={key}
                type="button"
                className={active ? 'is-active' : ''}
                aria-pressed={active}
                onClick={() => onSelect(key)}
              >
                {name}
              </button>
            );
          })}
        </div>
        <button type="button" className="button button--ghost button--block" onClick={() => onSelect(currentMonth())}>
          <Icon name="calendar" size={17} /> Kembali ke bulan ini
        </button>
      </div>
    </div>,
    document.body
  );
}

const bootStatus = readStatusCache();

export default function App() {
  const [status, setStatus] = useState<AuthStatus | null>(bootStatus);
  const [bootError, setBootError] = useState('');
  const [booting, setBooting] = useState(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [dataError, setDataError] = useState('');
  const [tab, setTab] = useState<Tab>('catat');
  const [month, setMonth] = useState(currentMonth);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [locked, setLocked] = useState(
    Boolean(bootStatus?.configured && bootStatus.authenticated && bootStatus.hasPasskey)
  );
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const loadInFlight = useRef<Promise<void> | null>(null);
  const hydrated = useRef(false);

  const showToast = useCallback((message: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  const closeMonthPicker = useCallback(() => setMonthPickerOpen(false), []);
  const selectMonth = useCallback((nextMonth: string) => {
    setMonth(nextMonth);
    setMonthPickerOpen(false);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if (status) writeStatusCache(status);
  }, [status]);

  const refreshStatus = useCallback(async (): Promise<AuthStatus | null> => {
    try {
      const next = await api.status();
      setStatus(next);
      setBootError('');
      return next;
    } catch (caught) {
      setBootError(caught instanceof Error ? caught.message : 'Gagal terhubung ke server.');
      return null;
    }
  }, []);

  const loadData = useCallback(async () => {
    if (loadInFlight.current) return loadInFlight.current;
    const run = (async () => {
      if (!hydrated.current) {
        hydrated.current = true;
        const cached = readDataCache();
        if (cached) {
          setTransactions(sortTransactions(cached.transactions));
          setCategories(cached.categories);
          setDataLoaded(true);
        }
      }
      setDataLoading(true);
      setDataError('');
      try {
        const [transactionResult, categoryResult] = await Promise.all([api.transactions(), api.categories()]);
        setTransactions(sortTransactions(transactionResult.transactions));
        setCategories(categoryResult.categories);
        setDataLoaded(true);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) return;
        setDataError(caught instanceof Error ? caught.message : 'Gagal memuat data dari Google Sheets.');
      } finally {
        setDataLoading(false);
      }
    })();
    loadInFlight.current = run;
    try {
      await run;
    } finally {
      loadInFlight.current = null;
    }
  }, []);

  useEffect(() => {
    if (!dataLoaded) return;
    writeDataCache({ transactions, categories });
  }, [transactions, categories, dataLoaded]);

  const bootstrap = useCallback(async () => {
    setBooting(true);
    setBootError('');
    try {
      const next = await api.status();
      setStatus(next);
      setDataLoaded(false);
      hydrated.current = false;
      if (next.configured && next.authenticated) {
        // Prefetch while the lock screen is visible so unlock shows data immediately.
        void loadData();
      }
      if (next.authenticated && next.hasPasskey) setLocked(true);
      else setLocked(false);
    } catch (caught) {
      setBootError(caught instanceof Error ? caught.message : 'Gagal terhubung ke server.');
    } finally {
      setBooting(false);
    }
  }, [loadData]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const onUnauthorized = () => {
      setLocked(false);
      setStatus((previous) => (previous ? { ...previous, authenticated: false } : previous));
      setTransactions([]);
      setCategories([]);
      setDataLoaded(false);
      hydrated.current = false;
      clearDataCache();
      setTab('catat');
    };
    window.addEventListener('sakoo:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sakoo:unauthorized', onUnauthorized);
  }, []);

  const handleAuthed = async () => {
    if (status) setStatus({ ...status, authenticated: true });
    setLocked(false);
    setTab('catat');
    void loadData();
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Even if logout request fails, drop local state.
    }
    setLocked(false);
    setStatus((previous) => (previous ? { ...previous, authenticated: false } : previous));
    setTransactions([]);
    setCategories([]);
    setDataLoaded(false);
    hydrated.current = false;
    clearDataCache();
    setTab('catat');
  };

  const handleAdded = (transaction: Transaction) => {
    setTransactions((previous) => sortTransactions([transaction, ...previous]));
  };

  const handleUpdated = (updated: Transaction) => {
    setTransactions((previous) =>
      sortTransactions(
        previous.some((item) => item.id === updated.id)
          ? previous.map((item) => (item.id === updated.id ? updated : item))
          : [updated, ...previous]
      )
    );
  };

  const handleReplaced = (tempId: string, transaction: Transaction) => {
    setTransactions((previous) =>
      sortTransactions(previous.map((item) => (item.id === tempId ? transaction : item)))
    );
  };

  const handleDeleted = (id: string) => {
    setTransactions((previous) => previous.filter((item) => item.id !== id));
  };

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setInstallPrompt(null);
    if (choice.outcome === 'accepted') showToast('Sakoo dipasang di perangkatmu.');
  };

  if (booting && !status) {
    return (
      <div className="splash">
        <BrandMark size="lg" />
        <p>Sakoo.</p>
        <span className="spinner spinner--dark" aria-label="Memuat" />
      </div>
    );
  }

  if (!status) {
    return (
      <div className="gate">
        <div className="gate-grain" aria-hidden="true" />
        <div className="gate-glow" aria-hidden="true" />
        <header className="gate-brand gate-brand--setup">
          <BrandMark size="lg" />
          <h1>
            Sakoo<span>.</span>
          </h1>
        </header>
        <main className="gate-card setup-card">
          <div className="auth-card-head">
            <span className="gate-lock">
              <Icon name="alert" size={20} />
            </span>
            <div>
              <p className="eyebrow">Koneksi bermasalah</p>
              <h2>Gagal memuat</h2>
            </div>
          </div>
          <p className="body-copy">{bootError || 'Server tidak bisa dihubungi.'}</p>
          <button type="button" className="button button--primary button--block" onClick={() => void bootstrap()}>
            <Icon name="refresh" size={18} /> Coba lagi
          </button>
        </main>
      </div>
    );
  }

  if (!status.configured) {
    return <SetupScreen missing={status.missing} onRetry={async () => { await refreshStatus(); }} />;
  }

  if (!status.authenticated || locked) {
    return <AuthScreen status={status} locked={locked} onAuthed={handleAuthed} />;
  }

  const initialError = dataError && !dataLoaded;
  const minPickerYear = transactions.reduce(
    (earliest, transaction) => {
      const year = Number(transaction.tx_date.slice(0, 4));
      return Number.isFinite(year) && year > 0 ? Math.min(earliest, year) : earliest;
    },
    Number(currentMonth().slice(0, 4)) - 5
  );

  return (
    <div className="app-shell">
      {!online && (
        <div className="offline-banner" role="status">
          <Icon name="alert" size={15} /> Kamu sedang offline. Memuat dan menyimpan data butuh internet.
        </div>
      )}

      <header className="topbar">
        <div className="topbar-brand">
          <BrandMark size="sm" />
          <span className="brand-word">
            Sakoo<span>.</span>
          </span>
        </div>
        {tab !== 'atur' ? (
          <div className="month-switcher" role="group" aria-label="Pilih bulan">
            <button type="button" onClick={() => setMonth((value) => shiftMonth(value, -1))} aria-label="Bulan sebelumnya">
              <Icon name="chevronLeft" size={18} />
            </button>
            <button
              type="button"
              className="month-current"
              onClick={() => setMonthPickerOpen(true)}
              title="Pilih bulan"
              aria-haspopup="dialog"
              aria-expanded={monthPickerOpen}
            >
              {monthLabel(month)}
              <Icon name="chevronDown" size={14} />
            </button>
            <button type="button" onClick={() => setMonth((value) => shiftMonth(value, 1))} aria-label="Bulan berikutnya">
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
        ) : (
          <span className="topbar-note">Pengaturan</span>
        )}
      </header>

      <main className="app-main">
        {initialError ? (
          <div className="content-error panel">
            <span className="empty-state-icon">
              <Icon name="alert" size={28} />
            </span>
            <h2>Data belum bisa dimuat</h2>
            <p>{dataError}</p>
            <button type="button" className="button button--primary" onClick={() => void loadData()} disabled={dataLoading}>
              {dataLoading ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" size={18} />}
              {dataLoading ? 'Memuat...' : 'Coba lagi'}
            </button>
          </div>
        ) : dataLoading && !dataLoaded ? (
          <div className="content-loading">
            <span className="spinner spinner--dark" />
            <p>Memuat catatan dari Google Sheets...</p>
          </div>
        ) : tab === 'catat' ? (
          <Dashboard
            transactions={transactions}
            categories={categories}
            month={month}
            onAdded={handleAdded}
            onReplaced={handleReplaced}
            onDeleted={handleDeleted}
            onToast={showToast}
          />
        ) : tab === 'riwayat' ? (
          <History
            transactions={transactions}
            categories={categories}
            month={month}
            onUpdated={handleUpdated}
            onDeleted={handleDeleted}
            onToast={showToast}
          />
        ) : (
          <Settings
            categories={categories}
            status={status}
            onCategoryAdded={(category) => setCategories((previous) => [...previous, category])}
            onCategoryRemoved={(nama) => setCategories((previous) => previous.filter((category) => category.nama !== nama))}
            onStatusRefresh={async () => {
              await refreshStatus();
            }}
            onLogout={() => void handleLogout()}
            onToast={showToast}
            installPrompt={installPrompt}
            onInstall={() => void handleInstall()}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        <button type="button" className={tab === 'catat' ? 'is-active' : ''} onClick={() => setTab('catat')}>
          <span className="nav-icon">
            <Icon name="plus" size={21} />
          </span>
          <span>Catat</span>
        </button>
        <button type="button" className={tab === 'riwayat' ? 'is-active' : ''} onClick={() => setTab('riwayat')}>
          <span className="nav-icon">
            <Icon name="history" size={21} />
          </span>
          <span>Riwayat</span>
        </button>
        <button type="button" className={tab === 'atur' ? 'is-active' : ''} onClick={() => setTab('atur')}>
          <span className="nav-icon">
            <Icon name="settings" size={21} />
          </span>
          <span>Atur</span>
        </button>
      </nav>

      {monthPickerOpen && (
        <MonthSheet value={month} minYear={minPickerYear} onSelect={selectMonth} onClose={closeMonthPicker} />
      )}

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status" aria-live="polite">
          <Icon name={toast.tone === 'err' ? 'alert' : 'check'} size={17} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
