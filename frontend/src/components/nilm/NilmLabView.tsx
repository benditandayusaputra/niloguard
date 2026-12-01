import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Plus, Sparkles } from 'lucide-react';
import type { LoadCategory, TelemetryPacket, ThemeMode } from '../../types/telemetry';

interface NilmLabViewProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
  onStartCalibration: (
    name: string,
    rated_power_w: number,
    load_type: LoadCategory,
    duration_seconds?: number
  ) => void;
}

export const NilmLabView: React.FC<NilmLabViewProps> = ({
  telemetry,
  theme,
  onStartCalibration,
}) => {
  const oscCanvasRef = useRef<HTMLCanvasElement>(null);
  const viCanvasRef = useRef<HTMLCanvasElement>(null);

  const [calName, setCalName] = useState('Ketel Listrik');
  const [calPower, setCalPower] = useState(600);
  const [calType, setCalType] = useState<LoadCategory>('resistive');

  const isDark = theme === 'slate';

  // Instrument-grade HiDPI 50Hz AC Waveform Oscilloscope
  useEffect(() => {
    const canvas = oscCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Rich precision oscilloscope instrument screen (subtle dark laboratory CRT slate)
    ctx.fillStyle = '#12161D';
    ctx.fillRect(0, 0, width, height);

    const padL = 44;
    const padR = 46;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const midY = padT + plotH / 2;

    // Fine calibration graticule
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }
    for (let i = 0; i <= 8; i++) {
      const x = padL + (plotW * i) / 8;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    const vWave = telemetry.voltage_wave;
    const iWave = telemetry.current_wave;
    const n = Math.min(vWave.length, iWave.length);
    if (n < 2) return;

    // Voltage wave (crisp cobalt)
    ctx.strokeStyle = '#5C95F8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = padL + (k / (n - 1)) * plotW;
      const y = midY - (vWave[k] / 360) * (plotH * 0.44);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Aggregate current wave with soft glow stroke
    const maxI = Math.max(4.0, ...iWave.map((v) => Math.abs(v))) * 1.15;
    const iCol = telemetry.anomaly.detected ? '#F05A5A' : '#F2A33A';

    ctx.save();
    ctx.shadowColor = iCol;
    ctx.shadowBlur = 8;
    ctx.strokeStyle = iCol;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = padL + (k / (n - 1)) * plotW;
      const y = midY - (iWave[k] / maxI) * (plotH * 0.44);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#8A96A8';
    ctx.font = "10px 'IBM Plex Mono', monospace";
    ctx.fillText('+350V', 4, padT + 8);
    ctx.fillText('0V', 16, midY + 3);
    ctx.fillText('-350V', 4, padT + plotH);
    ctx.fillText(`+${maxI.toFixed(1)}A`, width - padR + 5, padT + 8);
    ctx.fillText(`-${maxI.toFixed(1)}A`, width - padR + 5, padT + plotH);
    ctx.fillText('0 ms', padL, height - 7);
    ctx.fillText('20 ms (1 siklus PLN 50Hz)', padL + plotW / 2 - 70, height - 7);
    ctx.fillText('40 ms', padL + plotW - 32, height - 7);
  }, [telemetry.voltage_wave, telemetry.current_wave, telemetry.anomaly.detected]);

  // Crisp HiDPI V-I Signature Curve
  useEffect(() => {
    const canvas = viCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#12161D';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const rX = width * 0.40;
    const rY = height * 0.39;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - rX, cy - rY, rX * 2, rY * 2);
    ctx.beginPath();
    ctx.moveTo(cx - rX, cy);
    ctx.lineTo(cx + rX, cy);
    ctx.moveTo(cx, cy - rY);
    ctx.lineTo(cx, cy + rY);
    ctx.stroke();

    const vv = telemetry.vi_v;
    const ii = telemetry.vi_i;
    const n = Math.min(vv.length, ii.length);
    if (n < 2) return;

    const maxI = Math.max(2.5, ...ii.map((x) => Math.abs(x))) * 1.15;
    const lineCol = telemetry.anomaly.detected ? '#F05A5A' : '#5C95F8';

    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const x = cx + (vv[k] / 340) * rX;
      const y = cy - (ii[k] / maxI) * rY;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = telemetry.anomaly.detected ? 'rgba(240, 90, 90, 0.16)' : 'rgba(92, 149, 248, 0.16)';
    ctx.fill();
    ctx.save();
    ctx.shadowColor = lineCol;
    ctx.shadowBlur = 7;
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#8A96A8';
    ctx.font = "9.5px 'IBM Plex Mono', monospace";
    ctx.fillText('v(t) →', width - 44, cy - 5);
    ctx.fillText('i(t) ↑', cx + 5, 14);
  }, [telemetry.vi_v, telemetry.vi_i, telemetry.anomaly.detected]);

  const { electrical, fft_freqs, fft_amps, appliances, anomaly, calibration } = telemetry;
  const maxHarmonic = Math.max(0.4, ...fft_amps.slice(1));

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-5">
        {/* TOP VISUAL 3-STEP FLOW */}
        <div className="panel-card p-4">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3">
            <div className="p-3.5 rounded-xl flex items-start gap-3" style={{ backgroundColor: 'var(--bg-canvas)' }}>
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center font-mono-tech text-xs font-bold shrink-0"
                style={{ backgroundColor: 'var(--accent-cobalt)', color: '#FFFFFF' }}
              >
                1
              </span>
              <div>
                <div className="text-xs font-bold">Baca 1 Kabel Panel Utama</div>
                <div className="text-[11.5px] mt-0.5 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                  Total <strong className="font-mono-tech">{electrical.p_watts.toFixed(0)} W</strong> ·{' '}
                  <strong className="font-mono-tech">{electrical.i_rms.toFixed(2)} A</strong> · PF{' '}
                  <strong className="font-mono-tech">{electrical.power_factor.toFixed(2)}</strong>
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 hidden md:block shrink-0" style={{ color: 'var(--ink-muted)' }} />
            <div className="p-3.5 rounded-xl flex items-start gap-3" style={{ backgroundColor: 'var(--bg-canvas)' }}>
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center font-mono-tech text-xs font-bold shrink-0"
                style={{ backgroundColor: 'var(--accent-amber)', color: '#FFFFFF' }}
              >
                2
              </span>
              <div>
                <div className="text-xs font-bold">Ekstrak Sidik Jari Gelombang</div>
                <div className="text-[11.5px] mt-0.5 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                  FFT memisahkan harmonik (THD <strong className="font-mono-tech">{electrical.thd_percent.toFixed(1)}%</strong>) &amp; fase daya reaktif.
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 hidden md:block shrink-0" style={{ color: 'var(--ink-muted)' }} />
            <div className="p-3.5 rounded-xl flex items-start gap-3" style={{ backgroundColor: 'var(--bg-canvas)' }}>
              <span
                className="w-6 h-6 rounded-full flex items-center justify-center font-mono-tech text-xs font-bold shrink-0"
                style={{ backgroundColor: 'var(--accent-emerald)', color: '#FFFFFF' }}
              >
                3
              </span>
              <div>
                <div className="text-xs font-bold">AI Kenali Tiap Perangkat</div>
                <div className="text-[11.5px] mt-0.5 leading-snug" style={{ color: 'var(--ink-secondary)' }}>
                  Akurasi <strong className="font-mono-tech">{(telemetry.model_macro_f1 * 100).toFixed(1)}%</strong> dalam{' '}
                  <strong className="font-mono-tech">{telemetry.inference_latency_ms.toFixed(1)} ms</strong> tanpa smart plug.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ROW 2: PRECISION INSTRUMENT BEZELS (OSCILLOSCOPE + V-I + FFT SPECTRUM) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 50Hz Oscilloscope */}
          <div className="panel-card p-4 lg:col-span-6 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div>
                <h3 className="text-sm font-bold m-0">Osiloskop AC 50Hz (Sampling 2 kHz)</h3>
                <p className="text-[11px] m-0" style={{ color: 'var(--ink-muted)' }}>
                  Tegangan PLN (biru) &amp; arus agregat (oranye) dari satu titik sensor panel
                </p>
              </div>
              <div className="flex items-center gap-2 font-mono-tech text-[10.5px]">
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  Q: {electrical.q_var >= 0 ? '+' : ''}{electrical.q_var.toFixed(0)} VAR
                </span>
                <span className="px-2 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  {electrical.v_rms.toFixed(1)} V
                </span>
              </div>
            </div>
            <div className="w-full h-60 rounded-xl overflow-hidden" style={{ border: '1px solid #242B36' }}>
              <canvas ref={oscCanvasRef} className="w-full h-full block" />
            </div>
          </div>

          {/* V-I Trajectory */}
          <div className="panel-card p-4 lg:col-span-3 flex flex-col">
            <div className="mb-2.5">
              <h3 className="text-sm font-bold m-0">Kurva Sidik Jari V-I</h3>
              <p className="text-[11px] m-0" style={{ color: 'var(--ink-muted)' }}>
                Pemanas = lurus · AC = elips · PC = berlekuk
              </p>
            </div>
            <div className="w-full h-60 rounded-xl overflow-hidden" style={{ border: '1px solid #242B36' }}>
              <canvas ref={viCanvasRef} className="w-full h-full block" />
            </div>
          </div>

          {/* FFT Harmonic Spectrum */}
          <div className="panel-card p-4 lg:col-span-3 flex flex-col">
            <div className="mb-2.5">
              <h3 className="text-sm font-bold m-0">Spektrum Harmonik FFT</h3>
              <p className="text-[11px] m-0" style={{ color: 'var(--ink-muted)' }}>
                Orde ganjil H3/H5/H7 membedakan beban elektronik
              </p>
            </div>
            <div
              className="flex-1 min-h-[240px] rounded-xl p-3 flex items-end justify-between gap-1.5"
              style={{ backgroundColor: '#12161D', border: '1px solid #242B36' }}
            >
              {fft_freqs.map((freq, idx) => {
                const amp = fft_amps[idx] ?? 0;
                const pct =
                  idx === 0
                    ? Math.min(100, (amp / Math.max(1, electrical.i_rms * 1.15)) * 100)
                    : Math.min(100, (amp / maxHarmonic) * 86);
                const isOdd = idx % 2 === 0;
                return (
                  <div key={freq} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                    <span className="font-mono-tech text-[9px]" style={{ color: '#8A96A8' }}>
                      {amp >= 0.08 ? amp.toFixed(1) : ''}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className="w-full rounded-t transition-all duration-150"
                        style={{
                          height: `${Math.max(4, pct)}%`,
                          backgroundColor: idx === 0 ? '#5C95F8' : isOdd ? '#F2A33A' : '#354052',
                        }}
                      />
                    </div>
                    <span className="font-mono-tech text-[9.5px]" style={{ color: '#B4BECA' }}>
                      H{idx + 1}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ROW 3: LIVE AI PREDICTION CARDS + 5-SECOND FAST CALIBRATION */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="panel-card p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold m-0">Hasil Pembacaan AI per Perangkat</h3>
                <p className="text-xs mt-0.5 m-0" style={{ color: 'var(--ink-muted)' }}>
                  Perbandingan daya nyata vs tebakan model ExtraTrees + deteksi anomali kompleks
                </p>
              </div>
              <span
                className="text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1.5"
                style={{
                  backgroundColor: anomaly.detected ? 'var(--accent-vermilion-soft)' : 'var(--accent-emerald-soft)',
                  color: anomaly.detected ? 'var(--accent-vermilion)' : 'var(--accent-emerald)',
                }}
              >
                {anomaly.detected ? <AlertTriangle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                {anomaly.detected ? `Anomali +${Math.round(anomaly.residual_watts)} W` : 'Semua Profil Normal'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {appliances.map((app) => (
                <div
                  key={app.id}
                  className="p-3 rounded-xl flex flex-col gap-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: `1px solid ${app.anomaly_flagged ? 'var(--accent-vermilion)' : 'var(--border-hairline)'}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold truncate">{app.short_name}</span>
                    <span
                      className="font-mono-tech text-[10.5px] font-bold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: app.predicted_on
                          ? app.anomaly_flagged
                            ? 'var(--accent-vermilion-soft)'
                            : 'var(--accent-amber-soft)'
                          : 'var(--bg-subtle)',
                        color: app.predicted_on
                          ? app.anomaly_flagged
                            ? 'var(--accent-vermilion)'
                            : 'var(--accent-amber)'
                          : 'var(--ink-muted)',
                      }}
                    >
                      {app.predicted_on ? `${app.predicted_watts.toFixed(0)} W` : 'OFF'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${Math.round(app.probability * 100)}%`,
                          backgroundColor: app.predicted_on ? 'var(--accent-cobalt)' : 'var(--border-strong)',
                        }}
                      />
                    </div>
                    <span className="font-mono-tech text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {Math.round(app.probability * 100)}%
                    </span>
                  </div>
                  <div className="text-[10.5px] flex justify-between" style={{ color: 'var(--ink-muted)' }}>
                    <span>Asli: {app.actual_on ? `${app.actual_watts.toFixed(0)} W` : 'Mati'}</span>
                    <span style={{ color: app.actual_on === app.predicted_on ? 'var(--accent-emerald)' : 'var(--accent-amber)' }}>
                      {app.actual_on === app.predicted_on ? 'Cocok' : 'Sinkronisasi'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* FAST CALIBRATION CARD */}
          <div className="panel-card p-5 lg:col-span-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-cobalt)' }} />
                <h3 className="text-sm font-bold m-0">Kalibrasi Alat Baru (5 Detik)</h3>
              </div>
              <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                Mengatasi kelemahan produk NILM komersial yang butuh berminggu-minggu mengenali alat baru. Pilih perangkat, klik rekam, dan AI langsung melatih ulang modelnya secara live.
              </p>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {[
                  { name: 'Ketel Listrik', w: 600, t: 'resistive' as LoadCategory },
                  { name: 'Air Purifier', w: 48, t: 'inductive' as LoadCategory },
                  { name: 'Printer 3D', w: 420, t: 'smps' as LoadCategory },
                ].map((d) => (
                  <button
                    key={d.name}
                    type="button"
                    disabled={calibration.active}
                    onClick={() => {
                      setCalName(d.name);
                      setCalPower(d.w);
                      setCalType(d.t);
                    }}
                    className="text-xs font-medium px-3 py-1.5 rounded-lg cursor-pointer transition-all"
                    style={{
                      backgroundColor: calName === d.name ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                      color: calName === d.name ? 'var(--bg-surface)' : 'var(--ink-secondary)',
                      border: 'none',
                    }}
                  >
                    {d.name} ({d.w}W)
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 mt-4">
                <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Nama Perangkat
                  <input
                    type="text"
                    value={calName}
                    onChange={(e) => setCalName(e.target.value)}
                    disabled={calibration.active}
                    className="mt-1 w-full px-3 py-2 rounded-lg text-xs"
                    style={{
                      backgroundColor: isDark ? 'var(--bg-subtle)' : 'var(--bg-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </label>
                <label className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Daya (Watt)
                  <input
                    type="number"
                    min={30}
                    max={1500}
                    value={calPower}
                    onChange={(e) => setCalPower(Number(e.target.value))}
                    disabled={calibration.active}
                    className="mt-1 w-full px-3 py-2 rounded-lg text-xs font-mono-tech"
                    style={{
                      backgroundColor: isDark ? 'var(--bg-subtle)' : 'var(--bg-canvas)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </label>
              </div>
            </div>

            <div>
              {calibration.active ? (
                <div className="p-3.5 rounded-xl" style={{ backgroundColor: 'var(--accent-cobalt-soft)' }}>
                  <div className="flex justify-between text-xs font-bold mb-2" style={{ color: 'var(--accent-cobalt)' }}>
                    <span>Merekam profil &quot;{calibration.device_name}&quot;...</span>
                    <span className="font-mono-tech">{calibration.seconds_remaining.toFixed(1)} dtk</span>
                  </div>
                  <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <div
                      className="h-full transition-all duration-200"
                      style={{ width: `${Math.round(calibration.progress * 100)}%`, backgroundColor: 'var(--accent-cobalt)' }}
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartCalibration(calName, calPower, calType, 5.0)}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer border-0 transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent-cobalt)', color: '#FFFFFF' }}
                >
                  <Plus className="w-4 h-4" /> Rekam &amp; Latih AI Sekarang (5 Detik)
                </button>
              )}

              {calibration.completed_message && !calibration.active && (
                <div
                  className="mt-3 p-3 rounded-xl text-xs leading-relaxed"
                  style={{ backgroundColor: 'var(--accent-emerald-soft)', color: 'var(--accent-emerald)' }}
                >
                  Berhasil! <strong>{calibration.device_name}</strong> sudah muncul di ruangan 3D dan langsung terbaca oleh AI.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
