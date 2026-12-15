"""AI on the gateway: Extra Trees names the appliance behind each event,
Isolation Forest flags an appliance whose steady draw is not normal.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Iterable, Optional

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, IsolationForest

from .events import Event, EventDetector
from .room_sim import ApplianceProfile, RoomSim

# Isolation Forest saturates: every point beyond the training range scores like the edge point.
# So one high score is weak evidence; the gateway alerts when 2 of the last 3 switch-ons are high.
ANOMALY_QUANTILE = 0.99
ANOMALY_VOTES = (2, 3)


@dataclass
class Prediction:
    appliance: str
    confidence: float


def simulate_events(profiles: list[ApplianceProfile], per_appliance: int = 60,
                    seed: int = 7) -> tuple[list[Event], list[str]]:
    """Toggle each appliance on and off over random backgrounds and detect the events,
    exactly as the gateway would see them at 1 Hz."""
    rng = random.Random(seed)
    events: list[Event] = []
    labels: list[str] = []
    for prof in profiles:
        for k in range(per_appliance):
            sim = RoomSim(profiles, seed=rng.randrange(1 << 30))
            for other in profiles:
                if other.name != prof.name and rng.random() < 0.5:
                    sim.set(other.name, True, instant=True)
            det = EventDetector()
            t = 0.0
            for _ in range(8):
                r = sim.step(); t += 1
                det.feed(t, r["p"], _q(r), r["pf"])
            sim.set(prof.name, True)
            got: list[Event] = []
            for _ in range(int(prof.rise_s) + 15):
                r = sim.step(); t += 1
                ev = det.feed(t, r["p"], _q(r), r["pf"])
                if ev: got.append(ev)
            sim.set(prof.name, False)
            for _ in range(int(prof.fall_s) + 15):
                r = sim.step(); t += 1
                ev = det.feed(t, r["p"], _q(r), r["pf"])
                if ev: got.append(ev)
            for ev in got:
                events.append(ev)
                labels.append(prof.name)
    return events, labels


def _q(r: dict) -> float:
    s = r["v"] * r["i"]
    return max(s * s - r["p"] ** 2, 0.0) ** 0.5


class NilmModel:
    def __init__(self, profiles: list[ApplianceProfile], seed: int = 42) -> None:
        self.profiles = {p.name: p for p in profiles}
        self.seed = seed
        self.X: Optional[np.ndarray] = None
        self.y: list[str] = []
        self.clf: Optional[ExtraTreesClassifier] = None
        self.iso: dict[str, IsolationForest] = {}
        self.typical_w: dict[str, float] = {}
        self.threshold: dict[str, float] = {}

    # ---- training -------------------------------------------------------
    def fit(self, events: Iterable[Event], labels: Iterable[str]) -> "NilmModel":
        evs, labs = list(events), list(labels)
        self.X = np.array([e.features() for e in evs])
        self.y = labs
        self._refit()
        return self

    def _refit(self) -> None:
        self.clf = ExtraTreesClassifier(n_estimators=200, random_state=self.seed, n_jobs=-1)
        self.clf.fit(self.X, self.y)
        self.iso.clear()
        y = np.array(self.y)
        for name in sorted(set(self.y)):
            draw = self.X[y == name][:, :2]  # |dP|, |dQ| of this appliance = its steady draw
            self.typical_w[name] = float(np.median(draw[:, 0]))
            self.iso[name] = IsolationForest(n_estimators=200, random_state=self.seed).fit(draw)
            train_scores = -self.iso[name].score_samples(draw)
            self.threshold[name] = float(np.quantile(train_scores, ANOMALY_QUANTILE))

    def enroll(self, name: str, event: Event, path: str = "none", essential: bool = False,
               copies: int = 40) -> None:
        """Fast calibration: one recorded event of a new appliance, jittered, then retrain.
        Extra Trees retrains in about a second."""
        rng = np.random.default_rng(self.seed)
        f = event.features()
        jitter = np.abs(f) * 0.03 + np.array([2.0, 2.0, 0.005, 0.5, 5.0])
        aug = f + rng.normal(0, 1, (copies, f.size)) * jitter
        aug[:, 0] = np.abs(aug[:, 0]); aug[:, 1] = np.abs(aug[:, 1]); aug[:, 3] = np.maximum(aug[:, 3], 0)
        self.X = aug if self.X is None else np.vstack([self.X, aug])
        self.y = self.y + [name] * copies
        if name not in self.profiles:
            self.profiles[name] = ApplianceProfile(name, abs(event.dp), 0.9, event.settle_s, event.settle_s,
                                                   essential=essential, path=path)
        self._refit()

    # ---- inference ------------------------------------------------------
    def predict(self, event: Event) -> Prediction:
        proba = self.clf.predict_proba(event.features().reshape(1, -1))[0]
        k = int(np.argmax(proba))
        return Prediction(str(self.clf.classes_[k]), float(proba[k]))

    def anomaly_score(self, appliance: str, event: Event) -> Optional[float]:
        """s(x, n) in 0..1; close to 1 means anomalous (Liu, Ting & Zhou 2008)."""
        iso = self.iso.get(appliance)
        if iso is None or event.dp <= 0:
            return None  # score the draw when it switches on
        x = np.array([[abs(event.dp), abs(event.dq)]])
        return float(-iso.score_samples(x)[0])

    def is_anomalous(self, appliance: str, score: Optional[float]) -> bool:
        return score is not None and score >= self.threshold.get(appliance, 1.0)
