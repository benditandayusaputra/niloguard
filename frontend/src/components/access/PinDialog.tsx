import React, { useEffect, useRef, useState } from 'react';
import { saveControlToken, setPinOpener } from '../../hooks/controlAccess';

const ERRORS: Record<number, string> = {
  401: 'PIN salah. Coba lagi.',
  429: 'Terlalu banyak percobaan. Tunggu 5 menit.',
};

export const PinDialog: React.FC = () => {
  const dialog = useRef<HTMLDialogElement>(null);
  const resolve = useRef<((ok: boolean) => void) | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const finish = (ok: boolean) => {
    resolve.current?.(ok);
    resolve.current = null;
    if (dialog.current?.open) dialog.current.close();
  };

  useEffect(() => {
    setPinOpener(() => {
      resolve.current?.(false); // perintah sebelumnya yang masih menunggu PIN dibatalkan
      setPin('');
      setError('');
      if (!dialog.current?.open) dialog.current?.showModal();
      return new Promise<boolean>((done) => {
        resolve.current = done;
      });
    });
    return () => setPinOpener(null);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (res.ok) {
        saveControlToken(((await res.json()) as { token: string }).token);
        finish(true);
      } else {
        setError(ERRORS[res.status] ?? 'Server tidak menjawab. Coba lagi.');
      }
    } catch {
      setError('Tidak ada sambungan ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="sheet m-auto" aria-labelledby="pin-title" onClose={() => finish(false)}>
      <form onSubmit={submit}>
        <h2 id="pin-title" className="text-base font-bold m-0">
          Masukkan PIN
        </h2>
        <p className="text-sm m-0 mt-1" style={{ color: 'var(--ink-secondary)' }}>
          Web ini terbuka untuk umum. PIN hanya diperlukan untuk menyalakan atau mematikan alat.
        </p>
        <label htmlFor="pin" className="block text-sm font-semibold mt-4">
          PIN
        </label>
        <input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          required
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          aria-describedby={error ? 'pin-error' : undefined}
          className="mt-1 w-full px-3 py-2.5 rounded-lg font-mono-tech text-lg"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)', border: '1px solid var(--border-strong)' }}
        />
        {error && (
          <p id="pin-error" role="alert" className="text-sm m-0 mt-2" style={{ color: 'var(--accent-vermilion)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={() => finish(false)} className="px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer border-0" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}>
            Batal
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer border-0 disabled:opacity-50" style={{ backgroundColor: 'var(--ink-primary)', color: 'var(--bg-surface)' }}>
            {busy ? 'Memeriksa...' : 'Buka kontrol'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
