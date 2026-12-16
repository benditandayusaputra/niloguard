import React, { useEffect, useState } from 'react';
import { sendDeviceCommand } from '../../hooks/useDevice';
import type { CommandKey, DeviceAi, DeviceData, DeviceSnapshot } from '../../hooks/useDevice';

/** Beban yang diputus relay. Tidak bisa dinyalakan selama zona dimatikan. */
const ZONE_LOADS: CommandKey[] = ['led_lights', 'workstation', 'dispenser', 'exhaust_fan'];
const PENDING_MS = 5000;

const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <section className="panel-card p-3.5">
    <div className="flex items-baseline justify-between gap-2">
      <h3 className="text-sm font-bold m-0" style={{ color: 'var(--ink-primary)' }}>
        {title}
      </h3>
      {aside}
    </div>
    {children}
  </section>
);

const Toggle: React.FC<{ on: boolean; label: string; disabled: boolean; busy: boolean; onClick: () => void }> = ({
  on,
  label,
  disabled,
  busy,
  onClick,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className="toggle-track border-0 p-0 cursor-pointer disabled:cursor-not-allowed"
    style={{ backgroundColor: on ? 'var(--accent-cobalt)' : 'var(--border-strong)', opacity: disabled ? 0.4 : busy ? 0.7 : 1 }}
  >
    <span className="toggle-thumb" style={{ transform: `translateX(${on ? 21 : 3}px)` }} />
  </button>
);

const Appliances: React.FC<{ ai: DeviceAi; d: DeviceData; connected: boolean }> = ({ ai, d, connected }) => {
  const [pending, setPending] = useState<Partial<Record<CommandKey, boolean>>>({});
  const [failed, setFailed] = useState(false);
  const loads = d.loads ?? {};

  // Lepas status menunggu begitu ESP32 melaporkan keadaan yang diminta.
  useEffect(() => {
    setPending((prev) => {
      const left = Object.entries(prev).filter(([k, on]) => loads[k] !== on);
      return left.length === Object.keys(prev).length ? prev : Object.fromEntries(left);
    });
  }, [d.loads]);

  const toggle = async (key: CommandKey, on: boolean) => {
    setPending((prev) => ({ ...prev, [key]: on }));
    const ok = await sendDeviceCommand(key, on);
    setFailed(!ok);
    window.setTimeout(() => setPending(({ [key]: _, ...rest }) => rest), ok ? PENDING_MS : 0);
  };

  const correct = ai.appliances.filter((a) => a.on === (loads[a.id] ?? false)).length;

  return (
    <Section
      title="Alat yang dikenali AI"
      aside={
        <span className="text-xs font-semibold" style={{ color: correct === ai.appliances.length ? 'var(--accent-emerald)' : 'var(--accent-amber)' }}>
          {correct} dari {ai.appliances.length} benar
        </span>
      }
    >
      <div className="flex justify-between text-xs mt-2.5 pb-1" style={{ color: 'var(--ink-muted)' }}>
        <span>Tebakan AI</span>
        <span>Sakelar alat</span>
      </div>
      <ul className="list-none p-0 m-0">
        {ai.appliances.map((a) => {
          const actual = loads[a.id] ?? false;
          const shown = pending[a.id] ?? actual;
          const cutOff = d.zones_on === false && ZONE_LOADS.includes(a.id);
          return (
            <li key={a.id} className="flex items-center gap-3 py-1.5" style={{ borderTop: '1px solid var(--border-hairline)' }}>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold leading-tight" style={{ color: 'var(--ink-primary)' }}>
                  {a.name}
                </div>
                <div className="text-xs leading-tight mt-0.5" style={{ color: a.on ? 'var(--accent-violet)' : 'var(--ink-muted)' }}>
                  {a.on ? 'Menyala' : 'Mati'}, yakin {Math.round(a.confidence * 100)}%
                </div>
              </div>
              <span className="font-mono-tech text-xs" style={{ color: 'var(--ink-muted)' }}>
                {a.watts} W
              </span>
              <Toggle
                on={shown}
                label={`${a.name}${cutOff ? ', diputus relay' : ''}`}
                disabled={!connected || cutOff}
                busy={pending[a.id] !== undefined}
                onClick={() => toggle(a.id, !shown)}
              />
            </li>
          );
        })}
      </ul>
      {failed && (
        <p role="alert" className="text-xs m-0 mt-2" style={{ color: 'var(--accent-vermilion)' }}>
          Perintah tidak terkirim. Cek sambungan ESP32 lalu coba lagi.
        </p>
      )}
    </Section>
  );
};

const TestButton: React.FC<{ label: string; disabled: boolean; onClick: () => void }> = ({ label, disabled, onClick }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="mt-2.5 w-full py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-primary)', border: '1px solid var(--border-hairline)' }}
  >
    {label}
  </button>
);

const Verify: React.FC<{ ai: DeviceAi; d: DeviceData; connected: boolean }> = ({ ai, d, connected }) => {
  const v = ai.verify;
  const blocked = d.ir_block === true;
  const result = {
    menunggu: { text: 'AC masih menyala, menunggu daya turun', color: 'var(--accent-amber)' },
    berhasil: { text: 'Terbukti, AC sudah mati', color: 'var(--accent-emerald)' },
    gagal: { text: 'AC tidak mati setelah dikirim ulang', color: 'var(--accent-vermilion)' },
  };
  return (
    <Section title="Apakah perintah berhasil?">
      {v ? (
        <>
          <div className="font-mono-tech text-lg font-bold mt-1.5" style={{ color: 'var(--ink-primary)' }}>
            {v.before_w} W <span style={{ color: 'var(--ink-muted)' }}>menjadi</span> {v.after_w} W
          </div>
          <p className="text-sm font-semibold m-0 mt-0.5" style={{ color: result[v.result].color }}>
            {result[v.result].text}
          </p>
          {d.decided_by === 'lokal' && (
            <p className="text-xs m-0 mt-1" style={{ color: 'var(--ink-muted)' }}>
              Diputuskan aturan cadangan di ESP32.
            </p>
          )}
        </>
      ) : (
        <p className="text-xs leading-relaxed m-0 mt-1.5" style={{ color: 'var(--ink-secondary)' }}>
          Setelah ESP32 mengirim AC OFF, AI mengecek dari daya total apakah AC benar mati.
        </p>
      )}
      {blocked && (
        <p className="text-xs font-semibold m-0 mt-1.5" style={{ color: 'var(--accent-amber)' }}>
          Uji aktif: sinyal IR sedang dihalangi.
        </p>
      )}
      <TestButton
        label={blocked ? 'Buka lagi jalur IR' : 'Uji: halangi sinyal IR'}
        disabled={!connected || typeof d.ir_block !== 'boolean'}
        onClick={() => sendDeviceCommand('ir_block', !blocked)}
      />
    </Section>
  );
};

const Anomaly: React.FC<{ ai: DeviceAi; d: DeviceData; connected: boolean }> = ({ ai, d, connected }) => {
  const fault = d.ac_fault === true;
  const { detected, residual_w } = ai.anomaly;
  return (
    <Section title="Pemakaian tidak wajar">
      <p
        className={`text-sm m-0 mt-1.5 ${detected ? 'font-semibold' : ''}`}
        style={{ color: detected ? 'var(--accent-vermilion)' : 'var(--ink-secondary)' }}
      >
        {detected
          ? `Terdeteksi, selisih ${residual_w > 0 ? '+' : ''}${Math.round(residual_w)} W dari pola normal. Periksa AC.`
          : 'Pola daya normal.'}
      </p>
      <TestButton
        label={fault ? 'Kembalikan AC ke normal' : 'Uji: buat AC jadi boros'}
        disabled={!connected || !(d.loads?.ac_split || fault)}
        onClick={() => sendDeviceCommand('ac_fault', !fault)}
      />
    </Section>
  );
};

/** Alat yang berubah pada pembacaan yang sama digabung, karena selisih dayanya milik bersama. */
const groupEvents = (events: DeviceAi['events']): DeviceAi['events'] => {
  const out: DeviceAi['events'] = [];
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && last.time === e.time && last.delta_w === e.delta_w) last.text = `${last.text}, ${e.text}`;
    else out.push({ ...e });
  }
  return out;
};

