import React, { useMemo, useState } from 'react';
import { Fan, Lightbulb, LightbulbOff, Radio, ServerOff, Timer, User, UserX, WifiOff } from 'lucide-react';
import type { BackendStatus, DeviceData, DeviceEvent, DeviceSnapshot } from '../../hooks/useDevice';
import { AiPanel } from './AiPanel';
import { LayerHeader, LayerTag } from './LayerTag';
import type { Layer } from './LayerTag';
import type { CameraPreset, ThemeMode } from '../../types/telemetry';
import { RoomScene } from '../twin3d/RoomScene';
import { toSceneTelemetry } from './deviceScene';

interface DeviceViewProps {
  snapshot: DeviceSnapshot | null;
  backend: BackendStatus;
  theme: ThemeMode;
}

const CAMERAS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'isometric', label: 'Ruangan' },
  { id: 'mmwave_zone', label: 'Sensor' },
  { id: 'ac_ir_loop', label: 'AC & IR' },
  { id: 'mcb_node', label: 'Panel' },
];

const noop = () => {};

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE_COLOR: Record<Tone, string> = {
  neutral: 'var(--ink-muted)',
  info: 'var(--accent-cobalt)',
  success: 'var(--accent-emerald)',
  warning: 'var(--accent-amber)',
  danger: 'var(--accent-vermilion)',
};

const TONE_SOFT: Record<Tone, string> = {
  neutral: 'var(--bg-subtle)',
  info: 'var(--accent-cobalt-soft)',
  success: 'var(--accent-emerald-soft)',
  warning: 'var(--accent-amber-soft)',
  danger: 'var(--accent-vermilion-soft)',
};

const FLOW: Array<{ id: string; label: string; layer: Layer }> = [
  { id: 'PANTAU', label: 'Pantau orang', layer: 'IoT' },
  { id: 'TENGGANG', label: 'Hitung mundur', layer: 'IoT' },
  { id: 'LEPAS ZONA', label: 'Matikan lampu', layer: 'IoT' },
  { id: 'CEK IR', label: 'Cek AC mati', layer: 'AI' },
  { id: 'HEMAT', label: 'Hemat', layer: 'IoT' },
];

const FSM_TEXT: Record<string, { title: string; detail: string; tone: Tone }> = {
  PANTAU: { title: 'Memantau ruangan', detail: 'Semua zona menyala normal.', tone: 'info' },
  TENGGANG: { title: 'Ruangan kosong, hitung mundur', detail: 'Zona dimatikan kalau tetap tidak ada orang.', tone: 'warning' },
  'LEPAS ZONA': { title: 'Mematikan zona', detail: 'Relay baru saja melepas lampu dan utilitas.', tone: 'warning' },
  'CEK IR': { title: 'Mengirim kode AC OFF', detail: 'AI mengecek dari daya total apakah AC benar mati.', tone: 'warning' },
  HEMAT: { title: 'Mode hemat aktif', detail: 'Zona mati sampai ada orang lagi.', tone: 'success' },
  'IR GAGAL': { title: 'AC tidak merespons', detail: 'Kode OFF belum tersimpan atau sinyal IR terhalang.', tone: 'danger' },
};

function presenceInfo(d: DeviceData): { value: string; detail: string; tone: Tone; Icon: typeof User } {
  const cm = d.distance_cm ?? 0;
  const distance = cm === 0 ? '' : cm < 100 ? `, sekitar ${cm} cm` : `, sekitar ${(cm / 100).toFixed(1).replace('.', ',')} m`;
  const sensor = d.presence_sensor === 'pir' ? 'Sensor PIR' : `Sensor radar${distance}`;
  if (d.radar_ok === false) {
    return { value: 'Radar terputus', detail: 'Cek kabel TX, RX, dan 5V radar. Lampu dibiarkan menyala', tone: 'danger', Icon: UserX };
  }
  if (d.pir_ready === false) {
    return { value: 'Pemanasan', detail: `${sensor} belum siap, sekitar 30 detik setelah menyala`, tone: 'warning', Icon: Timer };
  }
  if (d.occupancy_mode === 'moving') return { value: 'Ada gerakan', detail: sensor, tone: 'success', Icon: User };
  if (d.occupancy_mode === 'static_seated') return { value: 'Duduk diam', detail: sensor, tone: 'success', Icon: User };
  if (d.occupancy_mode === 'vacant') return { value: d.presence_sensor === 'pir' ? 'Tidak ada gerakan' : 'Kosong', detail: sensor, tone: 'neutral', Icon: UserX };
  return { value: 'Tidak ada data', detail: sensor, tone: 'neutral', Icon: UserX };
}

