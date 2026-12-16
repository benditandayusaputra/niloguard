import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChartColumn,
  Box,
  CheckCircle2,
  CircuitBoard,
  Clock,
  Cpu,
  Flame,
  Moon,
  Radio,
  ScrollText,
  ShieldAlert,
  Sun,
  UserCheck,
  UserMinus,
  Users,
  Waves,
  Wifi,
} from 'lucide-react';
import { useSimulation } from './hooks/useSimulation';
import { useDevice } from './hooks/useDevice';
import { useNotices } from './hooks/useNotices';
import type { CameraPreset, StudioTab, TelemetryPacket, ThemeMode } from './types/telemetry';
import { RoomScene } from './components/twin3d/RoomScene';
import { ControlDock } from './components/controls/ControlDock';
import { DeviceView } from './components/device/DeviceView';
import { NoticeToasts } from './components/device/NoticeToasts';
import { UsageView } from './components/usage/UsageView';
import { LogView } from './components/log/LogView';
import { NotifyDialog } from './components/access/NotifyDialog';
import { PinDialog } from './components/access/PinDialog';
import { HardwareWorkbenchView } from './components/workbench/HardwareWorkbenchView';
import { NilmLabView } from './components/nilm/NilmLabView';
import { InteractiveSchematicView } from './components/circuit/InteractiveSchematicView';
import { ResearchBenchmarkView } from './components/benchmarks/ResearchBenchmarkView';

type DemoPresetId =
  | 'normal_class'
  | 'static_reading'
  | 'empty_waste_auto'
  | 'ir_blocked_test'
  | 'ac_compressor_fault';

function getLiveStory(t: TelemetryPacket): {
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
  headline: string;
  detail: string;
  activeStage: 1 | 2 | 3 | 4;
  progress?: number;
} {
  const { sensors, closed_loop, anomaly } = t;

  if (anomaly.detected) {
    return {
      tone: 'danger',
      headline: `Anomali terdeteksi pada AC Split (+${Math.round(anomaly.residual_watts)} W di atas normal)`,
      detail: 'AI mendeteksi lonjakan arus & distorsi harmonik — indikasi filter kotor atau kompresor bermasalah.',
      activeStage: 4,
    };
  }
  if (closed_loop.fsm_state === 'ESCALATED_BLOCKED') {
    return {
      tone: 'danger',
      headline: 'Sinyal IR terhalang — AI mendeteksi AC masih menyala!',
      detail: 'Setelah 2× kirim ulang tanpa penurunan daya, sistem mengirim peringatan ke pengelola gedung.',
      activeStage: 4,
    };
  }
  if (closed_loop.fsm_state === 'IR_RETRY') {
    return {
      tone: 'danger',
      headline: `AC belum mati — AI mengirim ulang sinyal IR (${closed_loop.ir_retry_count}/${closed_loop.ir_max_retries})`,
      detail: 'Sensor listrik tidak melihat penurunan 750 W, sehingga sistem otomatis mencoba ulang.',
      activeStage: 4,
      progress: closed_loop.verification_progress,
    };
  }
  if (closed_loop.fsm_state === 'VERIFYING_IR_DROP' || closed_loop.fsm_state === 'ACTUATING_IR') {
    return {
      tone: 'warning',
      headline: 'Sinyal IR dikirim ke AC — AI memverifikasi penurunan daya...',
      detail: 'Menunggu konfirmasi penurunan ~750 W di kabel utama (verifikasi closed-loop).',
      activeStage: 3,
      progress: closed_loop.verification_progress,
    };
  }
  if (closed_loop.fsm_state === 'GRACE_COUNTDOWN') {
    const left = Math.max(0, sensors.grace_period_seconds - sensors.vacant_seconds);
    return {
      tone: 'warning',
      headline: `Ruangan kosong — penghematan otomatis dimulai dalam ${left.toFixed(0)} detik`,
      detail: 'Lampu & AC akan dimatikan otomatis, sementara Kulkas Lab tetap terlindungi.',
      activeStage: 2,
      progress: Math.min(1, sensors.vacant_seconds / Math.max(1, sensors.grace_period_seconds)),
    };
  }
  if (closed_loop.fsm_state === 'VERIFIED_SAVED') {
    return {
      tone: 'success',
      headline: 'Penghematan terverifikasi — AC & lampu dimatikan otomatis',
      detail: 'Daya turun sesuai target dan Kulkas Lab tetap menyala aman tanpa ikut terputus.',
      activeStage: 4,
    };
  }
  if (sensors.pir_false_vacant) {
    return {
      tone: 'info',
      headline: 'Orang sedang duduk diam — Radar mmWave tetap mendeteksi',
      detail: 'Sensor gerak PIR biasa gagal membaca orang diam, tetapi NiloGuard menjaga AC & lampu tetap menyala.',
      activeStage: 2,
    };
  }
  if (sensors.occupancy_mode === 'vacant') {
    return {
      tone: 'success',
      headline: 'Ruangan kosong — hanya beban esensial (Kulkas) yang menyala',
      detail: 'Tidak ada pemborosan listrik terdeteksi di kabel utama.',
      activeStage: 4,
    };
  }

  return {
    tone: 'neutral',
    headline: 'Ruangan terisi — seluruh perangkat berjalan normal',
    detail: 'Klik perangkat di ruangan 3D atau pilih skenario di bawah untuk melihat cara kerja sistem.',
    activeStage: 1,
  };
}