export const AiPanel: React.FC<{ snapshot: DeviceSnapshot; d: DeviceData }> = ({ snapshot, d }) => {
  const { ai, connected } = snapshot;
  if (!ai) {
    return (
      <Section title="AI belum bekerja">
        <p className="text-sm leading-relaxed m-0 mt-1.5" style={{ color: 'var(--ink-secondary)' }}>
          {ai === undefined
            ? 'Backend masih memakai kode lama. Jalankan ulang backend di terminal.'
            : d.meter_source === 'pzem'
            ? 'Meter PZEM asli terpasang. Model perlu dilatih dulu dengan beban asli, sementara ini ESP32 memakai aturan lokal.'
            : 'ESP32 masih memakai kode lama. Upload niloguard_esp32_radar.ino versi terbaru.'}
        </p>
      </Section>
    );
  }
  const num = (v: number | null, digits: number) => (v === null ? '--' : v.toFixed(digits).replace('.', ','));
  return (
    <div className="space-y-2.5" style={{ opacity: connected ? 1 : 0.5 }}>
      <Section
        title="Yang diterima AI"
        aside={
          <span className="text-xs font-semibold" style={{ color: 'var(--accent-amber)' }}>
            Meter virtual
          </span>
        }
      >
        <div className="flex items-baseline gap-4 mt-1 font-mono-tech font-bold" style={{ color: 'var(--ink-primary)' }}>
          <span className="text-3xl">{num(d.p_watts, 0)} W</span>
          <span className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            {num(d.i_rms, 2)} A, PF {num(d.pf, 2)}
          </span>
        </div>
        <p className="text-xs leading-relaxed m-0 mt-1" style={{ color: 'var(--ink-secondary)' }}>
          Cuma angka total ini, tanpa tahu alat mana yang menyala. Nilainya simulasi di ESP32, bukan pengukuran.
        </p>
      </Section>

      <Appliances ai={ai} d={d} connected={connected} />
      <Verify ai={ai} d={d} connected={connected} />
      <Anomaly ai={ai} d={d} connected={connected} />

      <Section title="Perkiraan hemat">
        <div className="font-mono-tech text-lg font-bold mt-1" style={{ color: 'var(--accent-emerald)' }}>
          {num(snapshot.saved_wh ?? 0, 1)} Wh <span style={{ color: 'var(--ink-muted)' }}>atau</span> Rp{num(snapshot.saved_idr ?? 0, 1)}
        </div>
      </Section>

      {ai.events.length > 0 && (
        <Section title="Riwayat AI">
          <ul className="list-none p-0 m-0 mt-1.5">
            {groupEvents(ai.events).map((e) => (
              <li key={e.id} className="flex items-baseline gap-2.5 py-1 text-sm">
                <span className="font-mono-tech text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {e.time}
                </span>
                <span className="flex-1" style={{ color: 'var(--ink-primary)' }}>
                  {e.text}
                </span>
                <span className="font-mono-tech text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  {e.delta_w > 0 ? '+' : ''}
                  {e.delta_w} W
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-xs leading-relaxed m-0 px-1" style={{ color: 'var(--ink-muted)' }}>
        Extra Trees dan Isolation Forest, dilatih dari {ai.model.train_samples.toLocaleString('id-ID')} sampel sintetis. F1 pada{' '}
        {ai.model.test_samples.toLocaleString('id-ID')} sampel uji sintetis: {num(ai.model.f1 * 100, 1)}%. Waktu hitung{' '}
        {num(ai.latency_ms, 0)} ms.
      </p>
    </div>
  );
};
