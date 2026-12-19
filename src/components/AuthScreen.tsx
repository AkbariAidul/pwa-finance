import { useState } from 'react';
import type { FormEvent } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../api';
import type { AuthStatus } from '../types';
import { BrandMark, Icon } from '../icons';

interface AuthScreenProps {
  status: AuthStatus;
  onAuthed: () => Promise<void>;
}

export function AuthScreen({ status, onAuthed }: AuthScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const submitPin = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length < 6) {
      setError('PIN minimal 6 digit.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api.loginPin(pin);
      await onAuthed();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'PIN tidak bisa diverifikasi.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const loginWithPasskey = async () => {
    setPasskeyBusy(true);
    setError('');
    try {
      const options = await api.passkeyLoginOptions();
      const assertion = await startAuthentication({ optionsJSON: options });
      await api.passkeyLoginVerify(assertion);
      await onAuthed();
    } catch (caught) {
      const name = caught instanceof Error ? caught.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        setError('Login biometrik dibatalkan.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Login biometrik gagal.');
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const busy = submitting || passkeyBusy;

  return (
    <div className="gate">
      <div className="gate-grain" aria-hidden="true" />
      <div className="gate-glow" aria-hidden="true" />
      <header className="gate-brand">
        <BrandMark size="lg" />
        <p className="gate-kicker">Keuangan pribadi · pencatatan harian</p>
        <h1>
          Saku<span>.</span>
        </h1>
        <p className="gate-tagline">Catat duit tanpa ribet. Biar tenang, bukan pusing.</p>
      </header>

      <main className="gate-card auth-card">
        <div className="auth-card-head">
          <span className="gate-lock">
            <Icon name="lock" size={20} />
          </span>
          <div>
            <p className="eyebrow">Masuk dulu</p>
            <h2>Buka catatanmu</h2>
          </div>
        </div>

        <form onSubmit={(event) => void submitPin(event)} className="pin-form">
          <label className="field" htmlFor="pin-input">
            <span>PIN</span>
            <input
              id="pin-input"
              className="pin-input"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={12}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              placeholder="••••••"
              autoFocus
              aria-describedby="pin-hint"
            />
          </label>
          <p id="pin-hint" className="fine-print">
            Masukkan 6–12 digit PIN yang sudah kamu atur di server.
          </p>
          {error && (
            <div className="notice notice--error" role="alert">
              <Icon name="alert" size={17} />
              <span>{error}</span>
            </div>
          )}
          <button type="submit" className="button button--primary button--block" disabled={busy || pin.length < 6}>
            {submitting ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
            {submitting ? 'Memeriksa...' : 'Masuk dengan PIN'}
          </button>
        </form>

        {status.hasPasskey && (
          <>
            <div className="gate-divider">
              <span>atau</span>
            </div>
            <button
              type="button"
              className="button button--secondary button--block"
              onClick={() => void loginWithPasskey()}
              disabled={busy}
            >
              {passkeyBusy ? <span className="spinner" aria-hidden="true" /> : <Icon name="fingerprint" size={20} />}
              {passkeyBusy ? 'Menunggu perangkat...' : 'Masuk dengan Face ID / sidik jari'}
            </button>
          </>
        )}

        <p className="gate-note">
          {status.hasPasskey
            ? 'PIN tetap jadi cadangan kalau biometrik tidak tersedia.'
            : 'Face ID atau sidik jari bisa diaktifkan setelah masuk lewat menu Pengaturan.'}
        </p>
      </main>

      <footer className="gate-foot">
        <Icon name="wallet" size={15} />
        <span>Data tersimpan di Google Sheets dan Drive milikmu.</span>
      </footer>
    </div>
  );
}