const TAB_IDS: StudioTab[] = ['twin3d', 'device', 'usage', 'log', 'workbench', 'nilm', 'circuit', 'benchmarks'];

// Tab disimpan di alamat (mis. /#device) supaya tetap sama setelah halaman di-refresh.
function tabFromHash(): StudioTab {
  const id = window.location.hash.slice(1);
  // Di HP langsung ke alat asli, karena simulasi 3D butuh layar lebar.
  return TAB_IDS.find((t) => t === id) ?? (window.innerWidth < 768 ? 'device' : 'twin3d');
}

export function App() {
  const {
    telemetry,
    powerHistory,
    benchmarks,
    loadingBenchmarks,
    toggleAppliance,
    setOccupancy,
    updateScenario,
    applyPreset,
    startCalibration,
    runBenchmarks,
  } = useSimulation();
  const device = useDevice();
  const notices = useNotices(device.snapshot);

  const [tab, setTab] = useState<StudioTab>(tabFromHash);
  const [theme, setTheme] = useState<ThemeMode>('daylight');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [activePreset, setActivePreset] = useState<DemoPresetId>('normal_class');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme === 'slate' ? 'slate' : 'daylight');
  }, [theme]);

  useEffect(() => {
    const syncTab = () => setTab(tabFromHash());
    window.addEventListener('hashchange', syncTab);
    return () => window.removeEventListener('hashchange', syncTab);
  }, []);

  useEffect(() => {
    // Di HP baris tab bisa digeser, jadi tab yang aktif dibuat selalu terlihat.
    document.querySelector('nav [aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab]);

  const handlePreset = (preset: DemoPresetId) => {
    setActivePreset(preset);
    applyPreset(preset);
    if (preset === 'ir_blocked_test') setCameraPreset('ac_ir_loop');
    else if (preset === 'static_reading') setCameraPreset('mmwave_zone');
    else setCameraPreset('isometric');
  };

  const tabs: Array<{ id: StudioTab; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'twin3d', label: 'Simulasi 3D', Icon: Box },
    { id: 'device', label: 'Alat Real', Icon: Wifi },
    { id: 'usage', label: 'Pemakaian', Icon: ChartColumn },
    { id: 'log', label: 'Log', Icon: ScrollText },
    { id: 'workbench', label: 'Enclosure & ESP32', Icon: CircuitBoard },
    { id: 'nilm', label: 'Cara Kerja AI', Icon: Waves },
    { id: 'circuit', label: 'Skematik CAD', Icon: Cpu },
    { id: 'benchmarks', label: 'Hasil Uji', Icon: BarChart3 },
  ];

  const scenarioButtons: Array<{
    id: DemoPresetId;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'normal_class', label: 'Kelas Normal', Icon: Users },
    { id: 'static_reading', label: 'Duduk Diam', Icon: UserCheck },
    { id: 'empty_waste_auto', label: 'Ruang Kosong', Icon: UserMinus },
    { id: 'ir_blocked_test', label: 'IR Terhalang', Icon: ShieldAlert },
    { id: 'ac_compressor_fault', label: 'AC Bermasalah', Icon: Flame },
  ];

  const cameraButtons: Array<{ id: CameraPreset; label: string }> = [
    { id: 'isometric', label: 'Ruangan' },
    { id: 'mcb_node', label: 'Panel MCB' },
    { id: 'ac_ir_loop', label: 'AC & IR' },
    { id: 'mmwave_zone', label: 'Radar' },
  ];

  const story = telemetry ? getLiveStory(telemetry) : null;
  const storyAccent =
    story?.tone === 'danger'
      ? 'var(--accent-vermilion)'
      : story?.tone === 'warning'
        ? 'var(--accent-amber)'
        : story?.tone === 'success'
          ? 'var(--accent-emerald)'
          : story?.tone === 'info'
            ? 'var(--accent-cobalt)'
            : 'var(--ink-primary)';

  const pipelineSteps = telemetry
    ? [
        {
          n: 1,
          title: '1. Sensor Listrik',
          val: `${telemetry.electrical.p_watts.toFixed(0)} W`,
        },
        {
          n: 2,
          title: '2. Radar mmWave',
          val: telemetry.sensors.mmwave_detected ? 'Ada Orang' : 'Kosong',
        },
        {
          n: 3,
          title: '3. Kendali IR/Relay',
          val:
            telemetry.closed_loop.fsm_state === 'VERIFYING_IR_DROP' || telemetry.closed_loop.fsm_state === 'IR_RETRY'
              ? 'Kirim IR'
              : !telemetry.sensors.relay_1_closed
                ? 'Hemat Aktif'
                : 'Siaga',
        },
        {
          n: 4,
          title: '4. Verifikasi AI',
          val: telemetry.anomaly.detected
            ? 'Anomali!'
            : telemetry.closed_loop.fsm_state === 'ESCALATED_BLOCKED'
              ? 'IR Terhalang'
              : telemetry.closed_loop.fsm_state === 'VERIFIED_SAVED'
                ? 'Terverifikasi'
                : 'Normal',
        },
      ]
    : [];

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      {/* FLAGSHIP 58px HEADER */}
      <header
        className="lg:h-[58px] shrink-0 px-4 lg:px-5 pt-2.5 lg:pt-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-4 gap-y-2"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--ink-primary)', color: 'var(--bg-surface)' }}
          >
            <Activity className="w-4 h-4" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-tight" style={{ color: 'var(--ink-primary)' }}>
              NiloGuard AIoT
            </div>
            <div className="text-[10.5px] hidden md:block lg:hidden xl:block whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
              Smart Building Digital Twin · BRC 2026
            </div>
          </div>
        </div>

        {/* Clean Segmented Tabs with Icons */}
        <nav
          aria-label="Halaman"
          className="order-last lg:order-none w-[calc(100%+2rem)] lg:w-auto -mx-4 lg:mx-0 px-4 lg:px-1 flex items-center py-1 lg:rounded-xl gap-0.5 overflow-x-auto no-scrollbar"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {tabs.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  window.location.hash = id;
                }}
                aria-current={active ? 'page' : undefined}
                className="shrink-0 whitespace-nowrap px-3 py-2 lg:py-1.5 rounded-lg text-[13px] lg:text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all border-0"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  boxShadow: active ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
                {id === 'device' && (
                  <span
                    role="img"
                    aria-label={device.online ? 'ESP32 tersambung' : 'ESP32 belum tersambung'}
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: device.online ? 'var(--accent-emerald)' : 'var(--border-strong)' }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Live Watt Pill + Theme Toggle */}
        <div className="flex items-center gap-2.5">
          {telemetry && tab !== 'device' && tab !== 'usage' && tab !== 'log' && (
            <div
              title="Daya simulasi"
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg font-mono-tech text-xs font-bold"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: telemetry.anomaly.detected ? 'var(--accent-vermilion)' : 'var(--accent-emerald)',
                }}
              />
              <span>{telemetry.electrical.p_watts.toFixed(0)} W</span>
            </div>
          )}
          <NotifyDialog />
          <button
            type="button"
            aria-label={theme === 'daylight' ? 'Ganti ke mode gelap' : 'Ganti ke mode terang'}
            onClick={() => setTheme((prev) => (prev === 'daylight' ? 'slate' : 'daylight'))}
            title="Ganti Mode Terang / Proyektor Gelap"
            className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--ink-secondary)',
            }}
          >
            {theme === 'daylight' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <main className="flex-1 min-h-0 relative">
        {tab === 'device' ? (
          <DeviceView snapshot={device.snapshot} backend={device.backend} theme={theme} />
        ) : tab === 'usage' ? (
          <UsageView simulatedMeter={device.snapshot?.data?.meter_source !== 'pzem'} />
        ) : tab === 'log' ? (
          <LogView />
        ) : !telemetry ? (
          <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
            Menghubungkan ke mesin simulasi NiloGuard...
          </div>
        ) : tab === 'twin3d' ? (
          <div className="h-full grid grid-cols-1 lg:grid-cols-[1fr_356px]">
            {/* LEFT COLUMN: DOCKED TOP STRIP + 100% UNOBSTRUCTED 3D CANVAS + DOCKED BOTTOM BAR */}
            <div className="h-full min-h-0 flex flex-col">
              {/* DOCKED STATUS & 4-STEP PIPELINE BAR (OUTSIDE 3D — ZERO OVERLAP!) */}
              {story && (
                <div
                  className="shrink-0 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 relative"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderBottom: '1px solid var(--border-hairline)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="shrink-0" style={{ color: storyAccent }}>
                      {story.tone === 'danger' ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : story.tone === 'success' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : story.tone === 'warning' ? (
                        <Clock className="w-4 h-4" />
                      ) : (
                        <Radio className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold leading-tight truncate" style={{ color: 'var(--ink-primary)' }}>
                        {story.headline}
                      </div>
                      <div className="text-[11px] leading-tight truncate mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                        {story.detail}
                      </div>
                    </div>
                  </div>

                  {/* Compact 4-Step Live Pipeline Chips */}
                  <div className="hidden xl:flex items-center gap-1.5 shrink-0">
                    {pipelineSteps.map((st) => {
                      const isActive = st.n === story.activeStage;
                      return (
                        <div
                          key={st.n}
                          className="px-2.5 py-1 rounded-lg transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--bg-subtle)' : 'var(--bg-canvas)',
                            border: `1px solid ${isActive ? storyAccent : 'var(--border-hairline)'}`,
                          }}
                        >
                          <div className="text-[9px] font-medium leading-none" style={{ color: 'var(--ink-muted)' }}>
                            {st.title}
                          </div>
                          <div
                            className="font-mono-tech text-[10.5px] font-bold leading-tight mt-0.5"
                            style={{ color: isActive ? storyAccent : 'var(--ink-primary)' }}
                          >
                            {st.val}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Subtle Bottom Progress Hairline when Countdown / Verification Active */}
                  {story.progress !== undefined && (
                    <div
                      className="absolute bottom-0 left-0 right-0 h-[3px]"
                      style={{ backgroundColor: 'var(--bg-inset)' }}
                    >
                      <div
                        className="h-full transition-all duration-200"
                        style={{ width: `${Math.round(story.progress * 100)}%`, backgroundColor: storyAccent }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 100% CLEAN, WIDE-OPEN 3D ARCHITECTURAL VIEWPORT */}
              <div className="relative flex-1 min-h-[380px]">
                <RoomScene
                  telemetry={telemetry}
                  theme={theme}
                  cameraPreset={cameraPreset}
                  showLabels={true}
                  onToggleAppliance={toggleAppliance}
                />
              </div>

              {/* DOCKED BOTTOM SCENARIO & CAMERA BAR (OUTSIDE 3D — ZERO OVERLAP!) */}
              <div
                className="shrink-0 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderTop: '1px solid var(--border-hairline)',
                }}
              >
                <div className="flex flex-wrap items-center gap-1">
                  {scenarioButtons.map(({ id, label, Icon }) => {
                    const active = activePreset === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handlePreset(id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border-0 transition-all whitespace-nowrap"
                        style={{
                          backgroundColor: active ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                          color: active ? 'var(--bg-surface)' : 'var(--ink-secondary)',
                        }}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="flex items-center p-0.5 rounded-lg gap-0.5"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {cameraButtons.map((btn) => {
                    const active = cameraPreset === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => setCameraPreset(btn.id)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border-0 transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                          boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                        }}
                      >
                        {btn.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RIGHT INSTRUMENT & CONTROL DOCK */}
            <ControlDock
              telemetry={telemetry}
              powerHistory={powerHistory}
              onToggleAppliance={toggleAppliance}
              onSetOccupancy={setOccupancy}
              onUpdateScenario={updateScenario}
            />
          </div>
        ) : tab === 'workbench' ? (
          <HardwareWorkbenchView
            telemetry={telemetry}
            theme={theme}
            onToggleAppliance={toggleAppliance}
            onSetOccupancy={setOccupancy}
            onUpdateScenario={updateScenario}
            onApplyPreset={applyPreset}
          />
        ) : tab === 'nilm' ? (
          <NilmLabView
            telemetry={telemetry}
            theme={theme}
            onStartCalibration={startCalibration}
          />
        ) : tab === 'circuit' ? (
          <InteractiveSchematicView telemetry={telemetry} theme={theme} />
        ) : (
          <ResearchBenchmarkView
            benchmarks={benchmarks}
            loading={loadingBenchmarks}
            theme={theme}
            onRunBenchmarks={runBenchmarks}
          />
        )}
      </main>
      <PinDialog />
      <NoticeToasts notices={notices.shown} onClose={notices.dismiss} />
    </div>
  );
}

export default App;
