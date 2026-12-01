import React, { useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  Flame,
  Pause,
  Play,
  ShieldAlert,
  Terminal,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import type { OccupancyMode, TelemetryPacket, ThemeMode } from '../../types/telemetry';
import type { WireGroup } from './HardwareBoards3D';
import { WorkbenchScene3D, type BenchCameraPreset } from './WorkbenchScene3D';

interface HardwareWorkbenchViewProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
  onToggleAppliance: (id: string) => void;
  onSetOccupancy: (mode: OccupancyMode) => void;
  onUpdateScenario: (payload: { ir_obstructed?: boolean; ac_fault_injected?: boolean }) => void;
  onApplyPreset: (
    preset:
      | 'normal_class'
      | 'static_reading'
      | 'empty_waste_auto'
      | 'ir_blocked_test'
      | 'ac_compressor_fault'
  ) => void;
}

interface LogicSample {
  mmwave: number;
  ir: number;
  relay1: number;
  relay2: number;
}

const WIRE_INFO: Record<WireGroup, { title: string; detail: string }> = {
  all: {
    title: 'Meja Kerja Elektronika 3D Interaktif',
    detail: 'Putar & zoom makro kamera untuk melihat tiap komponen fisik. Klik sakelar beban AC, tombol radar mmWave, atau papan Penghalang IR langsung di atas meja 3D.',
  },
  pzem: {
    title: 'PZEM-004T v3 + Klem CT 100A (UART2 · GPIO16/17)',
    detail: 'Klem CT melingkari 1 kabel Fasa 220V secara non-invasif, membaca V, I, Watt, dan PF lalu mengirimnya via optocoupler ke ESP32.',
  },
  oled: {
    title: 'OLED 0,96" SSD1306 Kuning-Biru (I2C · GPIO21/22)',
    detail: 'Terhubung via bus I2C 0x3C. Layar piksel menyala langsung menampilkan Watt, PF, status radar mmWave, dan hasil verifikasi IR lokal.',
  },
  mmwave: {
    title: 'HLK-LD2410B 24GHz Radar mmWave (UART1 · GPIO25/26/27)',
    detail: 'Antena mikrostrip emas 2×4 memancarkan gelombang FMCW 24GHz untuk mendeteksi orang duduk diam (napas & mikro-gerak).',
  },
  ir: {
    title: 'Mini Breadboard · Driver IR 38kHz (GPIO14 → 2N2222A)',
    detail: 'Resistor 1kΩ (Coklat-Hitam-Merah) menggerakkan transistor TO-92 2N2222A + resistor 33Ω untuk memancarkan pulsa LED IR 940nm jarak 6–8 meter.',
  },
  relay: {
    title: 'Relay Optocoupler 2-Ch Songle (GPIO32/33 · Active-LOW)',
    detail: 'Dua kubus relay Songle biru 10A 250VAC dengan isolasi optik PC817 dan jumper kuning JD-VCC. Jalur Kulkas tetap bypass aman.',
  },
};

