import { useEffect, useState } from 'react';
import { askPin, controlToken } from './controlAccess';

export interface DeviceData {
  occupancy_mode: 'moving' | 'static_seated' | 'vacant' | null;
  ir_obstructed: boolean | null;
  fsm_state: string | null;
  zones_on: boolean | null;
  presence_sensor: string | null;
  meter_source: string | null;
  pir_ready: boolean | null;
  radar_ok: boolean | null;
  distance_cm: number | null;
  ac_on?: boolean | null;
  ac_fault?: boolean | null;
  ir_block?: boolean | null;
  loads?: Record<string, boolean> | null;
  decided_by?: 'ai' | 'lokal' | null;
  ir_learned: boolean | null;
  grace_ms: number | null;
  grace_left_ms: number | null;
  uptime_s: number | null;
  rssi: number | null;
  v_rms: number | null;
  i_rms: number | null;
  p_watts: number | null;
  pf: number | null;
  energy_kwh: number | null;
}

export interface DeviceEvent {
  id: number;
  time: string;
  level: 'info' | 'success' | 'warning' | 'danger';
  text: string;
}

export interface DeviceNotice {
  id: number;
  title: string;
  body: string;
  tag: string;
  tone: 'info' | 'success' | 'danger';
  topics: string[];
  age_s: number;
}

export type CommandKey =
  | 'ac_split'
  | 'fridge'
  | 'led_lights'
  | 'exhaust_fan'
  | 'dispenser'
  | 'workstation'
  | 'ac_fault'
  | 'ir_block';

export interface DeviceAi {
  appliances: Array<{ id: CommandKey; name: string; on: boolean; confidence: number; watts: number }>;
  anomaly: { detected: boolean; residual_w: number };
  verify: { before_w: number; after_w: number; result: 'menunggu' | 'berhasil' | 'gagal' } | null;
  events: Array<{ id: number; time: string; text: string; delta_w: number }>;
  latency_ms: number;
  model: { f1: number; exact_match: number; train_samples: number; test_samples: number };
}

export interface DeviceSnapshot {
  connected: boolean;
  ever_connected: boolean;
  seconds_since: number | null;
  ip: string | null;
  expected_url: string;
  data: DeviceData | null;
  events: DeviceEvent[];
  notices?: DeviceNotice[];
  ai?: DeviceAi | null;
  public?: boolean;
  saved_wh?: number;
  saved_idr?: number;
}

/** 'outdated' = backend jalan tapi belum punya endpoint alat (perlu dijalankan ulang). */
export type BackendStatus = 'loading' | 'ok' | 'down' | 'outdated';

const POLL_MS = 1000;

/**
 * Perintah ke ESP32. Dijalankan alat pada pengiriman data berikutnya (sekitar 1 detik).
 * Di server publik perlu PIN: jendela PIN dibuka sendiri lalu perintah diulang.
 */
export async function sendDeviceCommand(key: CommandKey, on: boolean): Promise<boolean> {
  const send = () =>
    fetch('/api/device/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Control-Token': controlToken() },
      body: JSON.stringify({ key, on }),
    });
  try {
    let res = await send();
    if (res.status === 401 && (await askPin())) res = await send();
    return res.ok;
  } catch {
    return false;
  }
}

/** Status ESP32 fisik. Tidak berbagi data apa pun dengan useSimulation. */
export function useDevice() {
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [backend, setBackend] = useState<BackendStatus>('loading');

  useEffect(() => {
    let active = true;
    let timer: number | undefined;

    const poll = async () => {
      let next: DeviceSnapshot | null = null;
      let status: BackendStatus = 'down';
      try {
        const res = await fetch('/api/device', { signal: AbortSignal.timeout(3000) });
        if (res.ok) {
          next = (await res.json()) as DeviceSnapshot;
          status = 'ok';
        } else if (res.status === 404) {
          status = 'outdated';
        }
      } catch {
        // backend mati atau tidak menjawab: status tetap 'down'
      }
      if (!active) return;
      setSnapshot(next);
      setBackend(status);
      timer = window.setTimeout(poll, POLL_MS);
    };

    poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  return { snapshot, backend, online: snapshot?.connected ?? false };
}
