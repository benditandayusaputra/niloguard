"""Event detector: |dP| >= 20 W, then power stable for 3 s (proposal section 3.1).

Each event yields 5 features: dP, dQ, dPF, time to settle, steady power after.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import numpy as np

EVENT_MIN_W = 20.0
STABLE_S = 3
MAX_SETTLE_S = 90  # give up on a transition that never settles


@dataclass
class Event:
    t: float          # time the change started
    t_stable: float   # time power became stable
    dp: float
    dq: float
    dpf: float
    settle_s: float
    p_after: float
    q_after: float

    @property
    def direction(self) -> str:
        return "on" if self.dp > 0 else "off"

    def features(self) -> np.ndarray:
        """Direction-free features, so on and off events of one appliance share a class."""
        sign = 1.0 if self.dp > 0 else -1.0
        return np.array([abs(self.dp), abs(self.dq), self.dpf * sign, self.settle_s, self.p_after])


def _tol(level: float) -> float:
    return max(6.0, 0.02 * level)


class EventDetector:
    def __init__(self) -> None:
        self.base: Optional[tuple[float, float, float]] = None  # (p, q, pf) of last steady level
        self.window: list[tuple[float, float, float, float]] = []  # (t, p, q, pf)
        self.change_t: Optional[float] = None

    def reset(self) -> None:
        """Forget the baseline, e.g. after our own command changed the load on purpose."""
        self.base = None
        self.window = []
        self.change_t = None

    def feed(self, t: float, p: float, q: float, pf: float) -> Optional[Event]:
        self.window.append((t, p, q, pf))
        self.window = self.window[-STABLE_S:]
        stable = len(self.window) == STABLE_S and (
            max(w[1] for w in self.window) - min(w[1] for w in self.window) <= _tol(p))

        if self.base is None:
            if stable:
                self.base = self._mean()
            return None

        bp = self.base[0]
        if self.change_t is None:
            if abs(p - bp) >= EVENT_MIN_W:
                self.change_t = t
            elif stable:
                self.base = self._mean()  # track slow drift
            return None

        if t - self.change_t > MAX_SETTLE_S:
            self.change_t = None
            if stable:
                self.base = self._mean()
            return None

        if not stable:
            return None
        if self.window[0][0] < self.change_t:
            return None  # stable window must lie after the change began
        mp, mq, mpf = self._mean()
        change_t = self.change_t
        self.change_t = None
        if abs(mp - bp) < EVENT_MIN_W:
            self.base = (mp, mq, mpf)  # spike that came back: not an event
            return None
        ev = Event(t=change_t, t_stable=self.window[0][0], dp=mp - bp, dq=mq - self.base[1],
                   dpf=mpf - self.base[2], settle_s=self.window[0][0] - change_t,
                   p_after=mp, q_after=mq)
        self.base = (mp, mq, mpf)
        return ev

    def _mean(self) -> tuple[float, float, float]:
        a = np.array([w[1:] for w in self.window])
        return float(a[:, 0].mean()), float(a[:, 1].mean()), float(a[:, 2].mean())
