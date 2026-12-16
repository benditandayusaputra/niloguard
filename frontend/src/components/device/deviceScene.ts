import type { DeviceData } from '../../hooks/useDevice';
import type { AppliancePrediction, ClosedLoopState, TelemetryPacket } from '../../types/telemetry';

const FSM_TO_SCENE: Record<string, ClosedLoopState['fsm_state']> = {
  PANTAU: 'MONITORING',
  TENGGANG: 'GRACE_COUNTDOWN',
  'LEPAS ZONA': 'GRACE_COUNTDOWN',
  'CEK IR': 'VERIFYING_IR_DROP',
  HEMAT: 'VERIFIED_SAVED',
  'IR GAGAL': 'ESCALATED_BLOCKED',
};

function appliance(id: string, name: string, on: boolean, essential = false): AppliancePrediction {
  return {
    id,
    name,
    short_name: name,
    essential,
    control_channel: '',
    actual_on: on,
    predicted_on: on,
    probability: 1,
    actual_watts: 0,
    predicted_watts: 0,
    anomaly_flagged: false,
  };
}

/**
 * Menerjemahkan data ESP32 ke bentuk yang dibaca RoomScene. Hanya untuk menggambar:
 * orang dan sinar IR mengikuti alat. Peralatan listrik mengikuti status yang dikirim alat
 * (loads); firmware lama tanpa loads memakai perkiraan dari status relay.
 */
export function toSceneTelemetry(d: DeviceData): TelemetryPacket {
  const sensorReady = d.pir_ready !== false && d.radar_ok !== false;
  const occupancy = sensorReady && d.occupancy_mode ? d.occupancy_mode : 'vacant';
  const zonesOn = d.zones_on ?? true;
  // Tanpa kode tersimpan tidak ada sinar IR yang dikirim, jadi jangan digambar terhalang.
  const irBlocked = d.fsm_state === 'IR GAGAL' && d.ir_learned !== false;
  const fsm =
    d.fsm_state === 'IR GAGAL' && !irBlocked ? 'MONITORING' : (FSM_TO_SCENE[d.fsm_state ?? ''] ?? 'MONITORING');

  return {
    tick: 0,
    timestamp: '',
    control_mode: 'auto',
    inference_latency_ms: 0,
    model_macro_f1: 0,
    electrical: {
      v_rms: 0, i_rms: 0, p_watts: 0, q_var: 0, s_va: 0, power_factor: 0,
      thd_percent: 0, h3_amps: 0, h5_amps: 0, h7_amps: 0, frequency_hz: 0,
    },
    sensors: {
      occupancy_mode: occupancy,
      mmwave_detected: occupancy !== 'vacant',
      mmwave_distance_m: (d.distance_cm ?? 0) / 100,
      mmwave_micro_energy: 0,
      pir_detected: occupancy === 'moving',
      pir_false_vacant: false,
      vacant_seconds: 0,
      grace_period_seconds: 0,
      ir_obstructed: irBlocked,
      ac_fault_injected: false,
      relay_1_closed: zonesOn,
      relay_2_closed: zonesOn,
      ir_tx_active: d.fsm_state === 'CEK IR',
      ir_last_command: null,
      uart2_pzem_active: false,
      uart1_mmwave_active: d.radar_ok === true,
    },
    closed_loop: {
      fsm_state: fsm,
      ir_retry_count: 0, ir_max_retries: 2, verification_progress: 0, last_verified_drop_w: 0,
      waste_watts: 0, saved_wh_session: 0, saved_idr_session: 0, saved_co2_g_session: 0,
    },
    anomaly: { detected: d.ac_fault === true && d.loads?.ac_split === true, score: 0, residual_watts: 0, message: '' },
    calibration: {
      active: false, device_name: null, progress: 0, seconds_remaining: 0,
      extracted_signature: null, completed_message: null,
    },
    appliances: [
      appliance('ac_split', 'AC Split', d.loads?.ac_split ?? d.ac_on ?? d.fsm_state !== 'HEMAT'),
      appliance('fridge', 'Kulkas Lab', d.loads?.fridge ?? true, true),
      appliance('led_lights', 'Lampu LED', d.loads?.led_lights ?? zonesOn),
      appliance('exhaust_fan', 'Kipas Exhaust', d.loads?.exhaust_fan ?? false),
      appliance('dispenser', 'Dispenser', d.loads?.dispenser ?? false),
      appliance('workstation', 'Workstation', d.loads?.workstation ?? zonesOn),
    ],
    voltage_wave: [], current_wave: [], fft_freqs: [], fft_amps: [], vi_v: [], vi_i: [], events: [],
  };
}
