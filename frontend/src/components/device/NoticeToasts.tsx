import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Power, X } from 'lucide-react';
import type { DeviceNotice } from '../../hooks/useDevice';

const TONE = {
  danger: { Icon: AlertTriangle, color: 'var(--accent-vermilion)', soft: 'var(--accent-vermilion-soft)', ms: 15000 },
  success: { Icon: CheckCircle2, color: 'var(--accent-emerald)', soft: 'var(--accent-emerald-soft)', ms: 6000 },
  info: { Icon: Power, color: 'var(--accent-cobalt)', soft: 'var(--accent-cobalt-soft)', ms: 6000 },
} as const;

const Toast: React.FC<{ notice: DeviceNotice; onClose: (id: number) => void }> = ({ notice, onClose }) => {
  const { Icon, color, soft, ms } = TONE[notice.tone];
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => onClose(notice.id), ms);
    return () => window.clearTimeout(timer);
  }, [held, ms, notice.id, onClose]);

  return (
    <div
      className="toast-in pointer-events-auto flex items-start gap-3 p-3 rounded-xl"
      style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-hud)' }}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: soft, color }}>
        <Icon className="w-[18px] h-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 leading-snug">
        <p className="text-sm font-bold m-0" style={{ color: notice.tone === 'danger' ? color : 'var(--ink-primary)' }}>
          {notice.title}
        </p>
        {notice.body && (
          <p className="text-[13px] m-0 mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {notice.body}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onClose(notice.id)}
        aria-label={`Tutup pemberitahuan: ${notice.title}`}
        className="w-9 h-9 -m-1 rounded-lg flex items-center justify-center shrink-0 cursor-pointer border-0 bg-transparent"
        style={{ color: 'var(--ink-muted)' }}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

/** Di tengah bawah, supaya tidak menutupi angka AI di kanan dan status di atas. */
export const NoticeToasts: React.FC<{ notices: DeviceNotice[]; onClose: (id: number) => void }> = ({ notices, onClose }) => (
  <div
    role="status"
    aria-live="polite"
    aria-atomic="false"
    className="fixed z-50 pointer-events-none flex flex-col gap-2 left-3 right-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] lg:left-1/2 lg:right-auto lg:bottom-[72px] lg:w-[400px] lg:-translate-x-1/2"
  >
    {notices.map((n) => (
      <Toast key={n.id} notice={n} onClose={onClose} />
    ))}
  </div>
);
