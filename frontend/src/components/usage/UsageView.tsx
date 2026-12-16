import React, { useEffect, useMemo, useState } from 'react';
import { UsageChart, formatEnergy } from './UsageChart';
import type { Series } from './UsageChart';

const TARIFF_PER_KWH = 1444.7;

const APPLIANCES = [
  { id: 'ac_split', name: 'AC' },
  { id: 'fridge', name: 'Kulkas' },
  { id: 'led_lights', name: 'Lampu LED' },
  { id: 'workstation', name: 'Workstation' },
  { id: 'dispenser', name: 'Dispenser' },
  { id: 'exhaust_fan', name: 'Kipas exhaust' },
] as const;
const OTHER = { id: 'other', name: 'Siaga dan lainnya' };

type Preset = '15m' | '1h' | 'today' | '24h' | '7d' | '30d' | 'custom';

const PRESETS: Array<{ id: Preset; label: string }> = [
  { id: '15m', label: '15 menit' },
  { id: '1h', label: '1 jam' },
  { id: 'today', label: 'Hari ini' },
  { id: '24h', label: '24 jam' },
  { id: '7d', label: '7 hari' },
  { id: '30d', label: '30 hari' },
  { id: 'custom', label: 'Pilih tanggal' },
];

interface Usage {
  bucket_s: number;
  buckets: number[];
  series: Record<string, number[]>;
  totals: Record<string, { wh: number; on_s: number }>;
  oldest: number | null;
}

const startOfDay = (daysAgo: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime() / 1000;
};

const toInput = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function rangeOf(preset: Preset, from: string, to: string): { start: number; end: number } | null {
  const now = Date.now() / 1000;
  if (preset === 'custom') {
    const start = new Date(from).getTime() / 1000;
    const end = Math.min(new Date(to).getTime() / 1000, now);
    return start < end && end - start <= 366 * 86400 ? { start, end } : null;
  }
  const start = {
    '15m': now - 900,
    '1h': now - 3600,
    today: startOfDay(0),
    '24h': now - 86400,
    '7d': startOfDay(6),
    '30d': startOfDay(29),
  }[preset];
  return { start, end: now };
}

