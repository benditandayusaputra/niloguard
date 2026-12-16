import React, { useEffect, useId, useRef, useState } from 'react';

export interface Series {
  id: string;
  name: string;
  values: number[];
}

interface UsageChartProps {
  series: Series[];
  buckets: number[];
  bucketS: number;
  summary: string;
}

const HEIGHT = 260;
const PAD = { top: 14, right: 8, bottom: 26, left: 48 };
const GAP = 2;

const colorOf = (id: string) => `var(--load-${id})`;

/** Batas atas dan jarak garis yang enak dibaca (1, 2, 2,5, 5 kali pangkat sepuluh). */
function niceScale(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 1, step: 0.5 };
  const raw = max / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * base >= raw) ?? 10) * base;
  return { top: Math.ceil(max / step - 1e-9) * step, step };
}

const number = (v: number, digits: number) =>
  v.toLocaleString('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export const formatEnergy = (wh: number): string =>
  wh >= 1000 ? `${number(wh / 1000, 2)} kWh` : `${number(wh, wh < 10 ? 2 : wh < 100 ? 1 : 0)} Wh`;

const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const date = (ts: number) => new Date(ts * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });

const axisLabel = (ts: number, size: number) => {
  if (size >= 86400) return date(ts);
  return clock(ts) === '00.00' ? date(ts) : clock(ts);
};

const rangeLabel = (ts: number, size: number) => {
  if (size >= 86400) return new Date(ts * 1000).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
  const until = size < 60 ? '' : ` sampai ${clock(ts + size)}`;
  const time = size < 60 ? new Date(ts * 1000).toLocaleTimeString('id-ID') : clock(ts);
  return `${date(ts)}, ${time}${until}`;
};

/** Persegi dengan sudut atas membulat, dasar tetap siku. */
function topRounded(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

export const UsageChart: React.FC<UsageChartProps> = ({ series, buckets, bucketS, summary }) => {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const hintId = useId();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const n = buckets.length;
  const sums = buckets.map((_, i) => series.reduce((t, s) => t + (s.values[i] ?? 0), 0));
  const max = Math.max(...sums, 0);
  const inKwh = max >= 1000;
  const { top, step } = niceScale(inKwh ? max / 1000 : max);
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = n ? plotW / n : 0;
  const barW = Math.max(1.5, Math.min(24, band - GAP));
  const y = (wh: number) => PAD.top + plotH - ((inKwh ? wh / 1000 : wh) / top) * plotH;
  const labelEvery = Math.max(1, Math.ceil(58 / Math.max(band, 1)));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const index = active !== null && active < n ? active : null;

  const pick = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0;
    const i = Math.floor((clientX - left - PAD.left) / band);
    setActive(i >= 0 && i < n ? i : null);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) {
      e.preventDefault();
      setActive((i) => Math.min(n - 1, Math.max(0, (i ?? (move > 0 ? -1 : n)) + move)));
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  };

  const tipX = index === null ? 0 : PAD.left + band * (index + 0.5);

  return (
    <div ref={box} className="relative" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={summary}
          aria-describedby={hintId}
          tabIndex={0}
          style={{ touchAction: 'pan-y', display: 'block' }}
          onMouseDown={(e) => e.preventDefault()} // sentuhan tidak perlu garis fokus
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
        >
          {ticks.map((t) => {
            const ty = y(inKwh ? t * 1000 : t);
            return (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={ty} y2={ty} stroke="var(--border-hairline)" />
                <text x={PAD.left - 8} y={ty} textAnchor="end" dominantBaseline="central" fontSize="11" fill="var(--ink-muted)">
                  {number(t, 2)}
                </text>
              </g>
            );
          })}
          {index !== null && (
            <rect x={PAD.left + band * index} y={PAD.top} width={band} height={plotH} fill="var(--bg-subtle)" />
          )}
          {buckets.map((ts, i) => {
            const x = PAD.left + band * i + (band - barW) / 2;
            let base = 0;
            const parts = series.filter((s) => (s.values[i] ?? 0) > 0);
            return (
              <g key={ts}>
                {parts.map((s, k) => {
                  const y1 = y(base);
                  base += s.values[i];
                  const y0 = y(base);
                  const last = k === parts.length - 1;
                  const h = Math.max(0.75, y1 - y0 - (k > 0 && y1 - y0 > 4 ? GAP : 0));
                  return last ? (
                    <path key={s.id} d={topRounded(x, y0, barW, h)} fill={colorOf(s.id)} />
                  ) : (
                    <rect key={s.id} x={x} y={y0} width={barW} height={h} fill={colorOf(s.id)} />
                  );
                })}
              </g>
            );
          })}
          {buckets.map(
            (ts, i) =>
              (n - 1 - i) % labelEvery === 0 && (
                <text
                  key={ts}
                  x={Math.min(width - 20, Math.max(PAD.left + 14, PAD.left + band * (i + 0.5)))}
                  y={HEIGHT - 8}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--ink-muted)"
                >
                  {axisLabel(ts, bucketS)}
                </text>
              ),
          )}
          <text x={0} y={9} fontSize="11" fill="var(--ink-muted)">
            {inKwh ? 'kWh' : 'Wh'}
          </text>
        </svg>
      )}
      <span id={hintId} className="sr-only">
        Pakai tombol panah kiri dan kanan untuk membaca tiap batang. Semua angka juga ada di tabel di bawah.
      </span>
      {index !== null && (
        <div
          role="status"
          className="absolute top-2 pointer-events-none rounded-lg px-3 py-2 text-xs w-max max-w-[220px]"
          style={{
            left: tipX < width / 2 ? Math.min(tipX + band / 2 + 8, width - 200) : undefined,
            right: tipX < width / 2 ? undefined : Math.min(width - tipX + band / 2 + 8, width - 200),
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-hairline)',
            boxShadow: 'var(--shadow-hud)',
          }}
        >
          <div style={{ color: 'var(--ink-secondary)' }}>{rangeLabel(buckets[index], bucketS)}</div>
          <div className="text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
            {formatEnergy(sums[index])}
          </div>
          {series.length > 1 &&
            series
              .filter((s) => s.values[index] > 0)
              .reverse()
              .map((s) => (
                <div key={s.id} className="flex items-center gap-2 mt-0.5">
                  <span className="w-3 h-0.5 rounded-full shrink-0" style={{ backgroundColor: colorOf(s.id) }} />
                  <b style={{ color: 'var(--ink-primary)' }}>{formatEnergy(s.values[index])}</b>
                  <span style={{ color: 'var(--ink-secondary)' }}>{s.name}</span>
                </div>
              ))}
        </div>
      )}
    </div>
  );
};
