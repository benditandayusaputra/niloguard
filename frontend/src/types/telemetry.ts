export type OccupancyMode = 'moving' | 'static_seated' | 'vacant';
export type ControlMode = 'auto' | 'manual';
export type LoadCategory = 'resistive' | 'inductive' | 'smps';
export type ThemeMode = 'daylight' | 'slate';
export type StudioTab = 'twin3d' | 'device' | 'usage' | 'log' | 'workbench' | 'nilm' | 'circuit' | 'benchmarks';
export type CameraPreset = 'isometric' | 'mcb_node' | 'ac_ir_loop' | 'mmwave_zone';

export interface AppliancePrediction {
  id: string;
  name: string;
  short_name: string;
  essential: boolean;
  control_channel: string;
  actual_on: boolean;
  predicted_on: boolean;
  probability: number;
  actual_watts: number;
  predicted_watts: number;
  anomaly_flagged: boolean;
}

export interface EventLogEntry {
  id: number;
  timestamp: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
  source: 'NILM' | 'MMWAVE' | 'IR_LOOP' | 'RELAY' | 'ANOMALY' | 'CALIBRATION' | 'SYSTEM';
  message: string;
}

export interface ElectricalMetrics {
  v_rms: number;
  i_rms: number;
  p_watts: number;
  q_var: number;
  s_va: number;
  power_factor: number;
  thd_percent: number;
  h3_amps: number;
  h5_amps: number;
  h7_amps: number;
  frequency_hz: number;
}

export interface SensorStatus {
  occupancy_mode: OccupancyMode;
  mmwave_detected: boolean;
  mmwave_distance_m: number;
  mmwave_micro_energy: number;
  pir_detected: boolean;
  pir_false_vacant: boolean;
  vacant_seconds: number;
  grace_period_seconds: number;
  ir_obstructed: boolean;
  ac_fault_injected: boolean;
  relay_1_closed: boolean;
  relay_2_closed: boolean;
  ir_tx_active: boolean;
  ir_last_command: string | null;
  uart2_pzem_active: boolean;
  uart1_mmwave_active: boolean;
}

export interface ClosedLoopState {
  fsm_state:
    | 'MONITORING'
    | 'GRACE_COUNTDOWN'
    | 'ACTUATING_IR'
    | 'VERIFYING_IR_DROP'
    | 'IR_RETRY'
    | 'VERIFIED_SAVED'
    | 'ESCALATED_BLOCKED'
    | 'MANUAL_OVERRIDE';
  ir_retry_count: number;
  ir_max_retries: number;
  verification_progress: number;
  last_verified_drop_w: number;
  waste_watts: number;
  saved_wh_session: number;
  saved_idr_session: number;
  saved_co2_g_session: number;
}

export interface AnomalyStatus {
  detected: boolean;
  score: number;
  residual_watts: number;
  message: string;
}

export interface CalibrationStatus {
  active: boolean;
  device_name: string | null;
  progress: number;
  seconds_remaining: number;
  extracted_signature: Record<string, number> | null;
  completed_message: string | null;
}

export interface TelemetryPacket {
  tick: number;
  timestamp: string;
  control_mode: ControlMode;
  inference_latency_ms: number;
  model_macro_f1: number;
  electrical: ElectricalMetrics;
  sensors: SensorStatus;
  closed_loop: ClosedLoopState;
  anomaly: AnomalyStatus;
  calibration: CalibrationStatus;
  appliances: AppliancePrediction[];
  voltage_wave: number[];
  current_wave: number[];
  fft_freqs: number[];
  fft_amps: number[];
  vi_v: number[];
  vi_i: number[];
  events: EventLogEntry[];
}

export interface PerApplianceMetric {
  id: string;
  name: string;
  f1: number;
  precision: number;
  recall: number;
  mae_watts: number;
  tn: number;
  fp: number;
  fn: number;
  tp: number;
}

export interface BenchmarkReport {
  nilm_evaluation: {
    macro_f1: number;
    overall_mae_watts: number;
    test_samples: number;
    train_samples: number;
    train_time_ms: number;
    avg_inference_ms: number;
    per_appliance: PerApplianceMetric[];
  };
  daily_comparison: {
    baseline_kwh: number;
    pir_only_kwh: number;
    niloguard_kwh: number;
    saved_kwh_per_day: number;
    savings_percent: number;
    monthly_saved_idr_per_room: number;
    annual_saved_co2_kg_per_room: number;
    pir_false_shutoffs_per_day: number;
    mmwave_false_shutoffs_per_day: number;
  };
  hourly_series: Array<{
    hour: string;
    occupancy: OccupancyMode;
    baseline_w: number;
    pir_w: number;
    niloguard_w: number;
  }>;
  ir_reliability_experiment: Array<{
    obstruction_rate_pct: number;
    open_loop_success_pct: number;
    closed_loop_recovery_pct: number;
    closed_loop_detection_pct: number;
  }>;
}
