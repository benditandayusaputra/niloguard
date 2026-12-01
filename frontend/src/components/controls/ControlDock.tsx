import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Fan,
  LampCeiling,
  Monitor,
  Radio,
  Refrigerator,
  ShieldCheck,
  Snowflake,
  Thermometer,
  Zap,
} from 'lucide-react';
import type { ControlMode, OccupancyMode, TelemetryPacket } from '../../types/telemetry';

interface ControlDockProps {
  telemetry: TelemetryPacket;
  powerHistory: Array<{ tick: number; p: number; waste: number }>;
  onToggleAppliance: (id: string) => void;
  onSetOccupancy: (mode: OccupancyMode) => void;
  onUpdateScenario: (payload: {
    ir_obstructed?: boolean;
    ac_fault_injected?: boolean;
    control_mode?: ControlMode;
    grace_period_seconds?: number;
  }) => void;
}

const APPLIANCE_META: Record<
  string,
  { title: string; color: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  ac_split: { title: 'AC Split 1 PK', color: '#D97706', Icon: Snowflake },
  fridge: { title: 'Kulkas Lab', color: '#0B7A55', Icon: Refrigerator },
  led_lights: { title: 'Lampu Ruang', color: '#EAB308', Icon: LampCeiling },
  exhaust_fan: { title: 'Kipas Sirkulasi', color: '#0891B2', Icon: Fan },
  dispenser: { title: 'Dispenser Air', color: '#EA580C', Icon: Thermometer },
  workstation: { title: 'PC & Proyektor', color: '#1E5CD7', Icon: Monitor },
};

const ToggleSwitch: React.FC<{ checked: boolean; color?: string }> = ({
  checked,
  color = 'var(--accent-amber)',
}) => (
  <span
    className="toggle-track"
    style={{ backgroundColor: checked ? color : 'var(--border-strong)' }}
  >
    <span
      className="toggle-thumb"
      style={{ transform: checked ? 'translateX(21px)' : 'translateX(3px)' }}
    />
  </span>
);

