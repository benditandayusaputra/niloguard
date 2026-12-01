"""Physics-based 220V / 50Hz Indonesian AC waveform synthesizer and feature extractor."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Tuple
import math
import numpy as np

from .schemas import ApplianceSpec, LoadCategory

SAMPLE_RATE = 2000  # Hz (40 samples per 50Hz cycle)
MAINS_FREQ = 50.0  # Hz (Indonesian PLN standard)
WINDOW_SAMPLES = 200  # 0.1s = exactly 5 cycles -> exact integer FFT bins, zero spectral leakage
BASE_VOLTAGE_RMS = 220.0  # Vrms


@dataclass
class AppliancePhysics:
    id: str
    name: str
    short_name: str
    rated_power_w: float
    power_factor: float
    load_type: LoadCategory
    essential: bool
    control_channel: str
    zone: str
    # Sign of reactive power: +1 inductive (lagging), -1 capacitive (leading)
    reactive_sign: float
    # Harmonic order -> (magnitude ratio relative to fundamental I1, phase offset rad)
    harmonics: Dict[int, Tuple[float, float]] = field(default_factory=dict)
    inrush_multiplier: float = 1.0
    inrush_ticks: int = 0
    custom: bool = False

    def to_spec(self) -> ApplianceSpec:
        return ApplianceSpec(
            id=self.id,
            name=self.name,
            short_name=self.short_name,
            rated_power_w=self.rated_power_w,
            power_factor=self.power_factor,
            load_type=self.load_type,
            essential=self.essential,
            control_channel=self.control_channel,  # type: ignore[arg-type]
            zone=self.zone,
            custom=self.custom,
        )


def build_default_appliances() -> List[AppliancePhysics]:
    """Six calibrated Indonesian classroom/lab appliances with distinct electrical signatures."""
    return [
        AppliancePhysics(
            id="ac_split",
            name="AC Split 1 PK (Inverter)",
            short_name="AC Split",
            rated_power_w=750.0,
            power_factor=0.88,
            load_type="inductive",
            essential=False,
            control_channel="ir_ac",
            zone="IR Blaster Control",
            reactive_sign=1.0,
            harmonics={3: (0.09, 0.45), 5: (0.05, -0.30), 7: (0.02, 0.15)},
            inrush_multiplier=2.1,
            inrush_ticks=2,
        ),
        AppliancePhysics(
            id="fridge",
            name="Kulkas Lab 1 Pintu",
            short_name="Kulkas Lab",
            rated_power_w=115.0,
            power_factor=0.72,
            load_type="inductive",
            essential=True,
            control_channel="essential",
            zone="Essential Line (Protected)",
            reactive_sign=1.0,
            harmonics={3: (0.14, 0.70), 5: (0.07, -0.50), 7: (0.03, 0.10)},
            inrush_multiplier=1.8,
            inrush_ticks=1,
        ),
        AppliancePhysics(
            id="led_lights",
            name="Lampu Panel LED (4x18W)",
            short_name="Lampu LED",
            rated_power_w=72.0,
            power_factor=0.91,
            load_type="smps",
            essential=False,
            control_channel="relay_1",
            zone="Relay Zone 1 (Lighting)",
            reactive_sign=-1.0,  # Capacitive/leading LED driver signature
            harmonics={3: (0.24, -1.10), 5: (0.14, 0.80), 7: (0.07, -0.60)},
            inrush_multiplier=1.3,
            inrush_ticks=1,
        ),
        AppliancePhysics(
            id="exhaust_fan",
            name="Kipas Sirkulasi / Exhaust",
            short_name="Kipas Exhaust",
            rated_power_w=55.0,
            power_factor=0.83,
            load_type="inductive",
            essential=False,
            control_channel="relay_2",
            zone="Relay Zone 2 (Utility)",
            reactive_sign=1.0,
            harmonics={3: (0.06, 0.30), 5: (0.03, -0.20), 7: (0.01, 0.10)},
            inrush_multiplier=1.4,
            inrush_ticks=1,
        ),
        AppliancePhysics(
            id="dispenser",
            name="Dispenser Pemanas Air",
            short_name="Dispenser",
            rated_power_w=350.0,
            power_factor=0.996,
            load_type="resistive",
            essential=False,
            control_channel="relay_2",
            zone="Relay Zone 2 (Utility)",
            reactive_sign=1.0,
            harmonics={3: (0.012, 0.0), 5: (0.006, 0.0), 7: (0.003, 0.0)},
            inrush_multiplier=1.0,
            inrush_ticks=0,
        ),
        AppliancePhysics(
            id="workstation",
            name="Workstation PC & Proyektor",
            short_name="Workstation",
            rated_power_w=185.0,
            power_factor=0.68,
            load_type="smps",
            essential=False,
            control_channel="relay_2",
            zone="Relay Zone 2 (Utility)",
            reactive_sign=-1.0,
            harmonics={3: (0.32, 1.50), 5: (0.22, -1.20), 7: (0.12, 0.90)},
            inrush_multiplier=1.4,
            inrush_ticks=1,
        ),
    ]


def build_custom_appliance(
    app_id: str,
    name: str,
    rated_power_w: float,
    load_type: LoadCategory,
) -> AppliancePhysics:
    """Create a realistic physics profile for a fast-calibrated custom device."""
    if load_type == "resistive":
        pf = 0.995
        sign = 1.0
        harmonics = {3: (0.015, 0.05), 5: (0.008, -0.05), 7: (0.004, 0.0)}
    elif load_type == "inductive":
        pf = 0.80
        sign = 1.0
        harmonics = {3: (0.11, 0.55), 5: (0.06, -0.35), 7: (0.025, 0.20)}
    else:  # smps
        pf = 0.74
        sign = -1.0
        harmonics = {3: (0.28, 1.25), 5: (0.18, -0.95), 7: (0.09, 0.65)}

    short = name[:14].strip()
    return AppliancePhysics(
        id=app_id,
        name=name,
        short_name=short,
        rated_power_w=float(rated_power_w),
        power_factor=pf,
        load_type=load_type,
        essential=False,
        control_channel="relay_2",
        zone="Relay Zone 2 (Enrolled)",
        reactive_sign=sign,
        harmonics=harmonics,
        inrush_multiplier=1.25 if load_type != "resistive" else 1.0,
        inrush_ticks=1 if load_type != "resistive" else 0,
        custom=True,
    )


TIME_GRID = np.arange(WINDOW_SAMPLES, dtype=np.float64) / SAMPLE_RATE
OMEGA = 2.0 * math.pi * MAINS_FREQ


def synthesize_window(
    appliances: List[AppliancePhysics],
    active_map: Dict[str, bool],
    rng: np.random.Generator,
    inrush_remaining: Dict[str, int] | None = None,
    ac_fault_injected: bool = False,
    voltage_drift_std: float = 1.8,
    load_jitter_std: float = 0.016,
    sensor_noise_a: float = 0.010,
) -> Tuple[np.ndarray, np.ndarray, Dict[str, float]]:
    """Synthesize a 5-cycle 220V/50Hz voltage and aggregate current waveform.

    Returns (v_wave, i_wave, actual_watts_by_appliance).
    """
    v_rms_target = BASE_VOLTAGE_RMS + float(rng.normal(0.0, voltage_drift_std))
    v_wave = (
        math.sqrt(2.0) * v_rms_target * np.sin(OMEGA * TIME_GRID)
        + 1.6 * np.sin(3.0 * OMEGA * TIME_GRID + 0.15)
        + 0.7 * np.sin(5.0 * OMEGA * TIME_GRID - 0.10)
        + rng.normal(0.0, 0.35, WINDOW_SAMPLES)
    )

    # Small quiescent current for the NiloGuard edge node itself (~2.5 W)
    i_total = np.full(WINDOW_SAMPLES, 0.0, dtype=np.float64)
    i_total += math.sqrt(2.0) * (2.5 / v_rms_target) * np.sin(OMEGA * TIME_GRID)

    actual_watts: Dict[str, float] = {}

    for app in appliances:
        is_on = active_map.get(app.id, False)
        if not is_on:
            actual_watts[app.id] = 0.0
            continue

        jitter = 1.0 + float(rng.normal(0.0, load_jitter_std))
        p_draw = app.rated_power_w * jitter
        pf = app.power_factor
        harmonics = app.harmonics

        # Apply compressor/motor startup inrush if just turned on
        if inrush_remaining and inrush_remaining.get(app.id, 0) > 0:
            p_draw *= app.inrush_multiplier

        # Apply physical AC compressor fault (dirty filter / locked rotor -> +28% draw, worse PF, elevated harmonics)
        if ac_fault_injected and app.id == "ac_split":
            p_draw *= 1.28
            pf = max(0.74, pf - 0.11)
            harmonics = {
                h: (ratio * 1.65, phase + 0.25)
                for h, (ratio, phase) in harmonics.items()
            }

        actual_watts[app.id] = round(p_draw, 2)

        # Fundamental active & reactive current components
        i1_p = p_draw / v_rms_target
        phi = math.acos(min(0.9999, max(0.1, pf)))
        i1_q = app.reactive_sign * i1_p * math.tan(phi)
        i1_mag = math.hypot(i1_p, i1_q)

        # v(t) = sqrt(2) V sin(wt), i1(t) = sqrt(2) [I_p sin(wt) - I_q cos(wt)]
        i_app = math.sqrt(2.0) * (
            i1_p * np.sin(OMEGA * TIME_GRID) - i1_q * np.cos(OMEGA * TIME_GRID)
        )

        # Add harmonic currents (3rd, 5th, 7th)
        for order, (ratio, phase_off) in harmonics.items():
            h_rms = i1_mag * ratio * (1.0 + float(rng.normal(0.0, 0.02)))
            i_app += math.sqrt(2.0) * h_rms * np.sin(order * OMEGA * TIME_GRID + phase_off)

        i_total += i_app

    # Measurement ADC noise
    i_total += rng.normal(0.0, sensor_noise_a, WINDOW_SAMPLES)
    return v_wave, i_total, actual_watts


def extract_electrical_features(
    v_wave: np.ndarray,
    i_wave: np.ndarray,
) -> Tuple[np.ndarray, Dict[str, float], List[float], List[float]]:
    """Extract IEEE-1459 power quantities, harmonic phasors, and FFT spectrum.

    Returns:
        feature_vector: 14-element float64 array for ML NILM inference
        metrics_dict: readable electrical telemetry dict
        fft_freqs: frequencies 50..450 Hz (step 50 Hz)
        fft_amps: RMS current magnitudes at each harmonic frequency
    """
    n = len(v_wave)
    v_rms = float(np.sqrt(np.mean(v_wave * v_wave)))
    i_rms = float(np.sqrt(np.mean(i_wave * i_wave)))
    i_peak = float(np.max(np.abs(i_wave)))
    p_watts = float(np.mean(v_wave * i_wave))
    s_va = v_rms * i_rms
    pf = float(np.clip(p_watts / s_va, -1.0, 1.0)) if s_va > 1.0 else 1.0
    crest_factor = float(i_peak / i_rms) if i_rms > 1e-4 else 1.414

    # Exact-bin FFT (df = 10 Hz -> 50Hz is bin 5, 150Hz is bin 15, etc.)
    v_fft = np.fft.rfft(v_wave) * (math.sqrt(2.0) / n)
    i_fft = np.fft.rfft(i_wave) * (math.sqrt(2.0) / n)

    v1 = v_fft[5]
    i1 = i_fft[5]
    # Fundamental complex power S1 = V1 * conj(I1) -> Re=P1, Im=Q1 (+inductive, -capacitive)
    s1_complex = v1 * np.conj(i1)
    q_var = float(np.imag(s1_complex))

    # Reference harmonic phasors to voltage fundamental phase
    v1_phase = np.angle(v1)
    def harmonic_phasor(order: int) -> Tuple[float, float, float]:
        c = i_fft[5 * order] * np.exp(-1j * order * v1_phase)
        return float(np.real(c)), float(np.imag(c)), float(np.abs(c))

    i1_mag = float(np.abs(i1))
    i3_re, i3_im, i3_mag = harmonic_phasor(3)
    i5_re, i5_im, i5_mag = harmonic_phasor(5)
    i7_re, i7_im, i7_mag = harmonic_phasor(7)

    # Full harmonic spectrum 50Hz..450Hz for visualization & THD
    fft_freqs: List[float] = []
    fft_amps: List[float] = []
    harm_sq_sum = 0.0
    for order in range(1, 10):
        mag = float(np.abs(i_fft[5 * order]))
        fft_freqs.append(float(order * MAINS_FREQ))
        fft_amps.append(round(mag, 4))
        if order >= 2:
            harm_sq_sum += mag * mag

    thd_percent = (100.0 * math.sqrt(harm_sq_sum) / i1_mag) if i1_mag > 0.02 else 0.0

    features = np.array(
        [
            p_watts,
            q_var,
            s_va,
            pf,
            i_rms,
            i_peak,
            crest_factor,
            thd_percent,
            i3_re,
            i3_im,
            i5_re,
            i5_im,
            i7_re,
            i7_im,
        ],
        dtype=np.float64,
    )

    metrics = {
        "v_rms": round(v_rms, 2),
        "i_rms": round(i_rms, 3),
        "p_watts": round(max(0.0, p_watts), 1),
        "q_var": round(q_var, 1),
        "s_va": round(s_va, 1),
        "power_factor": round(abs(pf), 3),
        "thd_percent": round(thd_percent, 2),
        "h3_amps": round(i3_mag, 4),
        "h5_amps": round(i5_mag, 4),
        "h7_amps": round(i7_mag, 4),
        "frequency_hz": 50.0,
    }

    return features, metrics, fft_freqs, fft_amps