function formatUptime(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} jam ${m} mnt`;
  return m > 0 ? `${m} mnt ${s % 60} dtk` : `${s} dtk`;
}

function formatAge(s: number): string {
  return s < 60 ? `${Math.round(s)} detik lalu` : `${Math.floor(s / 60)} menit lalu`;
}

function signalText(rssi: number): string {
  if (rssi >= -60) return 'kuat';
  return rssi >= -75 ? 'cukup' : 'lemah';
}

const Notice: React.FC<{ Icon: typeof WifiOff; title: string; children: React.ReactNode }> = ({ Icon, title, children }) => (
  <div className="h-full overflow-y-auto p-5 flex items-center justify-center">
    <div className="panel-card p-7 w-full max-w-xl">
      <div
        className="w-11 h-11 rounded-xl flex items-center justify-center mb-4"
        style={{ backgroundColor: 'var(--accent-vermilion-soft)', color: 'var(--accent-vermilion)' }}
      >
        <Icon className="w-5 h-5" />
      </div>
      <h2 className="text-lg font-bold m-0" style={{ color: 'var(--ink-primary)' }}>
        {title}
      </h2>
      <div className="text-sm leading-relaxed mt-2" style={{ color: 'var(--ink-secondary)' }}>
        {children}
      </div>
    </div>
  </div>
);

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code
    className="font-mono-tech text-xs block mt-1.5 px-3 py-2 rounded-lg break-all select-all"
    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)' }}
  >
    {children}
  </code>
);

const ConnectSteps: React.FC<{ url: string; isPublic?: boolean }> = ({ url, isPublic }) =>
  isPublic ? (
    <ol className="list-decimal pl-5 mt-3 mb-0 space-y-2.5">
      <li>ESP32 menyala dan kabel dayanya terpasang.</li>
      <li>
        OLED menampilkan <b>Web ok</b>. Kalau <b>WiFi --</b>, dekatkan ke WiFi 2,4 GHz yang ada di setelannya.
      </li>
      <li>WiFi itu punya internet.</li>
    </ol>
  ) : (
  <ol className="list-decimal pl-5 mt-3 mb-0 space-y-2.5">
    <li>
      ESP32 menyala dan OLED menampilkan <b>WiFi ok</b>.
    </li>
    <li>
      ESP32 dan laptop ada di WiFi yang sama, dan WiFi-nya <b>2,4 GHz</b>.
    </li>
    <li>
      <span>LAPTOP_HOST di kode ESP32 berisi nama laptop ini, atau BACKEND_URL sama dengan:</span>
      <Code>{url}</Code>
    </li>
    <li>
      Backend dijalankan dengan <b>--host 0.0.0.0</b>.
    </li>
  </ol>
  );

const StatCard: React.FC<{
  label: string;
  value: string;
  detail: string;
  tone: Tone;
  Icon: React.ComponentType<{ className?: string }>;
}> = ({ label, value, detail, tone, Icon }) => (
  <div className="panel-card p-3 flex items-start gap-3">
    <div
      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
      style={{ backgroundColor: TONE_SOFT[tone], color: TONE_COLOR[tone] }}
    >
      <Icon className="w-5 h-5" />
    </div>
    <div className="min-w-0">
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        {label}
      </div>
      <div className="text-base font-bold leading-tight mt-0.5" style={{ color: 'var(--ink-primary)' }}>
        {value}
      </div>
      <div className="text-xs leading-snug mt-1" style={{ color: 'var(--ink-secondary)' }}>
        {detail}
      </div>
    </div>
  </div>
);

/** Status alat dan tahapannya, menempel di atas ruangan 3D. */
const StatusStrip: React.FC<{ d: DeviceData }> = ({ d }) => {
  const state = d.fsm_state ?? '';
  const info = FSM_TEXT[state] ?? { title: state || 'Status belum dikirim', detail: '', tone: 'neutral' as Tone };
  const failed = state === 'IR GAGAL';
  const detail = failed && d.ir_learned === false ? 'Kode OFF remote AC belum tersimpan di alat.' : info.detail;
  const current = failed ? 3 : FLOW.findIndex((f) => f.id === state);
  const counting = state === 'TENGGANG' && d.grace_left_ms !== null;

  return (
    <section
      className="shrink-0 px-4 py-3"
      style={{ backgroundColor: 'var(--bg-surface)', borderBottom: '1px solid var(--border-hairline)' }}
    >
      <div className="flex items-center justify-between gap-4 min-h-10">
        <div className="min-w-0">
          <h2 className="text-base font-bold leading-tight m-0" style={{ color: 'var(--ink-primary)' }}>
            {info.title}
          </h2>
          <p className="text-xs m-0 mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {detail}
          </p>
        </div>
        {counting && (
          <div className="flex items-baseline gap-1.5 shrink-0" style={{ color: 'var(--accent-amber)' }}>
            <span className="font-mono-tech text-4xl font-bold leading-none">{Math.ceil((d.grace_left_ms ?? 0) / 1000)}</span>
            <span className="text-xs font-semibold">detik lagi</span>
          </div>
        )}
      </div>
      <ol className="grid grid-cols-5 gap-2 list-none p-0 m-0 mt-2.5">
        {FLOW.map((f, i) => {
          const isCurrent = i === current;
          const color = isCurrent ? TONE_COLOR[info.tone] : i < current ? 'var(--border-strong)' : 'var(--bg-inset)';
          return (
            <li key={f.id} aria-current={isCurrent ? 'step' : undefined}>
              <div className="h-1.5 rounded-full" style={{ backgroundColor: color }} />
              <div
                className={`text-xs mt-1.5 leading-tight ${isCurrent ? 'font-bold' : ''}`}
                style={{ color: isCurrent ? 'var(--ink-primary)' : 'var(--ink-muted)' }}
              >
                <LayerTag layer={f.layer} /> {isCurrent && failed ? 'AC belum mati' : f.label}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

const EventLog: React.FC<{ events: DeviceEvent[] }> = ({ events }) => (
  <section className="panel-card p-4">
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="text-sm font-bold m-0" style={{ color: 'var(--ink-primary)' }}>
        Riwayat alat
      </h3>
      <a href="#log" className="text-[13px] font-semibold" style={{ color: 'var(--accent-cobalt)' }}>
        Lihat semua
      </a>
    </div>
    <ul className="list-none p-0 m-0 mt-2">
      {events.map((e) => (
        <li key={e.id} className="flex items-baseline gap-3 py-1.5 text-sm">
          <span className="font-mono-tech text-xs shrink-0" style={{ color: 'var(--ink-muted)' }}>
            {e.time}
          </span>
          <span className="w-2 h-2 rounded-full shrink-0 self-center" style={{ backgroundColor: TONE_COLOR[e.level] }} />
          <span style={{ color: 'var(--ink-primary)' }}>{e.text}</span>
        </li>
      ))}
    </ul>
  </section>
);

export const DeviceView: React.FC<DeviceViewProps> = ({ snapshot, backend, theme }) => {
  const [camera, setCamera] = useState<CameraPreset>('isometric');
  const data = snapshot?.data ?? null;
  const scene = useMemo(() => (data ? toSceneTelemetry(data) : null), [data]);

  if (backend === 'loading') {
    return (
      <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
        Memeriksa sambungan ESP32...
      </div>
    );
  }
  if (backend === 'outdated') {
    return (
      <Notice Icon={ServerOff} title="Backend perlu dijalankan ulang">
        Backend yang berjalan masih versi lama dan belum mengenal data alat. Hentikan dengan Ctrl+C, lalu jalankan lagi.
      </Notice>
    );
  }
  if (backend === 'down' || !snapshot) {
    return (
      <Notice Icon={ServerOff} title="Backend tidak menjawab">
        Data ESP32 lewat backend, jadi jalankan backend lebih dulu:
        <Code>uv run uvicorn app.main:app --host 0.0.0.0 --port 8000</Code>
      </Notice>
    );
  }
  if (!data || !scene) {
    return (
      <Notice Icon={WifiOff} title="ESP32 belum tersambung">
        Belum ada data dari alat sejak server dijalankan. Halaman ini terisi sendiri begitu ESP32 mengirim data. Periksa:
        <ConnectSteps url={snapshot.expected_url} isPublic={snapshot.public} />
      </Notice>
    );
  }

  const d = data;
  const { connected } = snapshot;
  const presence = presenceInfo(d);
  const facts = [
    snapshot.ip && `IP ${snapshot.ip}`,
    d.rssi !== null && `Sinyal ${signalText(d.rssi)} (${d.rssi} dBm)`,
    d.uptime_s !== null && `Menyala ${formatUptime(d.uptime_s)}`,
  ].filter(Boolean);

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-[256px_1fr_324px] overflow-y-auto lg:overflow-hidden">
      <aside
        aria-label="IoT, alat fisik"
        className="order-2 lg:order-1 lg:h-full lg:overflow-y-auto p-3.5 space-y-2.5"
        style={{ borderRight: '1px solid var(--border-hairline)' }}
      >
        <LayerHeader layer="IoT" title="Alat fisik, ESP32" detail="Membaca sensor dan mengendalikan beban" />
        <div className="space-y-2.5" style={{ opacity: connected ? 1 : 0.5 }}>
          <StatCard label="Orang di ruangan" {...presence} />
          <StatCard
            label="Relay dan lampu"
            value={d.zones_on === null ? 'Tidak ada data' : d.zones_on ? 'Menyala' : 'Mati'}
            detail={d.zones_on === false ? 'Relay memutus zona lampu dan utilitas' : 'Relay tidak memutus zona'}
            tone={d.zones_on ? 'success' : 'neutral'}
            Icon={d.zones_on ? Lightbulb : LightbulbOff}
          />
          {typeof d.ac_on === 'boolean' && (
            <StatCard
              label="Kipas / AC"
              value={d.ac_on ? 'Menyala' : 'Mati'}
              detail="Diwakili LED di D19"
              tone={d.ac_on ? 'success' : 'neutral'}
              Icon={Fan}
            />
          )}
          <StatCard
            label="Kode IR AC OFF"
            value={d.ir_learned === null ? 'Tidak ada data' : d.ir_learned ? 'Tersimpan' : 'Belum ada'}
            detail={
              d.ir_learned === null
                ? 'Upload firmware terbaru untuk melihat ini'
                : d.ir_learned
                  ? 'Siap dikirim ke AC'
                  : 'Tahan tombol 2 detik, lalu tekan OFF di remote AC'
            }
            tone={d.ir_learned === false ? 'warning' : d.ir_learned ? 'success' : 'neutral'}
            Icon={Radio}
          />
        </div>
        <EventLog events={snapshot.events} />
      </aside>

      <div className="order-1 lg:order-2 lg:h-full lg:min-h-0 min-w-0 flex flex-col">
        <div
          role="status"
          className="shrink-0 px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs"
          style={{ backgroundColor: connected ? TONE_SOFT.success : TONE_SOFT.danger }}
        >
          <span className="flex items-center gap-1.5 font-bold" style={{ color: connected ? TONE_COLOR.success : TONE_COLOR.danger }}>
            {connected ? <Radio className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {connected ? 'ESP32 tersambung' : 'ESP32 terputus'}
          </span>
          <span style={{ color: 'var(--ink-secondary)' }}>
            {connected ? facts.join(' · ') : `Data terakhir ${formatAge(snapshot.seconds_since ?? 0)}`}
          </span>
        </div>

        <StatusStrip d={d} />

        <div className="room-view relative flex-1 min-h-[300px] lg:min-h-[380px]">
          <RoomScene telemetry={scene} theme={theme} cameraPreset={camera} showLabels={false} onToggleAppliance={noop} />
          {!connected && (
            <div
              className="absolute inset-0 p-5 flex items-center justify-center overflow-y-auto"
              style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 72%, transparent)' }}
            >
              <div className="panel-card p-5 max-w-md text-sm leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                <h2 className="text-base font-bold m-0 flex items-center gap-2" style={{ color: 'var(--accent-vermilion)' }}>
                  <WifiOff className="w-4 h-4" /> ESP32 terputus
                </h2>
                <p className="m-0 mt-1.5">Yang tampil adalah kondisi terakhir, bukan kondisi sekarang. Periksa:</p>
                <ConnectSteps url={snapshot.expected_url} isPublic={snapshot.public} />
              </div>
            </div>
          )}
        </div>

        <div
          className="shrink-0 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--bg-surface)', borderTop: '1px solid var(--border-hairline)' }}
        >
          <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
            Ruangan 3D mengikuti data dari ESP32.
          </span>
          <div className="flex items-center p-0.5 rounded-lg gap-0.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            {CAMERAS.map((c) => {
              const active = camera === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCamera(c.id)}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer border-0 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                    boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  }}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <aside
        aria-label="AI"
        className="order-3 lg:h-full lg:overflow-y-auto p-3.5 space-y-2.5"
        style={{ borderLeft: '1px solid var(--border-hairline)' }}
      >
        <LayerHeader layer="AI" title={snapshot.public ? 'Berjalan di server' : 'Berjalan di laptop'} detail="Mengenali alat dan mengecek hasil perintah" />
        <AiPanel snapshot={snapshot} d={d} />
      </aside>
    </div>
  );
};
