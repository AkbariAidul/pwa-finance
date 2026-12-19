import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechResultAlternative {
  transcript: string;
}

interface SpeechResult {
  isFinal: boolean;
  0: SpeechResultAlternative;
  length: number;
}

interface SpeechResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechResult;
  };
}

interface SpeechErrorEvent {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function speechConstructor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

export function useSpeech(onTranscript: (text: string) => void) {
  const [supported] = useState(() => speechConstructor() !== null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseRef = useRef('');
  const callbackRef = useRef(onTranscript);
  callbackRef.current = onTranscript;

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stop errors
    }
  }, []);

  const start = useCallback(
    (baseText: string) => {
      const Ctor = speechConstructor();
      if (!Ctor) {
        setError('Browser ini belum mendukung input suara. Pakai Chrome atau Safari terbaru.');
        return;
      }
      setError('');
      baseRef.current = baseText.trim() ? `${baseText.trim()} ` : '';
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      const recognition = new Ctor();
      recognition.lang = 'id-ID';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) finalText += transcript;
          else interimText += transcript;
        }
        callbackRef.current(`${baseRef.current}${finalText}${interimText}`.replace(/\s+/g, ' ').trimStart());
      };
      recognition.onerror = (event) => {
        const code = event.error ?? '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError('Izin mikrofon ditolak. Aktifkan izin mikrofon di pengaturan browser.');
        } else if (code === 'no-speech') {
          setError('Tidak ada suara terdeteksi. Coba bicara lebih jelas.');
        } else if (code === 'audio-capture') {
          setError('Mikrofon tidak ditemukan.');
        } else if (code === 'network') {
          setError('Pengenalan suara browser butuh koneksi internet.');
        } else if (code !== 'aborted') {
          setError('Gagal mendengarkan. Coba lagi.');
        }
      };
      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      setListening(true);
      try {
        recognition.start();
      } catch {
        setListening(false);
        setError('Tidak bisa memulai mikrofon. Coba lagi.');
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  const clearError = useCallback(() => setError(''), []);

  return { supported, listening, error, start, stop, clearError };
}
