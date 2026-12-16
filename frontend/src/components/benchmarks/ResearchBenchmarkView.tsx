import React, { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import type { BenchmarkReport, ThemeMode } from '../../types/telemetry';
import { RobustnessTable } from './RobustnessTable';

interface ResearchBenchmarkViewProps {
  benchmarks: BenchmarkReport | null;
  loading: boolean;
  theme: ThemeMode;
  onRunBenchmarks: () => void;
}

const RadialRing: React.FC<{ percent: number; color: string; label: string }> = ({
  percent,
  color,
  label,
}) => {
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.min(1, Math.max(0, percent / 100)));
  return (
    <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 84 84" className="w-full h-full -rotate-90">
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--bg-inset)" strokeWidth="7" />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-mono-tech text-sm font-bold" style={{ color }}>
        {label}
      </span>
    </div>
  );
};

export const ResearchBenchmarkView: React.FC<ResearchBenchmarkViewProps> = ({
  benchmarks,
  loading,
  theme,
  onRunBenchmarks,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isDark = theme === 'slate';

  useEffect(() => {
    if (!benchmarks && !loading) {
      onRunBenchmarks();
    }
  }, [benchmarks, loading, onRunBenchmarks]);

  const exportCsv = () => {
    if (!benchmarks) return;
    const rows = [
      ['Jam', 'Kondisi_Ruangan', 'Tanpa_Otomasi_W', 'PIR_Biasa_W', 'NiloGuard_AIoT_W'],
      ...benchmarks.hourly_series.map((r) => [
        r.hour,
        r.occupancy,
        String(r.baseline_w),
        String(r.pir_w),
        String(r.niloguard_w),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'niloguard_uji_24jam_proposal.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!benchmarks) {
    return (
      <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
        Menjalankan simulasi pengujian 24 jam &amp; evaluasi AI...
      </div>
    );
  }

  const { nilm_evaluation, daily_comparison, hourly_series, ir_reliability_experiment } = benchmarks;

  const chartW = 920;
  const chartH = 264;
  const padL = 52;
  const padR = 18;
  const padT = 20;
  const padB = 32;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const maxW = Math.max(1400, ...hourly_series.map((h) => h.baseline_w)) * 1.08;

  const getX = (idx: number) => padL + (idx / (hourly_series.length - 1)) * innerW;
  const getY = (w: number) => padT + innerH - (w / maxW) * innerH;

  const toPoints = (getter: (item: (typeof hourly_series)[number]) => number) =>
    hourly_series.map((item, idx) => `${getX(idx).toFixed(1)},${getY(getter(item)).toFixed(1)}`).join(' ');

  // Build shaded savings delta polygon between Baseline (top) and NiloGuard (bottom)
  const savingsPolygon = [
    ...hourly_series.map((item, idx) => `${getX(idx).toFixed(1)},${getY(item.baseline_w).toFixed(1)}`),
    ...[...hourly_series]
      .reverse()
      .map((item, rIdx) => {
        const idx = hourly_series.length - 1 - rIdx;
        return `${getX(idx).toFixed(1)},${getY(item.niloguard_w).toFixed(1)}`;
      }),
  ].join(' ');

  const hoveredItem = hoverIdx !== null ? hourly_series[hoverIdx] : null;

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-5">
        {/* HEADER */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold m-0">Hasil Pengujian 24 Jam &amp; Dampak Penghematan</h2>
            <p className="text-xs mt-1 m-0" style={{ color: 'var(--ink-secondary)' }}>
              Semua angka di halaman ini hasil simulasi, belum dari beban listrik nyata. Arahkan kursor ke grafik untuk melihat daya per jam.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRunBenchmarks}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Uji Ulang
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border-0"
              style={{ backgroundColor: 'var(--ink-primary)', color: 'var(--bg-surface)' }}
            >
              <Download className="w-3.5 h-3.5" /> Unduh CSV Proposal
            </button>
          </div>
        </div>

        <RobustnessTable />

        {/* 3 VISUAL RADIAL KPI CARDS */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="panel-card p-5 flex items-center gap-4">
            <RadialRing
              percent={daily_comparison.savings_percent}
              color="var(--accent-emerald)"
              label={`${daily_comparison.savings_percent.toFixed(0)}%`}
            />
            <div>
              <div className="text-xs font-bold">Penghematan Energi Harian</div>
              <div className="font-mono-tech text-lg font-bold mt-0.5" style={{ color: 'var(--accent-emerald)' }}>
                {daily_comparison.saved_kwh_per_day} kWh / hari
              </div>
              <div className="text-[11.5px] mt-1 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                Hemat <strong>Rp {Math.round(daily_comparison.monthly_saved_idr_per_room).toLocaleString('id-ID')}/bln</strong> &amp; cegah{' '}
                <strong>{daily_comparison.annual_saved_co2_kg_per_room.toFixed(0)} kg CO₂/thn</strong>.
              </div>
            </div>
          </div>

          <div className="panel-card p-5 flex items-center gap-4">
            <RadialRing
              percent={nilm_evaluation.macro_f1 * 100}
              color="var(--accent-cobalt)"
              label={`${(nilm_evaluation.macro_f1 * 100).toFixed(1)}%`}
            />
            <div>
              <div className="text-xs font-bold">AI Simulasi 3D Mengenali Alat</div>
              <div className="font-mono-tech text-lg font-bold mt-0.5" style={{ color: 'var(--accent-cobalt)' }}>
                Error ±{nilm_evaluation.overall_mae_watts} W
              </div>
              <div className="text-[11.5px] mt-1 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                Uji 20% data terpisah (<strong>{nilm_evaluation.test_samples}</strong> skenario), latensi{' '}
                <strong>{nilm_evaluation.avg_inference_ms} ms</strong>.
              </div>
            </div>
          </div>

          <div className="panel-card p-5 flex items-center gap-4">
            <RadialRing percent={100} color="var(--accent-emerald)" label="0×" />
            <div>
              <div className="text-xs font-bold">Kenyamanan Kelas (Anti Salah Mati)</div>
              <div className="font-mono-tech text-lg font-bold mt-0.5" style={{ color: 'var(--ink-primary)' }}>
                0× <span className="text-xs font-medium" style={{ color: 'var(--accent-vermilion)' }}>vs {daily_comparison.pir_false_shutoffs_per_day}× pada PIR</span>
              </div>
              <div className="text-[11.5px] mt-1 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                Radar mmWave menjaga lampu &amp; AC tetap nyaman saat kelas duduk tenang ujian/ngoding.
              </div>
            </div>
          </div>
        </div>

        {/* INTERACTIVE 24-HOUR AREA CHART WITH HOVER CROSSHAIR */}
        <div className="panel-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold m-0">Profil Beban 24 Jam (Area Hijau = Energi Dihemat)</h3>
              <p className="text-xs mt-0.5 m-0" style={{ color: 'var(--ink-muted)' }}>
                {hoveredItem ? (
                  <span className="font-mono-tech" style={{ color: 'var(--ink-primary)' }}>
                    Pukul <strong>{hoveredItem.hour}</strong> ({hoveredItem.occupancy === 'static_seated' ? 'Kuliah Duduk Diam' : hoveredItem.occupancy === 'moving' ? 'Aktif Bergerak' : 'Kosong'}) —
                    Baseline <strong>{hoveredItem.baseline_w} W</strong> · PIR <strong>{hoveredItem.pir_w} W</strong> · NiloGuard{' '}
                    <strong style={{ color: 'var(--accent-emerald)' }}>{hoveredItem.niloguard_w} W</strong>
                  </span>
                ) : (
                  'Arahkan mouse ke grafik untuk inspeksi daya setiap jam (00:00 – 23:00).'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
              <span style={{ color: 'var(--accent-vermilion)' }}>━━ Tanpa Otomasi ({daily_comparison.baseline_kwh} kWh)</span>
              <span style={{ color: 'var(--accent-amber)' }}>┄┄ PIR Biasa ({daily_comparison.pir_only_kwh} kWh)</span>
              <span style={{ color: 'var(--accent-emerald)' }}>━━ NiloGuard ({daily_comparison.niloguard_kwh} kWh)</span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-auto block"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Seated lecture bands */}
            {hourly_series.map((item, idx) => {
              if (item.occupancy !== 'static_seated') return null;
              const x = getX(idx);
              const stepW = innerW / (hourly_series.length - 1);
              return (
                <rect
                  key={item.hour}
                  x={x - stepW * 0.45}
                  y={padT}
                  width={stepW * 0.9}
                  height={innerH}
                  fill={isDark ? 'rgba(92, 149, 248, 0.12)' : 'rgba(30, 92, 215, 0.08)'}
                />
              );
            })}

            {/* Horizontal gridlines */}
            {[0, 400, 800, 1200].map((wVal) => {
              const y = getY(wVal);
              return (
                <g key={wVal}>
                  <line x1={padL} y1={y} x2={padL + innerW} y2={y} stroke={isDark ? '#29303C' : '#E4E0D6'} strokeWidth="1" />
                  <text x={padL - 8} y={y + 3} textAnchor="end" fill={isDark ? '#8B95A3' : '#7B808A'} fontSize="10" fontFamily="IBM Plex Mono">
                    {wVal}W
                  </text>
                </g>
              );
            })}

            {/* Shaded Green Savings Delta Area! */}
            <polygon
              points={savingsPolygon}
              fill={isDark ? 'rgba(45, 187, 137, 0.16)' : 'rgba(11, 122, 85, 0.13)'}
            />

            {/* Curves */}
            <polyline fill="none" stroke="#C92A2A" strokeWidth="2.2" points={toPoints((d) => d.baseline_w)} />
            <polyline fill="none" stroke="#C66909" strokeWidth="1.6" strokeDasharray="5 4" points={toPoints((d) => d.pir_w)} />
            <polyline fill="none" stroke="#0B7A55" strokeWidth="2.8" points={toPoints((d) => d.niloguard_w)} />

            {/* Interactive Hover Crosshair & Dots */}
            {hoverIdx !== null && hoveredItem && (
              <g>
                <line
                  x1={getX(hoverIdx)}
                  y1={padT}
                  x2={getX(hoverIdx)}
                  y2={padT + innerH}
                  stroke="var(--ink-muted)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle cx={getX(hoverIdx)} cy={getY(hoveredItem.baseline_w)} r="4.5" fill="#C92A2A" stroke="#FFFFFF" strokeWidth="1.5" />
                <circle cx={getX(hoverIdx)} cy={getY(hoveredItem.niloguard_w)} r="5" fill="#0B7A55" stroke="#FFFFFF" strokeWidth="1.5" />
              </g>
            )}

            {/* Invisible interactive hover columns per hour */}
            {hourly_series.map((item, idx) => {
              const stepW = innerW / (hourly_series.length - 1);
              return (
                <rect
                  key={item.hour}
                  x={getX(idx) - stepW / 2}
                  y={padT}
                  width={stepW}
                  height={innerH}
                  fill="transparent"
                  style={{ cursor: 'crosshair' }}
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              );
            })}

            {/* X-axis ticks */}
            {hourly_series.map((item, idx) => {
              if (idx % 3 !== 0 && idx !== 23) return null;
              return (
                <text key={item.hour} x={getX(idx)} y={chartH - 8} textAnchor="middle" fill={isDark ? '#8B95A3' : '#7B808A'} fontSize="10" fontFamily="IBM Plex Mono">
                  {item.hour}
                </text>
              );
            })}
          </svg>
        </div>

        {/* BOTTOM ROW: IR RELIABILITY + PER-APPLIANCE ACCURACY */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="panel-card p-5 lg:col-span-5">
            <h3 className="text-sm font-bold m-0">Keandalan IR: Open-Loop vs Closed-Loop NILM</h3>
            <p className="text-xs mt-1 mb-4 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              500 percobaan per tingkat gangguan. IR biasa gagal diam-diam saat terhalang; NiloGuard mendeteksi 100% dan mencoba ulang otomatis.
            </p>
            <div className="space-y-3">
              {ir_reliability_experiment.map((row) => (
                <div key={row.obstruction_rate_pct} className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-canvas)' }}>
                  <div className="flex justify-between text-xs font-bold mb-2">
                    <span>Gangguan Penghalang {row.obstruction_rate_pct}%</span>
                    <span style={{ color: 'var(--accent-emerald)' }}>100% Terdeteksi</span>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span className="w-24" style={{ color: 'var(--ink-muted)' }}>IR Biasa</span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                        <div className="h-full rounded-full" style={{ width: `${row.open_loop_success_pct}%`, backgroundColor: 'var(--accent-amber)' }} />
                      </div>
                      <span className="font-mono-tech w-11 text-right">{row.open_loop_success_pct}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-24 font-semibold" style={{ color: 'var(--accent-emerald)' }}>NiloGuard</span>
                      <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                        <div className="h-full rounded-full" style={{ width: `${row.closed_loop_recovery_pct}%`, backgroundColor: 'var(--accent-emerald)' }} />
                      </div>
                      <span className="font-mono-tech w-11 text-right font-bold">{row.closed_loop_recovery_pct}%</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel-card p-5 lg:col-span-7">
            <h3 className="text-sm font-bold m-0">Akurasi AI Simulasi 3D per Perangkat</h3>
            <p className="text-xs mt-1 mb-4" style={{ color: 'var(--ink-secondary)' }}>
              Diuji pada {nilm_evaluation.test_samples} jendela data simulasi terpisah (F1-Score &amp; MAE Watt).
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="text-[11px]" style={{ color: 'var(--ink-muted)', borderBottom: '1px solid var(--border-hairline)' }}>
                    <th className="py-2 pr-2 font-medium">Perangkat</th>
                    <th className="py-2 px-2 font-medium w-40">F1-Score</th>
                    <th className="py-2 px-2 font-medium">Precision</th>
                    <th className="py-2 px-2 font-medium">Recall</th>
                    <th className="py-2 pl-2 font-medium text-right">Error (MAE)</th>
                  </tr>
                </thead>
                <tbody className="font-mono-tech">
                  {nilm_evaluation.per_appliance.map((m) => (
                    <tr key={m.id} style={{ borderBottom: '1px solid var(--border-hairline)' }}>
                      <td className="py-2.5 pr-2 font-sans font-bold text-[13px]">{m.name}</td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                            <div className="h-full rounded-full" style={{ width: `${m.f1 * 100}%`, backgroundColor: 'var(--accent-emerald)' }} />
                          </div>
                          <span className="font-bold" style={{ color: 'var(--accent-emerald)' }}>
                            {(m.f1 * 100).toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2">{(m.precision * 100).toFixed(1)}%</td>
                      <td className="py-2.5 px-2">{(m.recall * 100).toFixed(1)}%</td>
                      <td className="py-2.5 pl-2 text-right">±{m.mae_watts.toFixed(1)} W</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