const duration = (s: number): string => {
  if (s < 60) return `${Math.round(s)} detik`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} jam ${m} mnt` : `${m} menit`;
};

const rupiah = (wh: number): string => {
  const v = (wh / 1000) * TARIFF_PER_KWH;
  return `Rp${v.toLocaleString('id-ID', { maximumFractionDigits: v < 100 ? 1 : 0 })}`;
};

const bucketName = (s: number) => (s >= 86400 ? 'hari' : s >= 3600 ? `${s / 3600} jam` : s >= 60 ? `${s / 60} menit` : `${s} detik`);

export const Chip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className="shrink-0 px-3.5 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
    style={{
      backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
      color: active ? 'var(--bg-surface)' : 'var(--ink-secondary)',
      border: `1px solid ${active ? 'var(--ink-primary)' : 'var(--border-hairline)'}`,
    }}
  >
    {children}
  </button>
);

const Figure: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
  <div className="panel-card p-4">
    <div className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
      {label}
    </div>
    <div className="text-2xl font-bold leading-tight mt-1" style={{ color: 'var(--ink-primary)' }}>
      {value}
    </div>
    {note && (
      <div className="text-xs mt-1" style={{ color: 'var(--ink-muted)' }}>
        {note}
      </div>
    )}
  </div>
);

export const UsageView: React.FC<{ simulatedMeter: boolean }> = ({ simulatedMeter }) => {
  const [preset, setPreset] = useState<Preset>('1h');
  const [from, setFrom] = useState(() => toInput(startOfDay(1)));
  const [to, setTo] = useState(() => toInput(Date.now() / 1000));
  const [picked, setPicked] = useState<string[]>([]); // kosong = semua alat
  const [usage, setUsage] = useState<Usage | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');

  const valid = rangeOf(preset, from, to) !== null;

  useEffect(() => {
    if (!valid) return;
    let active = true;
    let timer: number | undefined;
    const load = async () => {
      const range = rangeOf(preset, from, to);
      if (!range) return;
      try {
        const res = await fetch(`/api/usage?start=${range.start}&end=${range.end}`, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error(`${res.status}`);
        const next = (await res.json()) as Usage;
        if (!active) return;
        setUsage(next);
        setStatus('ok');
      } catch {
        if (active) setStatus('error');
      }
      if (active) timer = window.setTimeout(load, preset === '15m' || preset === '1h' ? 5000 : 30000);
    };
    setStatus('loading');
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [preset, from, to, valid]);

  const all = picked.length === 0;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return next.length === APPLIANCES.length ? [] : next;
    });

  const shown = all ? [...APPLIANCES, OTHER] : APPLIANCES.filter((a) => picked.includes(a.id));
  const series: Series[] = useMemo(
    () => (usage ? shown.map((a) => ({ id: a.id, name: a.name, values: usage.series[a.id] ?? [] })) : []),
    [usage, picked],
  );
  const rows = usage ? shown.map((a) => ({ ...a, ...(usage.totals[a.id] ?? { wh: 0, on_s: 0 }) })) : [];
  const wh = rows.reduce((t, r) => t + r.wh, 0);
  const recorded = usage?.totals.total?.on_s ?? 0;
  const names = all ? 'Semua alat' : shown.map((a) => a.name).join(', ');
  const visibleSeries = series.filter((s) => s.values.some((v) => v > 0));

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 lg:p-6 space-y-4">
        <div>
          <h1 className="text-xl font-bold m-0" style={{ color: 'var(--ink-primary)' }}>
            Pemakaian listrik
          </h1>
          <p className="text-sm m-0 mt-1 max-w-2xl" style={{ color: 'var(--ink-secondary)' }}>
            {simulatedMeter && <b style={{ color: 'var(--accent-amber)' }}>Meter virtual. </b>}
            {simulatedMeter && 'Angka listriknya simulasi dari ESP32, bukan pengukuran. '}
            Pembagian ke tiap alat adalah perkiraan AI dari daya total.
          </p>
        </div>

        <div className="space-y-2.5">
          <div role="group" aria-label="Rentang waktu" className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 lg:mx-0 lg:px-0 lg:flex-wrap">
            {PRESETS.map((p) => (
              <Chip key={p.id} active={preset === p.id} onClick={() => setPreset(p.id)}>
                {p.label}
              </Chip>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex flex-wrap items-end gap-3">
              {(
                [
                  ['Dari', from, setFrom],
                  ['Sampai', to, setTo],
                ] as const
              ).map(([label, value, set]) => (
                <label key={label} className="text-sm font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  {label}
                  <input
                    type="datetime-local"
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    className="block mt-1 px-3 py-2 rounded-lg text-sm"
                    style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--ink-primary)', border: '1px solid var(--border-strong)' }}
                  />
                </label>
              ))}
              {!valid && (
                <p role="alert" className="text-sm m-0 pb-2" style={{ color: 'var(--accent-vermilion)' }}>
                  Waktu mulai harus sebelum waktu selesai, paling lama 1 tahun.
                </p>
              )}
            </div>
          )}
          <div role="group" aria-label="Alat" className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 lg:mx-0 lg:px-0 lg:flex-wrap">
            <Chip active={all} onClick={() => setPicked([])}>
              Semua alat
            </Chip>
            {APPLIANCES.map((a) => (
              <Chip key={a.id} active={picked.includes(a.id)} onClick={() => toggle(a.id)}>
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: `var(--load-${a.id})` }} />
                {a.name}
              </Chip>
            ))}
          </div>
        </div>

        {status === 'error' && (
          <p role="alert" className="text-sm m-0" style={{ color: 'var(--accent-vermilion)' }}>
            Data pemakaian tidak bisa dimuat. Dicoba lagi otomatis.
          </p>
        )}

        {!usage ? (
          <div className="panel-card p-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
            Memuat pemakaian...
          </div>
        ) : (
          <div className="space-y-4 transition-opacity" style={{ opacity: status === 'loading' || !valid ? 0.5 : 1 }}>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Figure label={all ? 'Total pemakaian' : `Pemakaian ${names}`} value={formatEnergy(wh)} note={`Data terekam ${duration(recorded)}`} />
              <Figure label="Perkiraan biaya" value={rupiah(wh)} note="Tarif Rp1.444,70 per kWh" />
              {all && (
                <div className="col-span-2 lg:col-span-1">
                  <Figure label="Dihemat otomatis" value={formatEnergy(usage.totals.saved?.wh ?? 0)} note="Saat ruangan kosong" />
                </div>
              )}
              {shown.length === 1 && (
                <div className="col-span-2 lg:col-span-1">
                  <Figure label="Lama menyala" value={duration(rows[0].on_s)} note={recorded ? `${Math.round((rows[0].on_s / recorded) * 100)}% dari waktu terekam` : undefined} />
                </div>
              )}
            </div>

            <section className="panel-card p-4">
              <h2 className="text-sm font-bold m-0 mb-3" style={{ color: 'var(--ink-primary)' }}>
                {names}, energi per {bucketName(usage.bucket_s)}
              </h2>
              {wh > 0 ? (
                <>
                  <UsageChart
                    series={series}
                    buckets={usage.buckets}
                    bucketS={usage.bucket_s}
                    summary={`Grafik batang pemakaian ${names}, total ${formatEnergy(wh)}`}
                  />
                  {visibleSeries.length > 1 && (
                    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 list-none p-0 m-0 mt-3 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      {visibleSeries.map((s) => (
                        <li key={s.id} className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: `var(--load-${s.id})` }} />
                          {s.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="text-sm text-center m-0 py-14" style={{ color: 'var(--ink-secondary)' }}>
                  {recorded > 0
                    ? `${names} tidak menyala dalam rentang ini.`
                    : 'Belum ada data dalam rentang ini. Grafik terisi selama ESP32 menyala dan mengirim data.'}
                </p>
              )}
            </section>

            <section className="panel-card p-4 overflow-x-auto">
              <h2 className="text-sm font-bold m-0 mb-1" style={{ color: 'var(--ink-primary)' }}>
                Rincian per alat
              </h2>
              <table className="w-full text-sm border-collapse" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr style={{ color: 'var(--ink-muted)' }}>
                    <th className="text-left font-normal text-xs py-2">Alat</th>
                    <th className="text-right font-normal text-xs py-2">Energi</th>
                    <th className="text-right font-normal text-xs py-2">Biaya</th>
                    <th className="text-right font-normal text-xs py-2">Menyala</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows]
                    .sort((a, b) => b.wh - a.wh)
                    .map((r) => (
                      <tr key={r.id} style={{ borderTop: '1px solid var(--border-hairline)', color: 'var(--ink-primary)' }}>
                        <th scope="row" className="text-left font-semibold py-2.5 pr-2">
                          <span className="inline-block w-2.5 h-2.5 rounded-sm mr-2" style={{ backgroundColor: `var(--load-${r.id})` }} />
                          {r.name}
                        </th>
                        <td className="text-right whitespace-nowrap pl-2">{formatEnergy(r.wh)}</td>
                        <td className="text-right whitespace-nowrap pl-2">{rupiah(r.wh)}</td>
                        <td className="text-right whitespace-nowrap pl-2">{r.id === 'other' ? '' : duration(r.on_s)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