/** Bespoke Swiss-instrument semi-circular Power Arc Gauge + Live Sparkline. */
const PowerInstrumentCard: React.FC<{
  telemetry: TelemetryPacket;
  powerHistory: Array<{ tick: number; p: number; waste: number }>;
  autoMode: boolean;
  onToggleAuto: () => void;
}> = ({ telemetry, powerHistory, autoMode, onToggleAuto }) => {
  const { electrical, closed_loop, anomaly, appliances } = telemetry;
  const maxGaugeW = 1650;
  const pct = Math.min(1, Math.max(0, electrical.p_watts / maxGaugeW));

  // Semi-circle arc geometry (radius 74, center 100, 88)
  const r = 72;
  const halfCircumference = Math.PI * r;
  const dashOffset = halfCircumference * (1 - pct);

  const arcColor = anomaly.detected
    ? 'var(--accent-vermilion)'
    : closed_loop.waste_watts > 100
      ? 'var(--accent-vermilion)'
      : electrical.p_watts < 220
        ? 'var(--accent-emerald)'
        : 'var(--accent-amber)';

  const idrPerHour = (electrical.p_watts / 1000) * 1444.7;

  // Build live rolling sparkline polyline
  const sparkPoints = (() => {
    const pts = powerHistory.length >= 2 ? powerHistory : [{ tick: 0, p: electrical.p_watts, waste: 0 }, { tick: 1, p: electrical.p_watts, waste: 0 }];
    const maxS = Math.max(1200, ...pts.map((x) => x.p)) * 1.1;
    return pts
      .map((item, idx) => {
        const x = (idx / Math.max(1, pts.length - 1)) * 280;
        const y = 38 - (item.p / maxS) * 34;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  const activeLoads = appliances.filter((a) => a.actual_on && a.actual_watts > 0);
  const totalActiveW = Math.max(1, activeLoads.reduce((sum, a) => sum + a.actual_watts, 0));

  return (
    <div
      className="p-4 rounded-xl"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
          Meteran Listrik Utama
        </span>
        <button
          type="button"
          onClick={onToggleAuto}
          className="flex items-center gap-1.5 cursor-pointer bg-transparent border-0 p-0"
          title="Aktifkan/matikan kendali hemat otomatis"
        >
          <span className="text-[11px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
            Otomatis
          </span>
          <ToggleSwitch checked={autoMode} color="var(--accent-emerald)" />
        </button>
      </div>

      {/* Semi-circular Swiss Power Arc Gauge */}
      <div className="relative flex flex-col items-center">
        <svg viewBox="0 0 200 108" className="w-52 h-auto overflow-visible">
          {/* Calibration tick marks */}
          {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
            const angle = Math.PI * (1 - t);
            const x1 = 100 + Math.cos(angle) * 82;
            const y1 = 92 - Math.sin(angle) * 82;
            const x2 = 100 + Math.cos(angle) * 87;
            const y2 = 92 - Math.sin(angle) * 87;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--border-strong)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            );
          })}

          {/* Track arc */}
          <path
            d="M 28 92 A 72 72 0 0 1 172 92"
            fill="none"
            stroke="var(--bg-inset)"
            strokeWidth="12"
            strokeLinecap="round"
          />

          {/* Live animated value arc */}
          <path
            d="M 28 92 A 72 72 0 0 1 172 92"
            fill="none"
            stroke={arcColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={halfCircumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 260ms ease, stroke 260ms ease' }}
          />

          {/* Center Readout */}
          <text
            x="100"
            y="74"
            textAnchor="middle"
            fill="var(--ink-primary)"
            fontFamily="IBM Plex Mono"
            fontSize="26"
            fontWeight="700"
          >
            {electrical.p_watts.toFixed(0)}
          </text>
          <text
            x="100"
            y="91"
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontFamily="IBM Plex Sans"
            fontSize="10.5"
            fontWeight="600"
          >
            WATT · Rp {idrPerHour.toFixed(0)}/jam
          </text>
        </svg>
      </div>

      {/* Live Rolling Sparkline */}
      <div className="mt-1">
        <div className="flex items-center justify-between text-[10px] mb-1" style={{ color: 'var(--ink-muted)' }}>
          <span>Grafik daya real-time</span>
          <span className="font-mono-tech">
            {electrical.v_rms.toFixed(0)}V · PF {electrical.power_factor.toFixed(2)}
          </span>
        </div>
        <div
          className="w-full h-10 rounded-md overflow-hidden px-1 py-0.5"
          style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-hairline)' }}
        >
          <svg viewBox="0 0 280 40" preserveAspectRatio="none" className="w-full h-full block">
            <polyline
              fill="none"
              stroke={arcColor}
              strokeWidth="2"
              strokeLinejoin="round"
              points={sparkPoints}
            />
          </svg>
        </div>
      </div>

      {/* Stacked AI Disaggregation Load Share Bar */}
      <div className="mt-3">
        <div className="flex items-center justify-between text-[10px] mb-1">
          <span style={{ color: 'var(--ink-muted)' }}>Komposisi beban terbaca AI</span>
          <span className="font-mono-tech font-semibold" style={{ color: 'var(--accent-emerald)' }}>
            Akurasi {(telemetry.model_macro_f1 * 100).toFixed(1)}%
          </span>
        </div>
        <div className="w-full h-2.5 rounded-full overflow-hidden flex gap-0.5" style={{ backgroundColor: 'var(--bg-inset)' }}>
          {activeLoads.map((a) => {
            const meta = APPLIANCE_META[a.id];
            const widthPct = (a.actual_watts / totalActiveW) * 100;
            return (
              <div
                key={a.id}
                title={`${meta?.title ?? a.short_name}: ${a.actual_watts.toFixed(0)}W`}
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: a.anomaly_flagged ? 'var(--accent-vermilion)' : meta?.color ?? '#235CD7',
                  transition: 'width 260ms ease',
                }}
              />
            );
          })}
        </div>
        {closed_loop.saved_wh_session > 0 && (
          <div
            className="mt-2 px-2.5 py-1.5 rounded-md text-[11px] font-medium flex items-center justify-between"
            style={{ backgroundColor: 'var(--accent-emerald-soft)', color: 'var(--accent-emerald)' }}
          >
            <span>Terhemat sesi ini</span>
            <strong className="font-mono-tech">
              {closed_loop.saved_wh_session.toFixed(0)} Wh · Rp {closed_loop.saved_idr_session.toLocaleString('id-ID')}
            </strong>
          </div>
        )}
      </div>
    </div>
  );
};

