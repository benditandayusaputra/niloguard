import React, { useRef } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { TOPICS, usePush } from '../../hooks/usePush';
import type { PushState } from '../../hooks/usePush';

const INFO: Record<PushState, React.ReactNode> = {
  loading: 'Memeriksa...',
  unsupported: 'Browser ini tidak mendukung notifikasi. Buka dengan Chrome di Android, atau Chrome, Edge, dan Firefox di laptop.',
  install: (
    <>
      Di iPhone, pasang web ini dulu: buka di <b>Safari</b>, tekan tombol <b>Bagikan</b>, pilih{' '}
      <b>Tambahkan ke Layar Utama</b>, lalu buka dari ikon NiloGuard dan kembali ke menu ini.
    </>
  ),
  denied: 'Notifikasi diblokir untuk web ini. Izinkan lewat pengaturan situs di browser, lalu muat ulang halaman.',
  off: 'HP ini akan diberi tahu saat alat menyala atau mati, walau web-nya sedang ditutup.',
  on: 'Notifikasi aktif di perangkat ini.',
};

export const NotifyDialog: React.FC = () => {
  const dialog = useRef<HTMLDialogElement>(null);
  const { state, topics, setTopics, enable, disable, error, busy } = usePush();
  const on = state === 'on';
  const choosable = on || state === 'off';

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label={on ? 'Notifikasi aktif' : 'Atur notifikasi'}
        title={on ? 'Notifikasi aktif' : 'Atur notifikasi'}
        className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
        style={{
          backgroundColor: on ? 'var(--accent-emerald-soft)' : 'var(--bg-subtle)',
          border: '1px solid var(--border-hairline)',
          color: on ? 'var(--accent-emerald)' : 'var(--ink-secondary)',
        }}
      >
        {on ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
      </button>

      <dialog ref={dialog} className="sheet m-auto" aria-labelledby="notify-title">
        <h2 id="notify-title" className="text-base font-bold m-0">
          Notifikasi
        </h2>
        <p className="text-sm leading-relaxed m-0 mt-1" style={{ color: 'var(--ink-secondary)' }}>
          {INFO[state]}
        </p>
        <p className="text-sm leading-relaxed m-0 mt-2" style={{ color: 'var(--ink-secondary)' }}>
          Selama web ini dibuka, pemberitahuan juga muncul langsung di layar.
        </p>
        {choosable && (
          <fieldset className="border-0 p-0 m-0 mt-4">
            <legend className="text-sm font-semibold p-0 mb-1">Beri tahu tentang</legend>
            {TOPICS.map((t) => (
              <label key={t.id} className="flex items-center gap-3 py-2 text-sm cursor-pointer" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                <input
                  type="checkbox"
                  className="w-5 h-5 shrink-0"
                  style={{ accentColor: 'var(--accent-cobalt)' }}
                  checked={topics.includes(t.id)}
                  onChange={(e) =>
                    setTopics(TOPICS.map((x) => x.id).filter((id) => (id === t.id ? e.target.checked : topics.includes(id))))
                  }
                />
                {t.label}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-sm m-0 mt-2" style={{ color: 'var(--accent-vermilion)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-5">
          {on && (
            <button type="button" disabled={busy} onClick={disable} className="px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer border-0 disabled:opacity-50" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}>
              Matikan
            </button>
          )}
          {state === 'off' && (
            <button type="button" disabled={busy} onClick={enable} className="px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer border-0 disabled:opacity-50" style={{ backgroundColor: 'var(--ink-primary)', color: 'var(--bg-surface)' }}>
              {busy ? 'Mengaktifkan...' : 'Aktifkan notifikasi'}
            </button>
          )}
          <button type="button" onClick={() => dialog.current?.close()} className="px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer border-0" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}>
            Tutup
          </button>
        </div>
      </dialog>
    </>
  );
};
