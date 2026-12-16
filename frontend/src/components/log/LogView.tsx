import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Cpu, Power, PowerOff, User } from 'lucide-react';
import { Chip } from '../usage/UsageView';

type Kind = 'nyala' | 'mati' | 'orang' | 'masalah' | 'sistem';

interface LogItem {
  id: number;
  ts: number;
  kind: Kind;
  level: 'info' | 'success' | 'warning' | 'danger';
  text: string;
  detail: string;
}

const KINDS: Record<Kind, { label: string; Icon: typeof Power; color: string; soft: string }> = {
  nyala: { label: 'Menyala', Icon: Power, color: 'var(--accent-emerald)', soft: 'var(--accent-emerald-soft)' },
  mati: { label: 'Mati', Icon: PowerOff, color: 'var(--ink-secondary)', soft: 'var(--bg-subtle)' },
  orang: { label: 'Orang', Icon: User, color: 'var(--accent-cobalt)', soft: 'var(--accent-cobalt-soft)' },
  masalah: { label: 'Masalah', Icon: AlertTriangle, color: 'var(--accent-vermilion)', soft: 'var(--accent-vermilion-soft)' },
  sistem: { label: 'Sistem', Icon: Cpu, color: 'var(--accent-violet)', soft: 'var(--accent-violet-soft)' },
};
const KIND_IDS = Object.keys(KINDS) as Kind[];
const PAGE = 50;
const REFRESH_MS = 3000;

const inputDate = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function dayName(ts: number): string {
  const d = new Date(ts * 1000);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const name = d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (d.toDateString() === new Date().toDateString()) return `Hari ini, ${name}`;
  if (d.toDateString() === yesterday.toDateString()) return `Kemarin, ${name}`;
  return name;
}

async function fetchLog(kinds: Kind[], day: string, before?: number): Promise<{ items: LogItem[]; more: boolean }> {
  const q = new URLSearchParams({ limit: String(PAGE) });
  kinds.forEach((k) => q.append('kind', k));
  if (day) {
    const start = new Date(`${day}T00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    q.set('start', String(start.getTime() / 1000));
    q.set('end', String(end.getTime() / 1000));
  }
  if (before) q.set('before', String(before));
  const res = await fetch(`/api/log?${q}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as { items: LogItem[]; more: boolean };
}

export const LogView: React.FC = () => {
  const [kinds, setKinds] = useState<Kind[]>([]); // kosong = semua
  const [day, setDay] = useState(''); // kosong = semua tanggal
  const [items, setItems] = useState<LogItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    setItems(null);
    setError(false);
    const load = async () => {
      try {
        const page = await fetchLog(kinds, day);
        if (!active) return;
        setItems((prev) => {
          if (!prev?.length) {
            setMore(page.more);
            return page.items;
          }
          const fresh = page.items.filter((x) => x.id > prev[0].id);
          if (!fresh.length) return prev;
          if (fresh.length < page.items.length) return [...fresh, ...prev];
          setMore(page.more); // terlalu banyak yang baru untuk disambung, mulai dari atas
          return page.items;
        });
        setError(false);
      } catch {
        if (active) setError(true);
      }
      if (active) timer = window.setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [kinds, day]);

  const loadOlder = useCallback(async () => {
    const last = items?.[items.length - 1];
    if (!last) return;
    setBusy(true);
    try {
      const page = await fetchLog(kinds, day, last.id);
      setItems((prev) => (prev?.[prev.length - 1]?.id === last.id ? [...prev, ...page.items] : prev));
      setMore(page.more);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, [items, kinds, day]);

  const toggle = (k: Kind) =>
    setKinds((prev) => {
      const next = prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k];
      return next.length === KIND_IDS.length ? [] : next;
    });

  const groups: Array<{ day: string; items: LogItem[] }> = [];
  for (const item of items ?? []) {
    const name = dayName(item.ts);
    const last = groups[groups.length - 1];
    if (last?.day === name) last.items.push(item);
    else groups.push({ day: name, items: [item] });
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-4 lg:p-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold m-0" style={{ color: 'var(--ink-primary)' }}>
              Log kejadian
            </h1>
            <p className="text-sm m-0 mt-1" style={{ color: 'var(--ink-secondary)' }}>
              Semua kejadian dari alat asli, disimpan 90 hari.
            </p>
          </div>
          <div className="flex items-end gap-2">
            <label className="text-sm font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              Tanggal
              <input
                type="date"
                value={day}
                max={inputDate(new Date())}
                onChange={(e) => setDay(e.target.value)}
                className="block mt-1 px-3 py-2 rounded-lg text-sm"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--ink-primary)', border: '1px solid var(--border-strong)' }}
              />
            </label>
            {day && <Chip active={false} onClick={() => setDay('')}>Semua</Chip>}
          </div>
        </div>

        <div role="group" aria-label="Jenis kejadian" className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 lg:mx-0 lg:px-0 lg:flex-wrap">
          <Chip active={!kinds.length} onClick={() => setKinds([])}>
            Semua
          </Chip>
          {KIND_IDS.map((k) => (
            <Chip key={k} active={kinds.includes(k)} onClick={() => toggle(k)}>
              {KINDS[k].label}
            </Chip>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-sm m-0" style={{ color: 'var(--accent-vermilion)' }}>
            Log tidak bisa dimuat. Dicoba lagi otomatis.
          </p>
        )}

        {items === null ? (
          !error && (
            <div className="panel-card p-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
              Memuat log...
            </div>
          )
        ) : !items.length ? (
          <div className="panel-card p-10 text-center text-sm" style={{ color: 'var(--ink-secondary)' }}>
            {kinds.length || day
              ? 'Tidak ada kejadian untuk pilihan ini.'
              : 'Belum ada kejadian. Log terisi sendiri saat ESP32 tersambung.'}
          </div>
        ) : (
          <>
            {groups.map((g) => (
              <section key={g.day} className="panel-card px-4 pt-3 pb-1">
                <h2 className="text-sm font-bold m-0 pb-2" style={{ color: 'var(--ink-primary)' }}>
                  {g.day}
                </h2>
                <ul className="list-none p-0 m-0">
                  {g.items.map((x) => {
                    const { Icon, color, soft, label } = KINDS[x.kind];
                    return (
                      <li key={x.id} className="flex items-center gap-3 py-2.5" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                        <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: soft, color }}>
                          <Icon className="w-4 h-4" role="img" aria-label={label} />
                        </span>
                        <div className="min-w-0 flex-1 leading-snug">
                          <div className="text-sm font-semibold" style={{ color: x.level === 'danger' ? 'var(--accent-vermilion)' : 'var(--ink-primary)' }}>
                            {x.text}
                          </div>
                          {x.detail && (
                            <div className="text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
                              {x.detail}
                            </div>
                          )}
                        </div>
                        <time dateTime={new Date(x.ts * 1000).toISOString()} className="font-mono-tech text-xs shrink-0" style={{ color: 'var(--ink-secondary)' }}>
                          {clock(x.ts)}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {more && (
              <button
                type="button"
                disabled={busy}
                onClick={loadOlder}
                className="w-full py-3 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--ink-primary)', border: '1px solid var(--border-hairline)' }}
              >
                {busy ? 'Memuat...' : 'Muat yang lebih lama'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