export const ControlDock: React.FC<ControlDockProps> = ({
  telemetry,
  powerHistory,
  onToggleAppliance,
  onSetOccupancy,
  onUpdateScenario,
}) => {
  const [showLogs, setShowLogs] = useState(false);
  const { electrical, sensors, appliances, events } = telemetry;
  const autoMode = telemetry.control_mode === 'auto';
  const totalW = Math.max(1, electrical.p_watts);

  return (
    <aside
      className="h-full overflow-y-auto flex flex-col gap-5 p-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderLeft: '1px solid var(--border-hairline)',
      }}
    >
      {/* 1. BESPOKE POWER ARC GAUGE + SPARKLINE + LOAD SHARE */}
      <PowerInstrumentCard
        telemetry={telemetry}
        powerHistory={powerHistory}
        autoMode={autoMode}
        onToggleAuto={() => onUpdateScenario({ control_mode: autoMode ? 'manual' : 'auto' })}
      />

      {/* 2. OCCUPANCY: mmWave vs PIR VISUAL COMPARISON */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
            Kondisi Penghuni Ruangan
          </span>
          <span className="font-mono-tech text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {sensors.mmwave_detected ? `${sensors.mmwave_distance_m.toFixed(1)} m` : 'Kosong'}
          </span>
        </div>

        <div className="grid grid-cols-3 p-1 rounded-lg gap-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          {(
            [
              { mode: 'moving', label: 'Bergerak' },
              { mode: 'static_seated', label: 'Duduk Diam' },
              { mode: 'vacant', label: 'Kosong' },
            ] as const
          ).map(({ mode, label }) => {
            const active = sensors.occupancy_mode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onSetOccupancy(mode)}
                className="py-1.5 px-2 rounded-md text-xs font-semibold cursor-pointer transition-all border-0"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  boxShadow: active ? '0 1px 4px rgba(0,0,0,0.09)' : 'none',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 mt-2.5">
          <div
            className="px-2.5 py-2 rounded-lg text-[11px]"
            style={{
              backgroundColor: sensors.mmwave_detected ? 'var(--accent-cobalt-soft)' : 'var(--bg-canvas)',
              border: `1px solid ${sensors.mmwave_detected ? 'var(--accent-cobalt)' : 'var(--border-hairline)'}`,
            }}
          >
            <div className="flex items-center gap-1 text-[10px] font-medium" style={{ color: 'var(--ink-muted)' }}>
              <Radio className="w-3 h-3" /> Radar mmWave
            </div>
            <div
              className="font-bold mt-0.5"
              style={{ color: sensors.mmwave_detected ? 'var(--accent-cobalt)' : 'var(--ink-muted)' }}
            >
              {sensors.mmwave_detected ? 'Ada Orang' : 'Kosong'}
            </div>
          </div>

          <div
            className="px-2.5 py-2 rounded-lg text-[11px]"
            style={{
              backgroundColor: sensors.pir_false_vacant ? 'var(--accent-vermilion-soft)' : 'var(--bg-canvas)',
              border: `1px solid ${sensors.pir_false_vacant ? 'var(--accent-vermilion)' : 'var(--border-hairline)'}`,
            }}
          >
            <div className="flex items-center gap-1 text-[10px] font-medium" style={{ color: 'var(--ink-muted)' }}>
              {sensors.pir_false_vacant && <AlertTriangle className="w-3 h-3" style={{ color: 'var(--accent-vermilion)' }} />}
              Sensor PIR Biasa
            </div>
            <div
              className="font-bold mt-0.5"
              style={{
                color: sensors.pir_false_vacant
                  ? 'var(--accent-vermilion)'
                  : sensors.pir_detected
                    ? 'var(--accent-emerald)'
                    : 'var(--ink-muted)',
              }}
            >
              {sensors.pir_false_vacant ? 'Gagal Deteksi!' : sensors.pir_detected ? 'Ada Orang' : 'Kosong'}
            </div>
          </div>
        </div>
      </div>

      {/* 3. RICH APPLIANCE CARDS WITH PROPORTIONAL ENERGY BAR */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
            Perangkat Ruangan
          </span>
          <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            Klik untuk ON / OFF
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {appliances.map((app) => {
            const meta = APPLIANCE_META[app.id] ?? { title: app.short_name, color: '#1E5CD7', Icon: Zap };
            const Icon = meta.Icon;
            const sharePct = app.actual_on ? Math.min(100, (app.actual_watts / totalW) * 100) : 0;
            const accentCol = app.anomaly_flagged
              ? 'var(--accent-vermilion)'
              : app.essential
                ? 'var(--accent-emerald)'
                : meta.color;

            return (
              <button
                key={app.id}
                type="button"
                onClick={() => onToggleAppliance(app.id)}
                className="w-full p-2.5 rounded-xl text-left cursor-pointer transition-all"
                style={{
                  backgroundColor: app.actual_on ? 'var(--bg-canvas)' : 'var(--bg-surface)',
                  border: `1px solid ${
                    app.anomaly_flagged
                      ? 'var(--accent-vermilion)'
                      : app.actual_on
                        ? 'var(--border-strong)'
                        : 'var(--border-hairline)'
                  }`,
                }}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: app.actual_on ? 'var(--bg-surface)' : 'var(--bg-subtle)',
                        color: app.actual_on ? accentCol : 'var(--ink-muted)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold truncate" style={{ color: 'var(--ink-primary)' }}>
                          {meta.title}
                        </span>
                        {app.essential && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                            style={{ backgroundColor: 'var(--accent-emerald-soft)', color: 'var(--accent-emerald)' }}
                          >
                            <ShieldCheck className="w-2.5 h-2.5" /> Aman
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                        {app.actual_on ? (
                          <>
                            <span className="font-mono-tech font-semibold" style={{ color: 'var(--ink-primary)' }}>
                              {app.actual_watts.toFixed(0)} W
                            </span>
                            <span>·</span>
                            <span style={{ color: app.anomaly_flagged ? 'var(--accent-vermilion)' : 'var(--accent-emerald)' }}>
                              {app.anomaly_flagged ? 'Anomali daya!' : app.predicted_on ? 'Terbaca AI' : 'Analisis...'}
                            </span>
                          </>
                        ) : (
                          <span>Mati</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch checked={app.actual_on} color={accentCol} />
                </div>

                {/* Subtle proportional wattage footprint bar */}
                {app.actual_on && (
                  <div className="mt-2 w-full h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(4, sharePct)}%`, backgroundColor: accentCol }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. FAULT / OBSTRUCTION TEST SWITCHES */}
      <div
        className="p-3.5 rounded-xl flex flex-col gap-3"
        style={{ backgroundColor: 'var(--bg-canvas)', border: '1px solid var(--border-hairline)' }}
      >
        <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--ink-muted)' }}>
          Uji Gangguan Lapangan
        </div>

        <button
          type="button"
          onClick={() => onUpdateScenario({ ir_obstructed: !sensors.ir_obstructed })}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer bg-transparent border-0 p-0"
        >
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Halangi Sinyal IR AC
            </div>
            <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
              Uji AI mendeteksi AC gagal mati &amp; retry
            </div>
          </div>
          <ToggleSwitch checked={sensors.ir_obstructed} color="var(--accent-vermilion)" />
        </button>

        <button
          type="button"
          onClick={() => onUpdateScenario({ ac_fault_injected: !sensors.ac_fault_injected })}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer bg-transparent border-0 p-0"
        >
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
              Simulasi AC Bermasalah
            </div>
            <div className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
              Lonjakan +28% daya untuk peringatan dini
            </div>
          </div>
          <ToggleSwitch checked={sensors.ac_fault_injected} color="var(--accent-vermilion)" />
        </button>
      </div>

      {/* 5. COLLAPSIBLE EVENT LOG */}
      <div className="mt-auto pt-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-medium cursor-pointer bg-transparent border-0 p-0"
          style={{ color: 'var(--ink-muted)' }}
        >
          <span>Riwayat aksi sistem ({events.length})</span>
          {showLogs ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showLogs && (
          <div className="mt-2.5 flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
            {events.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="text-[11px] leading-snug px-2.5 py-1.5 rounded-lg"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
              >
                <span className="font-mono-tech text-[10px] mr-1.5" style={{ color: 'var(--ink-muted)' }}>
                  {ev.timestamp}
                </span>
                {ev.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
