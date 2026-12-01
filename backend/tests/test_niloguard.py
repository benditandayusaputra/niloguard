"""Automated verification suite for NiloGuard AIoT physics, ML NILM, closed-loop FSM, and API."""

from __future__ import annotations

import numpy as np
from fastapi.testclient import TestClient

from app.benchmarks import run_24h_building_benchmark
from app.controller import NiloGuardSimulation
from app.main import app
from app.nilm_engine import NilmEngine
from app.physics import (
    build_default_appliances,
    extract_electrical_features,
    synthesize_window,
)


def test_50hz_physics_power_and_harmonics():
    appliances = build_default_appliances()
    rng = np.random.default_rng(100)

    # Purely resistive Dispenser (350W, PF ~ 0.996, very low THD)
    v_d, i_d, _ = synthesize_window(
        appliances, {"dispenser": True}, rng, voltage_drift_std=0.0, load_jitter_std=0.0, sensor_noise_a=0.0
    )
    _, m_d, _, _ = extract_electrical_features(v_d, i_d)
    assert 340.0 <= m_d["p_watts"] <= 365.0
    assert m_d["power_factor"] > 0.98
    assert m_d["thd_percent"] < 4.0

    # Non-linear SMPS Workstation (185W, PF ~ 0.68, high 3rd/5th harmonics, leading/capacitive Q < 0)
    v_w, i_w, _ = synthesize_window(
        appliances, {"workstation": True}, rng, voltage_drift_std=0.0, load_jitter_std=0.0, sensor_noise_a=0.0
    )
    _, m_w, _, _ = extract_electrical_features(v_w, i_w)
    assert 175.0 <= m_w["p_watts"] <= 200.0
    assert m_w["q_var"] < -120.0
    assert m_w["thd_percent"] > 25.0


def test_nilm_ml_accuracy_and_latency():
    appliances = build_default_appliances()
    engine = NilmEngine(appliances, seed=42)
    report = engine.eval_report
    assert report["macro_f1"] >= 0.93, f"Expected Macro F1 >= 0.93, got {report['macro_f1']}"
    assert report["overall_mae_watts"] <= 30.0, f"Expected MAE <= 30W, got {report['overall_mae_watts']}"
    assert report["avg_inference_ms"] < 15.0


def test_mmwave_vs_pir_static_seated_protection():
    sim = NiloGuardSimulation(tick_dt=0.25)
    sim.apply_demo_preset("static_reading")
    pkt = sim.step()

    # mmWave detects static breathing, whereas PIR falsely thinks room is vacant
    assert pkt.sensors.mmwave_detected is True
    assert pkt.sensors.pir_detected is False
    assert pkt.sensors.pir_false_vacant is True
    # NiloGuard MUST keep AC and lights ON because mmWave detects occupant!
    assert sim.active_map["ac_split"] is True
    assert sim.active_map["led_lights"] is True


def test_closed_loop_ir_verified_and_essential_fridge_protected():
    sim = NiloGuardSimulation(tick_dt=0.25)
    sim.apply_demo_preset("empty_waste_auto")

    # Advance 6 seconds -> grace expires -> Relay & IR fire -> NILM verifies ΔP drop
    pkt = None
    for _ in range(24):
        pkt = sim.step()

    assert pkt is not None
    assert pkt.closed_loop.fsm_state == "VERIFIED_SAVED"
    assert pkt.closed_loop.last_verified_drop_w >= 420.0
    # Non-essential shed, essential fridge strictly PROTECTED
    assert sim.active_map["ac_split"] is False
    assert sim.active_map["led_lights"] is False
    assert sim.active_map["fridge"] is True


def test_closed_loop_ir_obstruction_retry_and_escalation():
    sim = NiloGuardSimulation(tick_dt=0.25)
    sim.apply_demo_preset("ir_blocked_test")

    # Advance enough ticks for grace + initial IR + 2 retries + escalation
    pkt = None
    for _ in range(60):
        pkt = sim.step()

    assert pkt is not None
    assert pkt.closed_loop.fsm_state == "ESCALATED_BLOCKED"
    assert pkt.closed_loop.ir_retry_count == 2
    # AC stayed physically ON because IR was blocked, and NILM caught it!
    assert sim.active_map["ac_split"] is True


def test_ac_compressor_fault_anomaly_detection():
    sim = NiloGuardSimulation(tick_dt=0.25)
    sim.apply_demo_preset("ac_compressor_fault")
    pkt = sim.step()

    assert pkt.anomaly.detected is True
    assert pkt.anomaly.residual_watts > 100.0
    ac_pred = next(a for a in pkt.appliances if a.id == "ac_split")
    assert ac_pred.predicted_on is True
    assert ac_pred.anomaly_flagged is True


def test_10s_fast_calibration_enrolls_new_appliance():
    sim = NiloGuardSimulation(tick_dt=0.25)
    sim.start_fast_calibration(
        name="Ketel Listrik",
        rated_power_w=600.0,
        load_type="resistive",
        duration_seconds=3.0,
    )
    pkt = None
    for _ in range(16):
        pkt = sim.step()

    assert pkt is not None
    assert pkt.calibration.active is False
    assert pkt.calibration.extracted_signature is not None
    kettle = next((a for a in pkt.appliances if "ketel" in a.id), None)
    assert kettle is not None
    assert kettle.predicted_on is True


def test_benchmarks_and_api_endpoints():
    client = TestClient(app)
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["macro_f1"] >= 0.93

    r_bench = client.get("/api/benchmarks/run")
    assert r_bench.status_code == 200
    data = r_bench.json()
    assert data["daily_comparison"]["savings_percent"] > 20.0
    assert data["daily_comparison"]["pir_false_shutoffs_per_day"] > 0
    assert data["daily_comparison"]["mmwave_false_shutoffs_per_day"] == 0
    assert len(data["hourly_series"]) == 24
    assert len(data["ir_reliability_experiment"]) == 4

    # Also validate direct benchmark function
    direct = run_24h_building_benchmark(NilmEngine(build_default_appliances()))
    assert direct["daily_comparison"]["saved_kwh_per_day"] > 1.0


def test_websocket_stream_and_full_rest_controls():
    with TestClient(app) as client:
        # Verify WebSocket streams valid TelemetryPacket JSON with waveforms & FFT
        with client.websocket_connect("/ws/telemetry") as ws:
            packet = ws.receive_json()
            assert "electrical" in packet
            assert len(packet["voltage_wave"]) == 80
            assert len(packet["current_wave"]) == 80
            assert len(packet["fft_freqs"]) == 9
            assert len(packet["vi_v"]) == 41

        # Verify presets, toggle, occupancy, scenario, and Wokwi sync endpoints
        assert client.post("/api/preset", json={"preset": "static_reading"}).status_code == 200
        assert client.post("/api/appliances/toggle", json={"appliance_id": "exhaust_fan", "state": True}).status_code == 200
        assert client.post("/api/occupancy", json={"mode": "moving"}).status_code == 200
        assert client.post("/api/scenario", json={"ir_obstructed": False, "ac_fault_injected": False}).status_code == 200
        r_wokwi = client.post(
            "/api/wokwi/sync",
            json={"occupancy_mode": "moving", "ir_obstructed": False, "appliances": {"ac_split": True}},
        )
        assert r_wokwi.status_code == 200
        assert r_wokwi.json()["ok"] is True

