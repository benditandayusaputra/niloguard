"""Closed-Loop Occupant-Centric AIoT Controller & Live Simulation State Manager."""

from __future__ import annotations

from collections import deque
from datetime import datetime
from typing import Deque, Dict, List, Optional
import numpy as np

from .nilm_engine import NilmEngine
from .physics import (
    AppliancePhysics,
    build_custom_appliance,
    build_default_appliances,
    extract_electrical_features,
    synthesize_window,
)
from .schemas import (
    AnomalyStatus,
    AppliancePrediction,
    CalibrationStatus,
    ClosedLoopState,
    ControlMode,
    ElectricalMetrics,
    EventLogEntry,
    LoadCategory,
    OccupancyMode,
    SensorStatus,
    TelemetryPacket,
)

# Indonesian PLN R-1/B-2 tariff & Java-Bali grid emission factor
PLN_TARIFF_IDR_PER_KWH = 1444.70
GRID_CO2_G_PER_KWH = 850.0


class NiloGuardSimulation:
    """Holds live room physics state, ML NILM engine, mmWave/PIR comparison, and closed-loop FSM."""

    def __init__(self, tick_dt: float = 0.25) -> None:
        self.tick_dt = tick_dt
        self.tick_count = 0
        self.rng = np.random.default_rng(2026)

        self.appliances: List[AppliancePhysics] = build_default_appliances()
        self.nilm = NilmEngine(self.appliances, seed=42)

        # Realistic initial smart-classroom operating state
        self.active_map: Dict[str, bool] = {
            "ac_split": True,
            "fridge": True,
            "led_lights": True,
            "exhaust_fan": False,
            "dispenser": False,
            "workstation": True,
        }
        self.inrush_remaining: Dict[str, int] = {a.id: 0 for a in self.appliances}

        # Occupancy & scenario flags
        self.occupancy_mode: OccupancyMode = "moving"
        self.static_seated_seconds: float = 0.0
        self.vacant_seconds: float = 0.0
        self.grace_period_seconds: float = 5.0  # 5s demo speed (represents 10 min real building grace)

        self.control_mode: ControlMode = "auto"
        self.ir_obstructed: bool = False
        self.ac_fault_injected: bool = False

        # Hardware actuator states
        self.relay_1_closed: bool = True  # Lighting zone powered
        self.relay_2_closed: bool = True  # Utility/socket zone powered
        self.ir_tx_pulse_ticks: int = 0
        self.ir_last_command: Optional[str] = None

        # Closed-loop IR verification FSM
        self.fsm_state: str = "MONITORING"
        self.ir_retry_count: int = 0
        self.ir_max_retries: int = 2
        self.verify_elapsed: float = 0.0
        self.verify_window_s: float = 2.75
        self.p_before_ir: float = 0.0
        self.last_verified_drop_w: float = 0.0

        # Cumulative savings (accelerated demo scale: 1s saved in demo = 2 min building equivalent for readable KPIs)
        self.saved_wh_session: float = 0.0
        self.baseline_saved_power_w: float = 0.0

        # 10-second Fast Calibration state
        self.cal_active: bool = False
        self.cal_name: Optional[str] = None
        self.cal_power_w: float = 0.0
        self.cal_load_type: LoadCategory = "resistive"
        self.cal_duration_s: float = 6.0
        self.cal_elapsed_s: float = 0.0
        self.cal_temp_app: Optional[AppliancePhysics] = None
        self.cal_samples_p: List[float] = []
        self.cal_samples_q: List[float] = []
        self.cal_samples_pf: List[float] = []
        self.cal_samples_thd: List[float] = []
        self.cal_baseline_p: float = 0.0
        self.cal_baseline_q: float = 0.0
        self.cal_last_signature: Optional[Dict[str, float]] = None
        self.cal_completed_message: Optional[str] = None

        # Event log
        self._event_seq = 0
        self.events: Deque[EventLogEntry] = deque(maxlen=40)
        self.log(
            "info",
            "SYSTEM",
            f"NiloGuard NILM Engine online (Macro F1: {self.nilm.eval_report['macro_f1']*100:.1f}%, "
            f"MAE: {self.nilm.eval_report['overall_mae_watts']:.1f}W).",
        )

    def log(self, severity: str, source: str, message: str) -> None:
        self._event_seq += 1
        self.events.appendleft(
            EventLogEntry(
                id=self._event_seq,
                timestamp=datetime.now().strftime("%H:%M:%S"),
                severity=severity,  # type: ignore[arg-type]
                source=source,  # type: ignore[arg-type]
                message=message,
            )
        )

    def toggle_appliance(self, appliance_id: str, state: Optional[bool] = None) -> bool:
        app = next((a for a in self.appliances if a.id == appliance_id), None)
        if app is None:
            raise ValueError(f"Unknown appliance: {appliance_id}")
        new_state = (not self.active_map.get(appliance_id, False)) if state is None else bool(state)
        self.active_map[appliance_id] = new_state

        # Re-close relay if user manually switches a zone load back ON
        if new_state:
            self.inrush_remaining[appliance_id] = app.inrush_ticks
            if app.control_channel == "relay_1":
                self.relay_1_closed = True
            elif app.control_channel == "relay_2":
                self.relay_2_closed = True
            if self.fsm_state in ("VERIFIED_SAVED", "ESCALATED_BLOCKED"):
                self.fsm_state = "MONITORING"
                self.ir_retry_count = 0

        self.log(
            "info",
            "SYSTEM",
            f"Manual switch: {app.short_name} -> {'ON' if new_state else 'OFF'} ({app.rated_power_w:.0f}W).",
        )
        return new_state

    def set_occupancy(self, mode: OccupancyMode) -> None:
        prev = self.occupancy_mode
        self.occupancy_mode = mode
        if mode != "vacant":
            self.vacant_seconds = 0.0
            self.ir_retry_count = 0
            self.verify_elapsed = 0.0
            if self.control_mode == "auto":
                self.fsm_state = "MONITORING"
            self.baseline_saved_power_w = 0.0
            # Restore zone relays when occupant returns
            if prev == "vacant":
                self.relay_1_closed = True
                self.relay_2_closed = True
        if mode != "static_seated":
            self.static_seated_seconds = 0.0

        label = {
            "moving": "Active Moving (mmWave + PIR Detected)",
            "static_seated": "Static Seated Reading (mmWave Detected / PIR Blind Spot)",
            "vacant": "Room Vacant (Starting Grace Countdown)",
        }[mode]
        self.log("info", "MMWAVE", f"Occupancy state -> {label}")

    def update_scenario(
        self,
        ir_obstructed: Optional[bool] = None,
        ac_fault_injected: Optional[bool] = None,
        control_mode: Optional[ControlMode] = None,
        grace_period_seconds: Optional[float] = None,
    ) -> None:
        if ir_obstructed is not None and ir_obstructed != self.ir_obstructed:
            self.ir_obstructed = ir_obstructed
            self.log(
                "warning" if ir_obstructed else "info",
                "IR_LOOP",
                "Physical IR line-of-sight OBSTRUCTED (testing closed-loop fallback)."
                if ir_obstructed
                else "IR line-of-sight CLEARED.",
            )
            if not ir_obstructed and self.fsm_state == "ESCALATED_BLOCKED":
                self.fsm_state = "MONITORING"
                self.ir_retry_count = 0

        if ac_fault_injected is not None and ac_fault_injected != self.ac_fault_injected:
            self.ac_fault_injected = ac_fault_injected
            self.log(
                "critical" if ac_fault_injected else "success",
                "ANOMALY",
                "Injected AC compressor overload (+28% draw & harmonic distortion)."
                if ac_fault_injected
                else "AC compressor fault cleared; returning to nominal profile.",
            )

        if control_mode is not None and control_mode != self.control_mode:
            self.control_mode = control_mode
            self.fsm_state = "MANUAL_OVERRIDE" if control_mode == "manual" else "MONITORING"
            self.log("info", "SYSTEM", f"Control mode switched to {control_mode.upper()}.")

        if grace_period_seconds is not None:
            self.grace_period_seconds = float(grace_period_seconds)

    def apply_demo_preset(self, preset: str) -> None:
        """One-click curated presets for live presentation & 3-7 min demo video."""
        self.control_mode = "auto"
        self.ir_retry_count = 0
        self.verify_elapsed = 0.0
        self.fsm_state = "MONITORING"
        self.relay_1_closed = True
        self.relay_2_closed = True
        self.baseline_saved_power_w = 0.0

        if preset == "normal_class":
            self.occupancy_mode = "moving"
            self.vacant_seconds = 0.0
            self.static_seated_seconds = 0.0
            self.ir_obstructed = False
            self.ac_fault_injected = False
            self.active_map.update(
                {
                    "ac_split": True,
                    "fridge": True,
                    "led_lights": True,
                    "exhaust_fan": False,
                    "dispenser": False,
                    "workstation": True,
                }
            )
            self.log("info", "SYSTEM", "Preset loaded: Normal Classroom Operation.")

        elif preset == "static_reading":
            self.occupancy_mode = "static_seated"
            self.static_seated_seconds = 6.0  # Immediate demonstration of PIR blind spot!
            self.vacant_seconds = 0.0
            self.ir_obstructed = False
            self.ac_fault_injected = False
            self.active_map.update(
                {
                    "ac_split": True,
                    "fridge": True,
                    "led_lights": True,
                    "exhaust_fan": False,
                    "dispenser": False,
                    "workstation": True,
                }
            )
            self.log(
                "success",
                "MMWAVE",
                "Preset: Static Seated Reading. PIR reports false-vacant, mmWave holds power ON.",
            )

        elif preset == "empty_waste_auto":
            self.occupancy_mode = "vacant"
            self.vacant_seconds = max(0.0, self.grace_period_seconds - 2.0)
            self.ir_obstructed = False
            self.ac_fault_injected = False
            self.active_map.update(
                {
                    "ac_split": True,
                    "fridge": True,
                    "led_lights": True,
                    "exhaust_fan": True,
                    "dispenser": True,
                    "workstation": False,
                }
            )
            self.log(
                "warning",
                "MMWAVE",
                "Preset: Vacant Room Waste. Auto closed-loop shedding triggers in 2s (Kulkas protected).",
            )

        elif preset == "ir_blocked_test":
            self.occupancy_mode = "vacant"
            self.vacant_seconds = max(0.0, self.grace_period_seconds - 1.5)
            self.ir_obstructed = True
            self.ac_fault_injected = False
            self.active_map.update(
                {
                    "ac_split": True,
                    "fridge": True,
                    "led_lights": True,
                    "exhaust_fan": False,
                    "dispenser": False,
                    "workstation": False,
                }
            )
            self.log(
                "warning",
                "IR_LOOP",
                "Preset: IR Obstruction Test. Watch NILM catch failed IR AC-OFF and retry.",
            )

        elif preset == "ac_compressor_fault":
            self.occupancy_mode = "moving"
            self.vacant_seconds = 0.0
            self.ir_obstructed = False
            self.ac_fault_injected = True
            self.active_map.update(
                {
                    "ac_split": True,
                    "fridge": True,
                    "led_lights": True,
                    "exhaust_fan": False,
                    "dispenser": False,
                    "workstation": False,
                }
            )
            self.log(
                "critical",
                "ANOMALY",
                "Preset: AC Compressor Degradation (+28% current & THD spike).",
            )

    def start_fast_calibration(
        self,
        name: str,
        rated_power_w: float,
        load_type: LoadCategory,
        duration_seconds: float = 6.0,
    ) -> None:
        """Start guided fast-calibration enrollment of a brand-new unknown appliance."""
        slug = "custom_" + "".join(ch.lower() if ch.isalnum() else "_" for ch in name).strip("_")[:18]
        self.cal_temp_app = build_custom_appliance(slug, name, rated_power_w, load_type)
        self.cal_active = True
        self.cal_name = name
        self.cal_power_w = rated_power_w
        self.cal_load_type = load_type
        self.cal_duration_s = duration_seconds
        self.cal_elapsed_s = 0.0
        self.cal_samples_p = []
        self.cal_samples_q = []
        self.cal_samples_pf = []
        self.cal_samples_thd = []
        self.cal_last_signature = None
        self.cal_completed_message = None

        # Capture current steady-state baseline power right before turning candidate ON
        v_b, i_b, _ = synthesize_window(self.appliances, self.active_map, self.rng)
        _, base_m, _, _ = extract_electrical_features(v_b, i_b)
        self.cal_baseline_p = base_m["p_watts"]
        self.cal_baseline_q = base_m["q_var"]

        self.log(
            "info",
            "CALIBRATION",
            f"Fast-Calibration started for '{name}' ({rated_power_w:.0f}W {load_type}). Recording signature...",
        )

    def _finish_calibration(self) -> None:
        assert self.cal_temp_app is not None
        delta_p = float(np.mean(self.cal_samples_p)) - self.cal_baseline_p
        delta_q = float(np.mean(self.cal_samples_q)) - self.cal_baseline_q
        est_s = max(1.0, float(np.hypot(delta_p, delta_q)))
        est_pf = float(np.clip(abs(delta_p) / est_s, 0.3, 0.999))

        # Calibrate appliance rated power from measured signature
        self.cal_temp_app.rated_power_w = round(max(20.0, delta_p), 1)
        new_app = self.cal_temp_app

        # Add to active simulator appliances and retrain NILM model live!
        existing_idx = next((i for i, a in enumerate(self.appliances) if a.id == new_app.id), None)
        if existing_idx is not None:
            self.appliances[existing_idx] = new_app
        else:
            if len(self.appliances) >= 8:
                c_idx = next((i for i, a in enumerate(self.appliances) if a.custom), None)
                if c_idx is not None:
                    old_id = self.appliances[c_idx].id
                    self.active_map.pop(old_id, None)
                    self.appliances[c_idx] = new_app
                else:
                    self.appliances.append(new_app)
            else:
                self.appliances.append(new_app)

        self.active_map[new_app.id] = True
        self.inrush_remaining[new_app.id] = 0
        report = self.nilm.enroll_appliance(new_app)

        self.cal_last_signature = {
            "delta_p_watts": round(delta_p, 1),
            "delta_q_var": round(delta_q, 1),
            "estimated_pf": round(est_pf, 3),
            "new_macro_f1": float(report["macro_f1"]),
            "retrain_ms": float(report["train_time_ms"]),
        }
        self.cal_completed_message = (
            f"Enrolled '{new_app.name}' (ΔP={delta_p:.0f}W, PF={est_pf:.2f}). "
            f"NILM retrained in {report['train_time_ms']:.0f} ms (Macro F1: {report['macro_f1']*100:.1f}%)."
        )
        self.cal_active = False
        self.cal_temp_app = None
        self.log("success", "CALIBRATION", self.cal_completed_message)

    def _fire_ir_ac_off(self, current_p: float) -> None:
        self.ir_tx_pulse_ticks = 4
        self.ir_last_command = "NEC_AC_POWER_OFF (38kHz)"
        self.p_before_ir = current_p
        self.verify_elapsed = 0.0

        if not self.ir_obstructed:
            # Physical AC actually receives IR signal and shuts down compressor
            self.active_map["ac_split"] = False
            self.log(
                "info",
                "IR_LOOP",
                f"IR Blaster sent AC_OFF (attempt {self.ir_retry_count + 1}). Verifying ΔP via NILM...",
            )
        else:
            # Signal blocked! AC stays physically ON -> NILM will detect no power drop!
            self.log(
                "warning",
                "IR_LOOP",
                f"IR Blaster sent AC_OFF (attempt {self.ir_retry_count + 1}) [Line-of-sight obstructed]. Monitoring ΔP...",
            )

    def _step_closed_loop_fsm(
        self,
        predictions: Dict[str, tuple[bool, float, float]],
        measured_p: float,
    ) -> float:
        """Advance occupancy timers & closed-loop actuation FSM. Returns estimated waste watts."""
        # Update occupancy timers
        if self.occupancy_mode == "static_seated":
            self.static_seated_seconds += self.tick_dt
            self.vacant_seconds = 0.0
        elif self.occupancy_mode == "vacant":
            self.vacant_seconds += self.tick_dt
            self.static_seated_seconds = 0.0
        else:
            self.vacant_seconds = 0.0
            self.static_seated_seconds = 0.0

        # Calculate non-essential waste when room is vacant
        waste_w = 0.0
        if self.occupancy_mode == "vacant":
            for app in self.appliances:
                if not app.essential and predictions.get(app.id, (False, 0.0, 0.0))[0]:
                    waste_w += predictions[app.id][2]

        # Accumulate session savings when loads were shed while vacant
        if self.occupancy_mode == "vacant" and self.baseline_saved_power_w > 0:
            # 1 demo second represents 60 real seconds of building operation for meaningful session KPIs
            demo_hours = (self.tick_dt * 60.0) / 3600.0
            self.saved_wh_session += self.baseline_saved_power_w * demo_hours

        if self.control_mode == "manual":
            self.fsm_state = "MANUAL_OVERRIDE"
            return waste_w

        if self.cal_active:
            return waste_w

        if self.occupancy_mode != "vacant":
            self.fsm_state = "MONITORING"
            self.verify_elapsed = 0.0
            return 0.0

        ac_pred_on = predictions.get("ac_split", (False, 0.0, 0.0))[0]
        relay1_loads_on = any(
            predictions.get(a.id, (False, 0.0, 0.0))[0]
            for a in self.appliances
            if a.control_channel == "relay_1"
        )
        relay2_loads_on = any(
            predictions.get(a.id, (False, 0.0, 0.0))[0]
            for a in self.appliances
            if a.control_channel == "relay_2"
        )

        # State transitions
        if self.fsm_state in ("MONITORING", "GRACE_COUNTDOWN"):
            if waste_w > 10.0:
                if self.vacant_seconds < self.grace_period_seconds:
                    self.fsm_state = "GRACE_COUNTDOWN"
                else:
                    # Grace expired! Shed relay zones first (deterministic), then closed-loop IR for AC
                    shed_w = 0.0
                    if relay1_loads_on and self.relay_1_closed:
                        self.relay_1_closed = False
                        for a in self.appliances:
                            if a.control_channel == "relay_1" and self.active_map.get(a.id, False):
                                self.active_map[a.id] = False
                                shed_w += a.rated_power_w
                        self.log(
                            "success",
                            "RELAY",
                            "Relay Zone 1 (Lighting) OPENED — vacant room lighting shed.",
                        )
                    if relay2_loads_on and self.relay_2_closed:
                        self.relay_2_closed = False
                        for a in self.appliances:
                            if a.control_channel == "relay_2" and self.active_map.get(a.id, False):
                                self.active_map[a.id] = False
                                shed_w += a.rated_power_w
                        self.log(
                            "success",
                            "RELAY",
                            "Relay Zone 2 (Utility/Socket) OPENED — non-essential loads shed. Kulkas (Essential) PROTECTED.",
                        )

                    self.baseline_saved_power_w += shed_w

                    if ac_pred_on:
                        self.fsm_state = "ACTUATING_IR"
                        self.ir_retry_count = 0
                        self._fire_ir_ac_off(measured_p)
                        self.fsm_state = "VERIFYING_IR_DROP"
                    elif shed_w > 0:
                        self.fsm_state = "VERIFIED_SAVED"
            else:
                self.fsm_state = "MONITORING"

        elif self.fsm_state in ("VERIFYING_IR_DROP", "IR_RETRY"):
            self.verify_elapsed += self.tick_dt
            drop_w = self.p_before_ir - measured_p

            # Closed-loop confirmation: AC power genuinely dropped!
            if (not ac_pred_on) and drop_w >= 420.0:
                self.last_verified_drop_w = round(drop_w, 1)
                self.baseline_saved_power_w += 750.0
                self.fsm_state = "VERIFIED_SAVED"
                self.verify_elapsed = 0.0
                self.log(
                    "success",
                    "IR_LOOP",
                    f"CLOSED-LOOP VERIFIED: NILM confirmed ΔP = -{drop_w:.0f}W after IR AC_OFF. Essential loads intact.",
                )
            elif self.verify_elapsed >= self.verify_window_s:
                # Timeout without power drop -> IR command failed / blocked!
                if self.ir_retry_count < self.ir_max_retries:
                    self.ir_retry_count += 1
                    self.fsm_state = "IR_RETRY"
                    self.log(
                        "warning",
                        "IR_LOOP",
                        f"NILM VERIFICATION FAILED (ΔP = {drop_w:+.0f}W). AC still ON — executing Retry {self.ir_retry_count}/{self.ir_max_retries}...",
                    )
                    self._fire_ir_ac_off(measured_p)
                else:
                    self.fsm_state = "ESCALATED_BLOCKED"
                    self.verify_elapsed = 0.0
                    self.log(
                        "critical",
                        "IR_LOOP",
                        "IR AC_OFF failed after 2 retries (Obstruction detected via NILM). Escalated alert sent to operator!",
                    )

        return waste_w

    def step(self) -> TelemetryPacket:
        """Advance simulation by one tick and produce a full real-time telemetry packet."""
        self.tick_count += 1
        if self.ir_tx_pulse_ticks > 0:
            self.ir_tx_pulse_ticks -= 1

        # Build effective synthesis list (include temporary candidate during active fast-calibration)
        synth_apps = list(self.appliances)
        synth_map = dict(self.active_map)
        if self.cal_active and self.cal_temp_app is not None:
            synth_apps.append(self.cal_temp_app)
            synth_map[self.cal_temp_app.id] = True

        # Enforce open relay zones physically
        for app in synth_apps:
            if app.control_channel == "relay_1" and not self.relay_1_closed:
                synth_map[app.id] = False
            elif app.control_channel == "relay_2" and not self.relay_2_closed:
                synth_map[app.id] = False

        v_wave, i_wave, actual_watts_map = synthesize_window(
            synth_apps,
            synth_map,
            self.rng,
            inrush_remaining=self.inrush_remaining,
            ac_fault_injected=self.ac_fault_injected,
        )

        # Decrement inrush counters
        for aid in list(self.inrush_remaining.keys()):
            if self.inrush_remaining[aid] > 0:
                self.inrush_remaining[aid] -= 1

        features, metrics_dict, fft_freqs, fft_amps = extract_electrical_features(v_wave, i_wave)

        # Fast-calibration progress update
        if self.cal_active and self.cal_temp_app is not None:
            self.cal_elapsed_s += self.tick_dt
            self.cal_samples_p.append(metrics_dict["p_watts"])
            self.cal_samples_q.append(metrics_dict["q_var"])
            self.cal_samples_pf.append(metrics_dict["power_factor"])
            self.cal_samples_thd.append(metrics_dict["thd_percent"])
            if self.cal_elapsed_s >= self.cal_duration_s:
                self._finish_calibration()

        # Run real ML NILM inference
        predictions, anomaly_info, latency_ms = self.nilm.predict(
            features, metrics_dict["p_watts"]
        )

        # Step closed-loop FSM
        waste_w = self._step_closed_loop_fsm(predictions, metrics_dict["p_watts"])

        # Occupancy sensor physics: mmWave detects static breathing; PIR misses after 4s of stillness
        mmwave_detected = self.occupancy_mode in ("moving", "static_seated")
        pir_detected = (self.occupancy_mode == "moving") or (
            self.occupancy_mode == "static_seated" and self.static_seated_seconds < 4.0
        )
        pir_false_vacant = bool(mmwave_detected and not pir_detected)

        if self.occupancy_mode == "moving":
            mm_dist = round(1.85 + float(self.rng.normal(0.0, 0.14)), 2)
            mm_micro = int(np.clip(78 + self.rng.integers(-8, 9), 55, 99))
        elif self.occupancy_mode == "static_seated":
            mm_dist = round(2.35 + float(self.rng.normal(0.0, 0.03)), 2)
            mm_micro = int(np.clip(38 + self.rng.integers(-5, 6), 22, 55))
        else:
            mm_dist = 0.0
            mm_micro = int(self.rng.integers(0, 5))

        appliance_preds: List[AppliancePrediction] = []
        for app in self.appliances:
            pred_on, prob, pred_w = predictions.get(app.id, (False, 0.0, 0.0))
            actual_on = bool(synth_map.get(app.id, False))
            actual_w = float(actual_watts_map.get(app.id, 0.0))
            flagged = bool(anomaly_info["detected"] and app.id == "ac_split" and actual_on)
            appliance_preds.append(
                AppliancePrediction(
                    id=app.id,
                    name=app.name,
                    short_name=app.short_name,
                    essential=app.essential,
                    control_channel=app.control_channel,
                    actual_on=actual_on,
                    predicted_on=pred_on,
                    probability=prob,
                    actual_watts=actual_w,
                    predicted_watts=pred_w,
                    anomaly_flagged=flagged,
                )
            )

        # Downsample 2 full cycles (80 samples) for crisp 60fps Oscilloscope & 1 full cycle (40 samples) for V-I Trajectory
        v_osc = [round(float(x), 2) for x in v_wave[:80]]
        i_osc = [round(float(x), 3) for x in i_wave[:80]]
        vi_v = [round(float(x), 2) for x in v_wave[:41]]
        vi_i = [round(float(x), 3) for x in i_wave[:41]]

        saved_kwh = self.saved_wh_session / 1000.0
        cal_progress = (
            min(1.0, self.cal_elapsed_s / max(0.1, self.cal_duration_s))
            if self.cal_active
            else (1.0 if self.cal_last_signature else 0.0)
        )

        return TelemetryPacket(
            tick=self.tick_count,
            timestamp=datetime.now().strftime("%H:%M:%S.%f")[:-4],
            control_mode=self.control_mode,
            inference_latency_ms=latency_ms,
            model_macro_f1=float(self.nilm.eval_report["macro_f1"]),
            electrical=ElectricalMetrics(**metrics_dict),
            sensors=SensorStatus(
                occupancy_mode=self.occupancy_mode,
                mmwave_detected=mmwave_detected,
                mmwave_distance_m=mm_dist,
                mmwave_micro_energy=mm_micro,
                pir_detected=pir_detected,
                pir_false_vacant=pir_false_vacant,
                vacant_seconds=round(self.vacant_seconds, 1),
                grace_period_seconds=self.grace_period_seconds,
                ir_obstructed=self.ir_obstructed,
                ac_fault_injected=self.ac_fault_injected,
                relay_1_closed=self.relay_1_closed,
                relay_2_closed=self.relay_2_closed,
                ir_tx_active=self.ir_tx_pulse_ticks > 0,
                ir_last_command=self.ir_last_command,
            ),
            closed_loop=ClosedLoopState(
                fsm_state=self.fsm_state,  # type: ignore[arg-type]
                ir_retry_count=self.ir_retry_count,
                ir_max_retries=self.ir_max_retries,
                verification_progress=round(
                    min(1.0, self.verify_elapsed / max(0.1, self.verify_window_s)), 2
                ),
                last_verified_drop_w=self.last_verified_drop_w,
                waste_watts=round(waste_w, 1),
                saved_wh_session=round(self.saved_wh_session, 1),
                saved_idr_session=round(saved_kwh * PLN_TARIFF_IDR_PER_KWH, 0),
                saved_co2_g_session=round(saved_kwh * GRID_CO2_G_PER_KWH, 1),
            ),
            anomaly=AnomalyStatus(**anomaly_info),
            calibration=CalibrationStatus(
                active=self.cal_active,
                device_name=self.cal_name,
                progress=round(cal_progress, 2),
                seconds_remaining=round(max(0.0, self.cal_duration_s - self.cal_elapsed_s), 1)
                if self.cal_active
                else 0.0,
                extracted_signature=self.cal_last_signature,
                completed_message=self.cal_completed_message,
            ),
            appliances=appliance_preds,
            voltage_wave=v_osc,
            current_wave=i_osc,
            fft_freqs=fft_freqs,
            fft_amps=fft_amps,
            vi_v=vi_v,
            vi_i=vi_i,
            events=list(self.events)[:18],
        )
