import { useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { compressReceiptImage } from '../image';
import { Icon } from '../icons';

interface ReceiptUploadProps {
  value?: string;
  fileName?: string;
  onChange: (image: string | undefined, name: string) => void;
  label?: string;
  hint?: string;
  removable?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export function ReceiptUpload({
  value,
  fileName,
  onChange,
  label = 'Upload foto struk',
  hint = 'JPEG, PNG, atau WebP.',
  removable = true,
  compact = false,
  disabled = false,
  onBusyChange
}: ReceiptUploadProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [compressing, setCompressing] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setCompressing(true);
    onBusyChange?.(true);
    try {
      const dataUrl = await compressReceiptImage(file);
      onChange(dataUrl, file.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Gagal membaca foto struk.');
    } finally {
      setCompressing(false);
      onBusyChange?.(false);
    }
  };

  const locked = disabled || compressing;

  return (
    <div className={`receipt-upload ${compact ? 'receipt-upload--compact' : ''}`}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(event) => void handleFile(event)}
        disabled={locked}
      />
      {!value ? (
        <label htmlFor={inputId} className="upload-zone" aria-disabled={locked}>
          <span className="upload-icon">
            {compressing ? <span className="spinner" aria-hidden="true" /> : <Icon name="camera" size={22} />}
          </span>
          <span className="upload-copy">
            <strong>{compressing ? 'Menyiapkan foto...' : label}</strong>
            <span>{hint}</span>
          </span>
        </label>
      ) : (
        <div className="receipt-preview-wrap">
          <img src={value} alt="Pratinjau struk" className="receipt-preview" />
          <div className="receipt-preview-meta">
            <div className="receipt-preview-copy">
              <strong>{fileName || 'Foto struk siap'}</strong>
              <span>Foto dikompres otomatis sebelum dikirim.</span>
            </div>
            <div className="upload-actions">
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={() => inputRef.current?.click()}
                disabled={locked}
              >
                {compressing ? <span className="spinner" aria-hidden="true" /> : <Icon name="upload" size={15} />}
                Ganti
              </button>
              {removable && (
                <button
                  type="button"
                  className="button button--ghost button--small button--danger-text"
                  onClick={() => onChange(undefined, '')}
                  disabled={locked}
                >
                  Hapus
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {error && (
        <div className="notice notice--error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
