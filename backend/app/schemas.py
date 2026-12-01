"""Pydantic schemas for NiloGuard AIoT API and WebSocket telemetry."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


OccupancyMode = Literal["moving", "static_seated", "vacant"]
ControlMode = Literal["auto", "manual"]
LoadCategory = Literal["resistive", "inductive", "smps"]


class ApplianceSpec(BaseModel):
    id: str
    name: str
    short_name: str
    rated_power_w: float
    power_factor: float
    load_type: LoadCategory
    essential: bool
    control_channel: Literal["ir_ac", "relay_1", "relay_2", "essential"]
    zone: str
    custom: bool = False


class AppliancePrediction(BaseModel):
    id: str
    name: str
    short_name: str
    essential: bool
    control_channel: str
    actual_on: bool
    predicted_on: bool
    probability: float
    actual_watts: float
    predicted_watts: float
    anomaly_flagged: bool = False


class EventLogEntry(BaseModel):
    id: int
    timestamp: str
    severity: Literal["info", "success", "warning", "critical"]
    source: Literal["NILM", "MMWAVE", "IR_LOOP", "RELAY", "ANOMALY", "CALIBRATION", "SYSTEM"]
    message: str


class ElectricalMetrics(BaseModel):
    v_rms: float
    i_rms: float
    p_watts: float
    q_var: float
    s_va: float
    power_factor: float
    thd_percent: float
    h3_amps: float
    h5_amps: float
    h7_amps: float
    frequency_hz: float = 50.0


class SensorStatus(BaseModel):
    occupancy_mode: OccupancyMode
    mmwave_detected: bool
    mmwave_distance_m: float
    mmwave_micro_energy: int
    pir_detected: bool
    pir_false_vacant: bool
    vacant_seconds: float
    grace_period_seconds: float
    ir_obstructed: bool
    ac_fault_injected: bool
    relay_1_closed: bool
    relay_2_closed: bool
    ir_tx_active: bool
    ir_last_command: Optional[str] = None
    uart2_pzem_active: bool = True
    uart1_mmwave_active: bool = True


class ClosedLoopState(BaseModel):
    fsm_state: Literal[
        "MONITORING",
        "GRACE_COUNTDOWN",
        "ACTUATING_IR",
        "VERIFYING_IR_DROP",
        "IR_RETRY",
        "VERIFIED_SAVED",
        "ESCALATED_BLOCKED",
        "MANUAL_OVERRIDE",
    ]
    ir_retry_count: int
    ir_max_retries: int
    verification_progress: float  # 0.0 to 1.0
    last_verified_drop_w: float
    waste_watts: float
    saved_wh_session: float
    saved_idr_session: float
    saved_co2_g_session: float


class AnomalyStatus(BaseModel):
    detected: bool
    score: float
    residual_watts: float
    message: str


class CalibrationStatus(BaseModel):
    active: bool
    device_name: Optional[str] = None
    progress: float = 0.0
    seconds_remaining: float = 0.0
    extracted_signature: Optional[Dict[str, float]] = None
    completed_message: Optional[str] = None


class TelemetryPacket(BaseModel):
    tick: int
    timestamp: str
    control_mode: ControlMode
    inference_latency_ms: float
    model_macro_f1: float
    electrical: ElectricalMetrics
    sensors: SensorStatus
    closed_loop: ClosedLoopState
    anomaly: AnomalyStatus
    calibration: CalibrationStatus
    appliances: List[AppliancePrediction]
    voltage_wave: List[float]
    current_wave: List[float]
    fft_freqs: List[float]
    fft_amps: List[float]
    vi_v: List[float]
    vi_i: List[float]
    events: List[EventLogEntry]


class ToggleApplianceRequest(BaseModel):
    appliance_id: str
    state: Optional[bool] = None


class OccupancyRequest(BaseModel):
    mode: OccupancyMode


class ScenarioRequest(BaseModel):
    ir_obstructed: Optional[bool] = None
    ac_fault_injected: Optional[bool] = None
    control_mode: Optional[ControlMode] = None
    grace_period_seconds: Optional[float] = Field(default=None, ge=2.0, le=30.0)


class CalibrationStartRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=40)
    rated_power_w: float = Field(..., ge=25.0, le=1800.0)
    load_type: LoadCategory = "resistive"
    duration_seconds: float = Field(default=6.0, ge=3.0, le=12.0)


class DemoPresetRequest(BaseModel):
    preset: Literal[
        "normal_class",
        "static_reading",
        "empty_waste_auto",
        "ir_blocked_test",
        "ac_compressor_fault",
    ]
