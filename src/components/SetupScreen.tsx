import { useState } from 'react';
import { BrandMark, Icon } from '../icons';

interface SetupScreenProps {
  missing: string[];
  onRetry: () => Promise<void>;
}

export function SetupScreen({ missing, onRetry }: SetupScreenProps) {
  const [checking, setChecking] = useState(false);

  const retry = async () => {
    setChecking(true);
    try {
      await onRetry();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="gate">
      <div className="gate-grain" aria-hidden="true" />
      <div className="gate-glow" aria-hidden="true" />
      <header className="gate-brand gate-brand--setup">
        <BrandMark size="lg" />
        <p className="gate-kicker">Konfigurasi server</p>
        <h1>
          Sakoo<span>.</span>
        </h1>
      </header>

      <main className="gate-card setup-card">
        <div className="auth-card-head">
          <span className="gate-lock">
            <Icon name="settings" size={20} />
          </span>
          <div>
            <p className="eyebrow">Belum siap jalan</p>
            <h2>Lengkapi env dulu</h2>
          </div>
        </div>
        <p className="body-copy">
          Isi environment variable di Vercel (atau file <code>.env</code> untuk lokal), lalu redeploy. Panduan lengkap
          ada di <code>README.md</code>.
        </p>
        {missing.length > 0 && (
          <div className="missing-list">
            <p>Yang masih kosong:</p>
            <ul>
              {missing.map((name) => (
                <li key={name}>
                  <code>{name}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ol className="setup-steps">
          <li>Buat spreadsheet Google Sheets kosong, salin ID-nya ke <code>SPREADSHEET_ID</code>.</li>
          <li>Isi OAuth client Google, jalankan <code>npm run google-auth</code>, salin refresh token.</li>
          <li>Isi <code>PIN_HASH</code> dari <code>npm run hash-pin -- 123456</code> dan <code>SESSION_SECRET</code> acak.</li>
          <li>Isi <code>GROQ_API_KEY</code>, <code>GROQ_MODEL</code>, lalu redeploy.</li>
        </ol>
        <button type="button" className="button button--primary button--block" onClick={() => void retry()} disabled={checking}>
          {checking ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" size={18} />}
          {checking ? 'Memeriksa...' : 'Cek lagi'}
        </button>
      </main>

      <footer className="gate-foot">
        <Icon name="lock" size={15} />
        <span>Rahasia API key dan token hanya ada di server.</span>
      </footer>
    </div>
  );
}
