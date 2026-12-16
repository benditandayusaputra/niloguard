"""Uji AI node fisik pada kondisi yang tidak ada di data latih. Beban simulasi, bukan pengukuran.

Jalankan dari folder backend: uv run python scripts/uji_ketahanan.py
"""

from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.device_ai import AC_ID, NODE_W, DeviceAI  # noqa: E402

ROOMS = 400  # ruangan acak per kondisi
READINGS = 4  # detik pembacaan per ruangan


def evaluate(ai: DeviceAI, load_var: float = 0.0, volt_var: float = 0.0, unknown_w: float = 0.0, fault: bool = False) -> Dict[str, float]:
    """load_var: daya tiap alat bergeser sampai +-x. fault: AC tiba-tiba memakai daya 28% lebih besar."""
    rng = random.Random(7)
    tp = fp = fn = ac_ok = alarms = 0
    for _ in range(ROOMS):
        on = {a.id: rng.random() < 0.5 for a in ai.apps}
        if fault:
            on[AC_ID] = True
        scale = {a.id: rng.uniform(1 - load_var, 1 + load_var) for a in ai.apps}
        volt = 220.0 * (1 + rng.uniform(-volt_var, volt_var))
        ai.reset()
        for t in range(READINGS * (2 if fault else 1)):
            p, q = NODE_W + unknown_w, 0.0
            for app, (rated, _) in zip(ai.apps, ai._sig):
                if not on[app.id]:
                    continue
                broken = fault and t >= READINGS and app.id == AC_ID
                w = rated * scale[app.id] * (1.28 if broken else 1.0) * (volt / 220.0) ** 2 * rng.uniform(0.99, 1.01)
                pf = min(0.9999, app.power_factor) - (0.11 if broken else 0.0)
                p += w
                q += app.reactive_sign * w * math.tan(math.acos(pf))
            v = round(volt + rng.uniform(-1.5, 1.5), 1)
            p = round(p, 1)
            ai.observe(v, round(math.hypot(p, q) / v, 3), p, "PANTAU")
        snap = ai.snapshot()
        guess = {a["id"]: a["on"] for a in snap["appliances"]}
        for key, actual in on.items():
            tp += guess[key] and actual
            fp += guess[key] and not actual
            fn += actual and not guess[key]
        ac_ok += guess[AC_ID] == on[AC_ID]
        alarms += snap["anomaly"]["detected"]
    return {
        "f1": round(200 * tp / (2 * tp + fp + fn), 1),
        "ac_correct": round(100 * ac_ok / ROOMS, 1),
        "alarm": round(100 * alarms / ROOMS, 1),
    }


CASES: Dict[str, Dict[str, Any]] = {
    "Sama seperti data latih": {},
    "Tegangan PLN 200 sampai 240 V": {"volt_var": 0.09},
    "Daya alat bergeser 5%": {"load_var": 0.05},
    "Daya alat bergeser 10%": {"load_var": 0.10},
    "Daya bergeser 10% dan tegangan berubah": {"load_var": 0.10, "volt_var": 0.09},
    "Ada alat asing 60 W yang belum dikenal": {"unknown_w": 60.0},
}


def main() -> None:
    ai = DeviceAI()
    result = {
        "rooms": ROOMS,
        "source": "simulasi",
        "cases": [{"name": name, **evaluate(ai, **kwargs)} for name, kwargs in CASES.items()],
        "fault_detected": evaluate(ai, fault=True)["alarm"],
    }
    out = ROOT / "app" / "robustness.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(out.read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