export const HardwareWorkbenchView: React.FC<HardwareWorkbenchViewProps> = ({
  telemetry,
  theme,
  onToggleAppliance,
  onSetOccupancy,
  onUpdateScenario,
  onApplyPreset,
}) => {
  const [focusGroup, setFocusGroup] = useState<WireGroup>('all');
  const [cameraPreset, setCameraPreset] = useState<BenchCameraPreset>('overview');
  const [paused, setPaused] = useState(false);
  const [logicHistory, setLogicHistory] = useState<LogicSample[]>(() =>
    Array.from({ length: 42 }, () => ({ mmwave: 1, ir: 0, relay1: 1, relay2: 1 }))
  );
  const [serialLines, setSerialLines] = useState<string[]>([
    '[BOOT] NiloGuard ESP32-WROOM-32 v1.0 · 240MHz Dual-Core',
    '[I2C ] OLED SSD1306 detected at 0x3C · ADS1115 at 0x48',
    '[UART] PZEM-004T v3 @ 9600bps · HLK-LD2410B @ 256000bps',
  ]);

  const { electrical, sensors, closed_loop } = telemetry;

  useEffect(() => {
    if (paused) return;
    setLogicHistory((prev) => {
      const next: LogicSample = {
        mmwave: sensors.mmwave_detected ? 1 : 0,
        ir:
          sensors.ir_tx_active ||
          closed_loop.fsm_state === 'ACTUATING_IR' ||
          closed_loop.fsm_state === 'IR_RETRY'
            ? 1
            : 0,
        relay1: sensors.relay_1_closed ? 1 : 0,
        relay2: sensors.relay_2_closed ? 1 : 0,
      };
      return [...prev.slice(1), next];
    });

    const irTag = sensors.ir_tx_active ? 'TX_38KHZ!' : sensors.ir_obstructed ? 'BLOCKED' : 'IDLE';
    const line =
      `[${telemetry.timestamp.slice(0, 8)}] P=${electrical.p_watts.toFixed(0)}W PF=${electrical.power_factor.toFixed(2)} ` +
      `mmW=${sensors.mmwave_detected ? `${sensors.mmwave_distance_m.toFixed(1)}m` : 'VAC'} ` +
      `RLY=${sensors.relay_1_closed ? '1' : '0'}${sensors.relay_2_closed ? '1' : '0'} IR=${irTag} FSM=${closed_loop.fsm_state}`;

    setSerialLines((prev) => [line, ...prev].slice(0, 22));
  }, [
    telemetry.tick,
    paused,
    telemetry.timestamp,
    electrical.p_watts,
    electrical.power_factor,
    sensors.mmwave_detected,
    sensors.mmwave_distance_m,
    sensors.relay_1_closed,
    sensors.relay_2_closed,
    sensors.ir_tx_active,
    sensors.ir_obstructed,
    closed_loop.fsm_state,
  ]);

  const irFiring =
    sensors.ir_tx_active ||
    closed_loop.fsm_state === 'ACTUATING_IR' ||
    closed_loop.fsm_state === 'IR_RETRY';

  const handleSelectGroup = (g: WireGroup) => {
    setFocusGroup(g);
    if (g === 'oled') setCameraPreset('esp_oled');
    else if (g === 'pzem') setCameraPreset('pzem_loads');
    else if (g === 'mmwave' || g === 'ir') setCameraPreset('radar_ir');
    else if (g === 'relay') setCameraPreset('relay_mod');
    else setCameraPreset('overview');
  };

  const buildDigitalTrace = (getter: (s: LogicSample) => number, baseY: number, amp: number) => {
    const stepX = 310 / (logicHistory.length - 1);
    let d = '';
    logicHistory.forEach((sample, idx) => {
      const x = idx * stepX;
      const y = getter(sample) ? baseY - amp : baseY;
      if (idx === 0) {
        d += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        const prevY = getter(logicHistory[idx - 1]) ? baseY - amp : baseY;
        if (prevY !== y) {
          d += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
        } else {
          d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
      }
    });
    return d;
  };

  const info = WIRE_INFO[focusGroup];

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-[1fr_360px] min-h-0">
      {/* LEFT: 3D PHOTOREALISTIC MAKER WORKBENCH */}
      <div className="h-full min-h-0 flex flex-col">
        {/* Docked Top Toolbar: Wire Highlighting & Macro Camera Zoom */}
        <div
          className="shrink-0 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] font-bold mr-1" style={{ color: 'var(--ink-muted)' }}>
              Sorot Kabel:
            </span>
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'pzem', label: 'PZEM + CT' },
                { id: 'oled', label: 'OLED I2C' },
                { id: 'mmwave', label: 'Radar 24GHz' },
                { id: 'ir', label: 'Breadboard IR' },
                { id: 'relay', label: 'Relay Songle' },
              ] as Array<{ id: WireGroup; label: string }>
            ).map((btn) => {
              const active = focusGroup === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => handleSelectGroup(btn.id)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border-0 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                    color: active ? 'var(--bg-surface)' : 'var(--ink-secondary)',
                  }}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <Camera className="w-3.5 h-3.5 ml-1.5 mr-0.5" style={{ color: 'var(--ink-muted)' }} />
            {(
              [
                { id: 'overview', label: 'Meja Penuh' },
                { id: 'esp_oled', label: 'ESP32/OLED' },
                { id: 'pzem_loads', label: 'PZEM/Beban' },
                { id: 'radar_ir', label: 'Radar/IR' },
                { id: 'relay_mod', label: 'Relay' },
              ] as Array<{ id: BenchCameraPreset; label: string }>
            ).map((cam) => {
              const active = cameraPreset === cam.id;
              return (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCameraPreset(cam.id)}
                  className="px-2 py-1 rounded-md text-[10.5px] font-semibold cursor-pointer border-0 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  }}
                >
                  {cam.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 100% UNOBSTRUCTED 3D PHOTOREALISTIC HARDWARE BENCH */}
        <div className="relative flex-1 min-h-[420px]">
          <WorkbenchScene3D
            telemetry={telemetry}
            theme={theme}
            focusGroup={focusGroup}
            cameraPreset={cameraPreset}
            onSelectGroup={handleSelectGroup}
            onToggleAppliance={onToggleAppliance}
            onSetOccupancy={onSetOccupancy}
            onToggleIrBlock={() => onUpdateScenario({ ir_obstructed: !sensors.ir_obstructed })}
          />
        </div>

        {/* Docked Bottom Scenario Bar */}
        <div
          className="shrink-0 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'normal_class', label: 'Kelas Normal', Icon: Users },
                { id: 'static_reading', label: 'Duduk Diam', Icon: UserCheck },
                { id: 'empty_waste_auto', label: 'Ruang Kosong', Icon: UserMinus },
                { id: 'ir_blocked_test', label: 'Uji IR Terhalang', Icon: ShieldAlert },
                { id: 'ac_compressor_fault', label: 'Uji AC Overload', Icon: Flame },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onApplyPreset(id)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border-0"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            style={{
              backgroundColor: paused ? 'var(--accent-amber-soft)' : 'var(--bg-subtle)',
              color: paused ? 'var(--accent-amber)' : 'var(--ink-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            {paused ? 'Lanjut Log' : 'Pause Log'}
          </button>
        </div>
      </div>

      {/* RIGHT SIDEBAR: WIRE EXPLAINER + 4-CHANNEL LIVE LOGIC ANALYZER + SERIAL MONITOR */}
      <aside
        className="h-full overflow-y-auto flex flex-col gap-4 p-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderLeft: '1px solid var(--border-hairline)',
        }}
      >
        <div
          className="p-3.5 rounded-xl"
          style={{ backgroundColor: 'var(--bg-canvas)', border: '1px solid var(--border-hairline)' }}
        >
          <div className="text-[10.5px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--accent-cobalt)' }}>
            Inspektor Hardware 3D
          </div>
          <div className="text-xs font-bold mb-1" style={{ color: 'var(--ink-primary)' }}>
            {info.title}
          </div>
          <p className="text-[11.5px] m-0 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {info.detail}
          </p>
        </div>

        {/* LIVE 4-CHANNEL DIGITAL LOGIC ANALYZER */}
        <div
          className="p-3.5 rounded-xl"
          style={{ backgroundColor: '#12161D', border: '1px solid #262E3B', color: '#E2E8F0' }}
        >
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" style={{ color: '#38BDF8' }} /> Logic Analyzer 4-Channel
            </span>
            <span className="font-mono-tech text-[10px]" style={{ color: '#94A3B8' }}>
              LIVE GPIO
            </span>
          </div>

          <div className="space-y-2.5">
            {[
              { name: 'GPIO27 · mmWave', col: '#38BDF8', get: (s: LogicSample) => s.mmwave, val: sensors.mmwave_detected ? 'HIGH' : 'LOW' },
              { name: 'GPIO14 · IR 38kHz', col: '#F87171', get: (s: LogicSample) => s.ir, val: irFiring ? 'PULSE!' : 'IDLE' },
              { name: 'GPIO32 · Relay Z1', col: '#4ADE80', get: (s: LogicSample) => s.relay1, val: sensors.relay_1_closed ? 'CLOSED' : 'OPEN' },
              { name: 'GPIO33 · Relay Z2', col: '#FACC15', get: (s: LogicSample) => s.relay2, val: sensors.relay_2_closed ? 'CLOSED' : 'OPEN' },
            ].map((ch) => (
              <div key={ch.name}>
                <div className="flex justify-between font-mono-tech text-[10px] mb-1">
                  <span style={{ color: ch.col }}>{ch.name}</span>
                  <span style={{ color: '#CBD5E1' }}>{ch.val}</span>
                </div>
                <div className="w-full h-7 rounded bg-[#0A0E14] px-1">
                  <svg viewBox="0 0 310 26" preserveAspectRatio="none" className="w-full h-full block">
                    <line x1="0" y1="22" x2="310" y2="22" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    <path d={buildDigitalTrace(ch.get, 22, 16)} fill="none" stroke={ch.col} strokeWidth="2" />
                  </svg>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* LIVE ESP32 SERIAL MONITOR (115200 BAUD) */}
        <div
          className="flex-1 min-h-[200px] p-3.5 rounded-xl flex flex-col"
          style={{ backgroundColor: '#12161D', border: '1px solid #262E3B', color: '#E2E8F0' }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" style={{ color: '#4ADE80' }} /> ESP32 Serial Monitor
            </span>
            <span className="font-mono-tech text-[10px]" style={{ color: '#94A3B8' }}>
              115200 baud
            </span>
          </div>
          <div className="flex-1 overflow-y-auto font-mono-tech text-[10px] leading-relaxed space-y-1 pr-1">
            {serialLines.map((ln, idx) => (
              <div
                key={idx}
                style={{
                  color:
                    ln.includes('BLOCKED') || ln.includes('RETRY') || ln.includes('ESCALATED')
                      ? '#FCA5A5'
                      : ln.includes('SAVED') || ln.includes('BOOT')
                        ? '#86EFAC'
                        : '#CBD5E1',
                }}
              >
                {ln}
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};
