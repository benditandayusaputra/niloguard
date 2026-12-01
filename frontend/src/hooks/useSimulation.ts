import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BenchmarkReport,
  ControlMode,
  LoadCategory,
  OccupancyMode,
  TelemetryPacket,
} from '../types/telemetry';

const API_BASE = '';

export function useSimulation() {
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);
  const [connected, setConnected] = useState(false);
  const [powerHistory, setPowerHistory] = useState<Array<{ tick: number; p: number; waste: number }>>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkReport | null>(null);
  const [loadingBenchmarks, setLoadingBenchmarks] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/telemetry`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        setConnected(true);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const pkt = JSON.parse(event.data) as TelemetryPacket;
          setTelemetry(pkt);
          setPowerHistory((prev) => {
            const next = [...prev, { tick: pkt.tick, p: pkt.electrical.p_watts, waste: pkt.closed_loop.waste_watts }];
            return next.length > 60 ? next.slice(next.length - 60) : next;
          });
        } catch {
          // ignore non-JSON pong frames
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    // Immediate initial REST fetch so UI paints instantly even before first WS frame
    fetch(`${API_BASE}/api/state`)
      .then((r) => (r.ok ? r.json() : null))
      .then((pkt) => {
        if (active && pkt) setTelemetry(pkt);
      })
      .catch(() => {});

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const toggleAppliance = useCallback(async (appliance_id: string, state?: boolean) => {
    await fetch(`${API_BASE}/api/appliances/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appliance_id, state }),
    });
  }, []);

  const setOccupancy = useCallback(async (mode: OccupancyMode) => {
    await fetch(`${API_BASE}/api/occupancy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
  }, []);

  const updateScenario = useCallback(
    async (payload: {
      ir_obstructed?: boolean;
      ac_fault_injected?: boolean;
      control_mode?: ControlMode;
      grace_period_seconds?: number;
    }) => {
      await fetch(`${API_BASE}/api/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
    []
  );

  const applyPreset = useCallback(
    async (
      preset:
        | 'normal_class'
        | 'static_reading'
        | 'empty_waste_auto'
        | 'ir_blocked_test'
        | 'ac_compressor_fault'
    ) => {
      await fetch(`${API_BASE}/api/preset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset }),
      });
    },
    []
  );

  const startCalibration = useCallback(
    async (name: string, rated_power_w: number, load_type: LoadCategory, duration_seconds = 6.0) => {
      await fetch(`${API_BASE}/api/calibration/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, rated_power_w, load_type, duration_seconds }),
      });
    },
    []
  );

  const runBenchmarks = useCallback(async () => {
    setLoadingBenchmarks(true);
    try {
      const res = await fetch(`${API_BASE}/api/benchmarks/run`);
      if (res.ok) {
        const data = (await res.json()) as BenchmarkReport;
        setBenchmarks(data);
      }
    } finally {
      setLoadingBenchmarks(false);
    }
  }, []);

  return {
    telemetry,
    connected,
    powerHistory,
    benchmarks,
    loadingBenchmarks,
    toggleAppliance,
    setOccupancy,
    updateScenario,
    applyPreset,
    startCalibration,
    runBenchmarks,
  };
}
