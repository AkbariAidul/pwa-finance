import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { platformAuthenticatorIsAvailable, startRegistration } from '@simplewebauthn/browser';
import { api } from '../api';
import { categoryTone } from '../format';
import { Icon } from '../icons';
import type { AuthStatus, Category, CategoryType, InstallPromptEvent } from '../types';

interface SettingsProps {
  categories: Category[];
  status: AuthStatus;
  onCategoryAdded: (category: Category) => void;
  onCategoryRemoved: (nama: string) => void;
  onStatusRefresh: () => Promise<void>;
  onLogout: () => void;
  onToast: (message: string, tone?: 'ok' | 'err') => void;
  installPrompt: InstallPromptEvent | null;
  onInstall: () => void;
}

function categoryTypeLabel(tipe: CategoryType): string {
  if (tipe === 'income') return 'Pemasukan';
  if (tipe === 'expense') return 'Pengeluaran';
  return 'Keduanya';
}

export function Settings({
  categories,
  status,
  onCategoryAdded,
  onCategoryRemoved,
  onStatusRefresh,
  onLogout,
  onToast,
  installPrompt,
  onInstall
}: SettingsProps) {
  const [newCategory, setNewCategory] = useState('');
  const [newCategoryType, setNewCategoryType] = useState<CategoryType>('expense');
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [passkeySupported, setPasskeySupported] = useState<boolean | null>(null);
  const [registering, setRegistering] = useState(false);
  const [passkeyError, setPasskeyError] = useState('');

  useEffect(() => {
    let active = true;
    platformAuthenticatorIsAvailable()
      .then((supported) => {
        if (active) setPasskeySupported(supported);
      })
      .catch(() => {
        if (active) setPasskeySupported(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const submitCategory = async (event: FormEvent) => {
    event.preventDefault();
    if (addingCategory) return;
    const nama = newCategory.trim().replace(/\s+/g, ' ');
    if (!nama) {
      setCategoryError('Nama kategori wajib diisi.');
      return;
    }
    if (categories.some((category) => category.nama.toLowerCase() === nama.toLowerCase())) {
      setCategoryError('Kategori sudah ada.');
      return;
    }
    const tipe = newCategoryType;
    setAddingCategory(true);
    setCategoryError('');
    onCategoryAdded({ nama, tipe });
    setNewCategory('');
    try {
      await api.addCategory(nama, tipe);
      onToast(`Kategori "${nama}" ditambahkan.`);
    } catch (caught) {
      onCategoryRemoved(nama);
      setNewCategory((current) => (current.trim() ? current : nama));
      setCategoryError(caught instanceof Error ? caught.message : 'Gagal menambah kategori.');
    } finally {
      setAddingCategory(false);
    }
  };

  const registerPasskey = async () => {
    setRegistering(true);
    setPasskeyError('');
    try {
      const options = await api.passkeyRegisterOptions();
      const response = await startRegistration({ optionsJSON: options });
      await api.passkeyRegisterVerify(response);
      await onStatusRefresh();
      onToast('Face ID / sidik jari aktif untuk masuk.');
    } catch (caught) {
      const name = caught instanceof Error ? caught.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        setPasskeyError('Pendaftaran dibatalkan atau waktu habis.');
      } else {
        setPasskeyError(caught instanceof Error ? caught.message : 'Gagal mendaftarkan passkey.');
      }
    } finally {
      setRegistering(false);
    }
  };

  const passkeyAvailable = passkeySupported === true;

  return (
    <div className="settings-page">
      <div className="page-intro">
        <div>
          <p className="eyebrow">Atur sesuai gaya kamu</p>
          <h1>Pengaturan</h1>
        </div>
        <Icon name="settings" size={24} />
      </div>

      <section className="panel settings-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Keamanan</p>
            <h2>Kunci akses</h2>
          </div>
          <span className="security-chip">
            <Icon name="lock" size={14} /> PIN aktif
          </span>
        </div>
        <p className="body-copy">
          Masuk pakai PIN. Bisa tambah Face ID, sidik jari, atau Windows Hello lewat passkey. Data biometrik tetap di
          perangkatmu.
        </p>
        <div className="passkey-box">
          <div className="passkey-info">
            <span className="passkey-icon">
              <Icon name="fingerprint" size={26} />
            </span>
            <div>
              <strong>
                {status.passkeyCount > 0
                  ? `${status.passkeyCount} passkey terdaftar`
                  : 'Biometrik belum diaktifkan'}
              </strong>
              <span>
                {passkeySupported === false
                  ? 'Perangkat atau browser ini belum mendukung passkey platform.'
                  : 'Passkey terikat ke domain ini. Daftar ulang kalau ganti domain.'}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => void registerPasskey()}
            disabled={!passkeyAvailable || registering}
          >
            {registering ? <span className="spinner" aria-hidden="true" /> : <Icon name="fingerprint" size={18} />}
            {registering ? 'Menunggu perangkat...' : status.passkeyCount > 0 ? 'Tambah perangkat' : 'Aktifkan biometrik'}
          </button>
        </div>
        {passkeyError && (
          <div className="notice notice--error" role="alert">
            <Icon name="alert" size={17} />
            <span>{passkeyError}</span>
          </div>
        )}
        {status.passkeyCount === 0 && passkeySupported !== false && (
          <p className="fine-print">
            Setelah aktif, tombol Face ID / sidik jari muncul di halaman masuk. PIN tetap bisa dipakai sebagai cadangan.
          </p>
        )}
      </section>

      <section className="panel settings-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Kategori</p>
            <h2>Rapikan pos</h2>
          </div>
          <span className="count-pill">{categories.length} kategori</span>
        </div>
        <div className="category-chips">
          {categories.map((category) => (
            <span className="category-chip" key={category.nama}>
              <span className={`category-dot cat-tone-${categoryTone(category.nama)}`} />
              {category.nama}
              <small>{categoryTypeLabel(category.tipe)}</small>
            </span>
          ))}
        </div>
        <form className="add-category-form" onSubmit={(event) => void submitCategory(event)}>
          <label className="field">
            <span>Kategori baru</span>
            <input
              type="text"
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              placeholder="Contoh: Donasi"
              maxLength={40}
            />
          </label>
          <label className="field">
            <span>Tipe</span>
            <select value={newCategoryType} onChange={(event) => setNewCategoryType(event.target.value as CategoryType)}>
              <option value="expense">Pengeluaran</option>
              <option value="income">Pemasukan</option>
              <option value="both">Keduanya</option>
            </select>
          </label>
          <button type="submit" className="button button--secondary" disabled={addingCategory}>
            <Icon name="plus" size={18} /> Tambah
          </button>
        </form>
        {categoryError && (
          <div className="notice notice--error" role="alert">
            <Icon name="alert" size={17} />
            <span>{categoryError}</span>
          </div>
        )}
        <p className="fine-print">Kategori disimpan di sheet Kategori. Daftar ini dipakai Groq saat membaca transaksi.</p>
      </section>

      <section className="panel settings-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Tempat data</p>
            <h2>Google Sheets & Drive</h2>
          </div>
          <Icon name="wallet" size={22} />
        </div>
        <p className="body-copy">
          Transaksi dan rincian item tersimpan di Google Sheets milikmu. Foto struk tersimpan di folder Drive
          <em> pwa-finance/struk</em>. Semua penyimpanan butuh koneksi internet.
        </p>
        <div className="settings-actions">
          {installPrompt && (
            <button type="button" className="button button--secondary" onClick={onInstall}>
              <Icon name="download" size={18} /> Pasang aplikasi Sakoo
            </button>
          )}
          <button type="button" className="button button--ghost button--danger-text" onClick={onLogout}>
            <Icon name="logout" size={18} /> Keluar dari Sakoo
          </button>
        </div>
        {!installPrompt && (
          <p className="fine-print">
            Ingin pasang di layar utama? Buka menu browser lalu pilih &ldquo;Tambahkan ke layar utama&rdquo; atau
            &ldquo;Install app&rdquo;.
          </p>
        )}
      </section>
    </div>
  );
}
