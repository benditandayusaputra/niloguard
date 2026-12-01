"""Reproducible 24-hour energy, PIR vs mmWave, and Closed-Loop IR research benchmarks."""

from __future__ import annotations

from typing import Dict, List
import numpy as np

from .controller import GRID_CO2_G_PER_KWH, PLN_TARIFF_IDR_PER_KWH
from .nilm_engine import NilmEngine


def run_24h_building_benchmark(nilm: NilmEngine) -> Dict[str, object]:
    """Run a realistic 24-hour university smart-classroom simulation (hourly + summary).

    Compares:
      1. Baseline (Manual / No Automation — forgotten AC/lights during breaks & after hours)
      2. PIR-Only Automation (saves energy, but causes false shutoffs during seated lectures/exams)
      3. NiloGuard AIoT (mmWave + NILM Closed-Loop IR + Essential Protection)
    """
    rng = np.random.default_rng(2026)

    # Hourly Indonesian campus classroom schedule (00:00 - 23:00)
    # occupancy_type: "vacant" | "moving" | "static_seated"
    schedule = [
        ("00:00", "vacant", False),
        ("01:00", "vacant", False),
        ("02:00", "vacant", False),
        ("03:00", "vacant", False),
        ("04:00", "vacant", False),
        ("05:00", "vacant", False),
        ("06:00", "vacant", False),
        ("07:00", "moving", True),       # Setup morning class
        ("08:00", "static_seated", True), # Lecture / exam (quiet seated!)
        ("09:00", "static_seated", True), # Lecture / exam (quiet seated!)
        ("10:00", "vacant", True),       # Break — AC & lights often left ON
        ("11:00", "moving", True),       # Lab session
        ("12:00", "vacant", True),       # Lunch break — wasted energy
        ("13:00", "static_seated", True), # Afternoon lecture
        ("14:00", "static_seated", True), # Coding lab (seated still!)
        ("15:00", "vacant", True),       # Gap between classes — AC left ON
        ("16:00", "moving", True),       # Club/research work
        ("17:00", "vacant", True),       # Students leave, forget AC/dispenser/lights!
        ("18:00", "vacant", True),       # Still left ON until security checks at 20:00
        ("19:00", "vacant", True),       # Still left ON!
        ("20:00", "vacant", False),      # Security turns off main switches
        ("21:00", "vacant", False),
        ("22:00", "vacant", False),
        ("23:00", "vacant", False),
    ]

    hourly_series: List[Dict[str, object]] = []
    baseline_total_kwh = 0.0
    pir_total_kwh = 0.0
    niloguard_total_kwh = 0.0

    pir_false_shutoffs = 0
    mmwave_false_shutoffs = 0
    prev_occ = "vacant"
    pir_ac_stuck_on = False

    for hour_label, occ, forgot_or_active in schedule:
        fridge_w = 115.0 * (0.72 + float(rng.uniform(-0.04, 0.04)))  # ~72% compressor duty cycle
        ac_w = 750.0 * (0.86 + float(rng.uniform(-0.04, 0.04)))
        lights_w = 72.0
        workstation_w = 185.0
        dispenser_w = 140.0  # Average duty cycle of 350W heater
        just_left = prev_occ != "vacant" and occ == "vacant"

        # 1) Baseline (no automation): whatever was left on stays on
        if forgot_or_active:
            base_w = fridge_w + ac_w + lights_w + dispenser_w + (workstation_w if occ != "vacant" else 45.0)
        else:
            base_w = fridge_w + 18.0  # standby vampire load

        # 2) PIR-only: turns off when vacant, BUT falsely shuts off during static_seated lectures
        #    and open-loop IR can fail silently when occluded, leaving AC running until manual sweep
        if occ == "moving":
            pir_ac_stuck_on = False
            pir_w = fridge_w + ac_w + lights_w + dispenser_w + workstation_w
        elif occ == "static_seated":
            pir_ac_stuck_on = False
            # PIR falsely triggers vacancy ~2 times per quiet lecture hour before people wave hands
            pir_false_shutoffs += 2
            pir_w = fridge_w + ac_w * 0.90 + lights_w * 0.85 + workstation_w + dispenser_w
        else:
            if just_left and forgot_or_active:
                # 15-min legacy PIR timeout + 20% chance open-loop IR fails silently due to angle/occlusion
                pir_ac_stuck_on = bool(rng.random() < 0.22)
                pir_w = fridge_w + (15.0 / 60.0) * (ac_w + lights_w + dispenser_w) + (
                    0.75 * ac_w if pir_ac_stuck_on else 0.0
                )
            elif forgot_or_active and pir_ac_stuck_on:
                pir_w = fridge_w + ac_w
            else:
                pir_ac_stuck_on = False
                pir_w = fridge_w

        # 3) NiloGuard AIoT: mmWave preserves comfort during static_seated;
        #    on occupied->vacant transition waits 10-min grace once, then verified closed-loop shutoff!
        if occ in ("moving", "static_seated"):
            ng_w = fridge_w + ac_w + lights_w + workstation_w + (dispenser_w * 0.85)
        elif just_left and forgot_or_active:
            grace_frac = 10.0 / 60.0
            ng_w = fridge_w + grace_frac * (ac_w + lights_w + dispenser_w)
        else:
            ng_w = fridge_w  # Already shed; only essential lab fridge remains powered

        prev_occ = occ

        base_kwh = base_w / 1000.0
        pir_kwh = pir_w / 1000.0
        ng_kwh = ng_w / 1000.0

        baseline_total_kwh += base_kwh
        pir_total_kwh += pir_kwh
        niloguard_total_kwh += ng_kwh

        hourly_series.append(
            {
                "hour": hour_label,
                "occupancy": occ,
                "baseline_w": round(base_w, 1),
                "pir_w": round(pir_w, 1),
                "niloguard_w": round(ng_w, 1),
            }
        )

    # Monte Carlo 500-trial Open-Loop IR vs Closed-Loop NILM-Verified IR reliability benchmark
    # Modeling real-world transient occlusion (e.g., walking person, projector cart, curtain)
    ir_trials = []
    for block_prob in [0.05, 0.15, 0.25, 0.35]:
        # Open-loop fires once: success = 1 - p
        open_success = 0
        # Closed-loop detects failure via NILM ΔP and retries twice (transient block clears with 65% prob on retry)
        closed_verified_or_escalated = 0
        closed_auto_recovered = 0
        for _ in range(500):
            blocked_1 = rng.random() < block_prob
            if not blocked_1:
                open_success += 1
                closed_auto_recovered += 1
                closed_verified_or_escalated += 1
            else:
                # Retry 1 & Retry 2 with transient clearance probability
                blocked_2 = rng.random() < (block_prob * 0.45)
                blocked_3 = rng.random() < (block_prob * 0.30)
                if (not blocked_2) or (not blocked_3):
                    closed_auto_recovered += 1
                # Even if permanently blocked, NILM still detects and escalates (zero silent failure!)
                closed_verified_or_escalated += 1

        ir_trials.append(
            {
                "obstruction_rate_pct": int(block_prob * 100),
                "open_loop_success_pct": round(open_success / 5.0, 1),
                "closed_loop_recovery_pct": round(closed_auto_recovered / 5.0, 1),
                "closed_loop_detection_pct": round(closed_verified_or_escalated / 5.0, 1),
            }
        )

    saved_kwh_day = max(0.0, baseline_total_kwh - niloguard_total_kwh)
    savings_pct = (saved_kwh_day / max(0.001, baseline_total_kwh)) * 100.0
    monthly_saved_kwh = saved_kwh_day * 22.0  # 22 active campus days/month
    monthly_saved_idr = monthly_saved_kwh * PLN_TARIFF_IDR_PER_KWH
    annual_saved_co2_kg = (saved_kwh_day * 260.0 * GRID_CO2_G_PER_KWH) / 1000.0

    return {
        "nilm_evaluation": nilm.eval_report,
        "daily_comparison": {
            "baseline_kwh": round(baseline_total_kwh, 2),
            "pir_only_kwh": round(pir_total_kwh, 2),
            "niloguard_kwh": round(niloguard_total_kwh, 2),
            "saved_kwh_per_day": round(saved_kwh_day, 2),
            "savings_percent": round(savings_pct, 1),
            "monthly_saved_idr_per_room": round(monthly_saved_idr, 0),
            "annual_saved_co2_kg_per_room": round(annual_saved_co2_kg, 1),
            "pir_false_shutoffs_per_day": pir_false_shutoffs,
            "mmwave_false_shutoffs_per_day": mmwave_false_shutoffs,
        },
        "hourly_series": hourly_series,
        "ir_reliability_experiment": ir_trials,
    }
