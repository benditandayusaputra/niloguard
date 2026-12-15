"""1 Hz room power simulator: what a PZEM-004T on the room's main line would read.

Shared by the fake node (stand-in for the ESP32) and by synthetic training, so the
gateway is trained on exactly the kind of stream it will see.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class ApplianceProfile:
    name: str
    p_w: float          # steady active power
    pf: float           # steady power factor (inductive)
    rise_s: float       # seconds to settle after switching on
    fall_s: float       # seconds to settle after switching off
    essential: bool = False
    path: str = "none"  # "ir" | "relay1" | "relay2" | "none"

    @property
    def q_var(self) -> float:
        return self.p_w * math.tan(math.acos(self.pf))


# Defaults follow the proposal's demo room. Replace with real recordings on hardware.
DEFAULT_PROFILES = [
    ApplianceProfile("AC Split 1 PK", 742, 0.88, rise_s=20, fall_s=40, path="ir"),
    ApplianceProfile("Kulkas lab", 115, 0.75, rise_s=2, fall_s=1, essential=True),
    ApplianceProfile("Lampu zona 1", 36, 0.95, rise_s=0, fall_s=0, path="relay1"),
    ApplianceProfile("Dispenser", 350, 0.99, rise_s=0, fall_s=0, path="relay2"),
]


@dataclass
class _Load:
    prof: ApplianceProfile
    on: bool = False
    level: float = 0.0          # 0..1 of steady power
    scale: float = 1.0          # >1 models a degrading appliance (anomaly)


@dataclass
class RoomSim:
    profiles: list[ApplianceProfile] = field(default_factory=lambda: list(DEFAULT_PROFILES))
    noise_w: float = 2.0
    seed: Optional[int] = None

    def __post_init__(self) -> None:
        self.rng = random.Random(self.seed)
        self.loads = {p.name: _Load(p) for p in self.profiles}
        self.energy_wh = 0.0

    def set(self, name: str, on: bool, instant: bool = False) -> None:
        ld = self.loads[name]
        ld.on = on
        if instant:
            ld.level = 1.0 if on else 0.0

    def is_on(self, name: str) -> bool:
        return self.loads[name].on

    def step(self, dt: float = 1.0) -> dict:
        """Advance dt seconds and return a PZEM-like reading."""
        p = q = 0.0
        for ld in self.loads.values():
            target = 1.0 if ld.on else 0.0
            span = ld.prof.rise_s if ld.on else ld.prof.fall_s
            if span <= 0:
                ld.level = target
            else:
                stepv = dt / span
                ld.level = min(target, ld.level + stepv) if ld.on else max(target, ld.level - stepv)
            p += ld.prof.p_w * ld.scale * ld.level
            q += ld.prof.q_var * ld.scale * ld.level
        p = max(0.0, p + self.rng.gauss(0, self.noise_w))
        q = max(0.0, q + self.rng.gauss(0, self.noise_w))
        v = 221.0 + self.rng.gauss(0, 0.6)
        s = math.hypot(p, q)
        i = s / v
        pf = p / s if s > 1e-6 else 1.0
        self.energy_wh += p * dt / 3600.0
        return {"v": round(v, 1), "i": round(i, 3), "p": round(p, 1),
                "e": int(self.energy_wh), "pf": round(pf, 2), "f": 50.0}
