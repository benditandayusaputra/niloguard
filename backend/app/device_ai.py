"""AI untuk node fisik: mengenali alat dan mengecek hasil perintah dari satu titik ukur.

Masukan hanya besaran yang bisa dibaca PZEM-004T (V, I, P), tanpa harmonik, sesuai
proposal. Model tidak pernah menerima status alat yang sebenarnya.
"""

from __future__ import annotations

import itertools
import math
import threading
import time
from collections import deque
from typing import Any, Deque, Dict, List, Optional

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier, IsolationForest
from sklearn.metrics import f1_score
from sklearn.model_selection import train_test_split

from .physics import AppliancePhysics, build_default_appliances

EVENT_W = 20.0  # |dP| minimal yang dianggap kejadian nyala/mati (sesuai proposal)
VERIFY_STATES = ("CEK IR", "HEMAT", "IR GAGAL")
NODE_W = 2.5  # daya node itu sendiri
AC_ID = "ac_split"


def _signature(app: AppliancePhysics) -> tuple[float, float]:
    """(P, Q) nominal. Q bertanda: induktif positif, kapasitif negatif."""
    p = app.rated_power_w
    return p, app.reactive_sign * p * math.tan(math.acos(min(0.9999, app.power_factor)))


V_NOMINAL = 220.0
V_MIN = 100.0  # di bawah ini tegangan dianggap salah baca, jangan dipakai menyetarakan


def pzem_features(v: float, i: float, p: float) -> np.ndarray:
    """P, |Q|, PF yang disetarakan ke 220 V. Tanda Q tidak bisa diketahui dari PZEM-004T.

    Daya beban resistif dan motor naik turun mengikuti kuadrat tegangan. Tanpa penyetaraan,
    tegangan PLN yang turun terlihat seperti ada alat yang mati.
    """
    k = (V_NOMINAL / v) ** 2 if v > V_MIN else 1.0
    s, p = v * i * k, p * k
    q = math.sqrt(max(s * s - p * p, 0.0))
    return np.array([p, q, p / s if s > 1 else 1.0])


class DeviceAI:
    def __init__(self, seed: int = 42, samples_per_combo: int = 80) -> None:
        self.apps: List[AppliancePhysics] = build_default_appliances()
        self._sig = np.array([_signature(a) for a in self.apps])
        self._lock = threading.Lock()
        self._train(seed, samples_per_combo)
        self.reset()

    # ---------- Pelatihan ----------
    def _train(self, seed: int, per_combo: int) -> None:
        """Data sintetis: semua kombinasi alat, dengan variasi beban dan resolusi PZEM."""
        rng = np.random.default_rng(seed)
        combos = np.array(list(itertools.product([0, 1], repeat=len(self.apps))))
        y = np.repeat(combos, per_combo, axis=0)
        load = self._sig[None, :, :] * rng.normal(1.0, 0.012, (len(y), len(self.apps), 1))
        pq = (load * y[:, :, None]).sum(axis=1)
        p = np.round(pq[:, 0] + NODE_W, 1)
        v = np.round(rng.normal(220.0, 1.5, len(y)), 1)
        i = np.round(np.hypot(p, pq[:, 1]) / v, 3)
        x = np.array([pzem_features(*row) for row in zip(v, i, p)])

        combo_id = np.repeat(np.arange(len(combos)), per_combo)
        x_tr, x_te, y_tr, y_te = train_test_split(x, y, test_size=0.2, random_state=seed, stratify=combo_id)
        self.model = ExtraTreesClassifier(n_estimators=100, random_state=seed, n_jobs=1).fit(x_tr, y_tr)
        pred = self.model.predict(x_te)
        self.report = {
            "f1": round(float(f1_score(y_te, pred, average="macro")), 4),
            "exact_match": round(float((pred == y_te).all(axis=1).mean()), 4),
            "train_samples": len(x_tr),
            "test_samples": len(x_te),
        }
        # Isolation Forest belajar selisih normal antara daya terukur dan hasil tebakan.
        residual = np.array([self._residual(f, b) for f, b in zip(x_tr, y_tr)])
        self.iso = IsolationForest(n_estimators=100, contamination=0.002, random_state=seed).fit(residual)

    def _residual(self, feats: np.ndarray, on: np.ndarray) -> List[float]:
        p, q = (self._sig * np.asarray(on)[:, None]).sum(axis=0)
        return [float(feats[0] - p - NODE_W), float(feats[1] - abs(q))]

    # ---------- Pemakaian ----------
    def reset(self) -> None:
        self._window: Deque[np.ndarray] = deque(maxlen=3)
        self._on: Optional[np.ndarray] = None
        self._conf = np.zeros(len(self.apps))
        self._anomaly = {"detected": False, "residual_w": 0.0}
        self._events: Deque[Dict[str, Any]] = deque(maxlen=8)
        self._event_id = 0
        self._verify: Optional[Dict[str, Any]] = None
        self._prev_state: Optional[str] = None
        self._latency_ms = 0.0
        self._p = 0.0

    def _log(self, text: str, dp: float) -> None:
        self._event_id += 1
        self._events.appendleft(
            {"id": self._event_id, "time": time.strftime("%H:%M:%S"), "text": text, "delta_w": round(dp)}
        )

    def observe(self, v: float, i: float, p: float, fsm_state: Optional[str]) -> None:
        """Satu pembacaan meter. fsm_state hanya dipakai untuk tahu kapan perintah dikirim."""
        with self._lock:
            self._observe(v, i, p, fsm_state)

    def _observe(self, v: float, i: float, p: float, fsm_state: Optional[str]) -> None:
        feats = pzem_features(v, i, p)
        before = float(np.mean([w[3] for w in self._window])) if self._window else p
        if self._window and abs(p - before) >= EVENT_W:
            self._window.clear()  # daya berubah: jangan campur dengan kondisi lama
        self._window.append(np.append(feats, p))  # daya asli ikut disimpan untuk ditampilkan
        mean = np.mean(self._window, axis=0)
        x, self._p = mean[:3], float(mean[3])

        t0 = time.perf_counter()
        proba = np.array([c[0][1] for c in self.model.predict_proba(x.reshape(1, -1))])
        on = proba >= 0.5
        residual = self._residual(x, on)
        outlier = bool(self.iso.predict([residual])[0] == -1) and math.hypot(*residual) > 40.0
        self._latency_ms = (time.perf_counter() - t0) * 1000.0

        was = self._on
        if outlier and was is not None:
            on, proba = was, self._conf_to_proba(was)  # pola asing: pertahankan tebakan terakhir
        if outlier and not self._anomaly["detected"]:
            self._log("Pola daya tidak wajar", p - before)
        self._anomaly = {"detected": outlier, "residual_w": round(residual[0], 1)}

        if was is not None:
            for idx in np.flatnonzero(on != was):
                self._log(f"{self.apps[idx].short_name} {'menyala' if on[idx] else 'mati'}", p - before)
        self._on = on
        self._conf = np.where(on, proba, 1.0 - proba)
        self._update_verify(fsm_state, before)

    def _conf_to_proba(self, on: np.ndarray) -> np.ndarray:
        return np.where(on, self._conf, 1.0 - self._conf)

    def _update_verify(self, state: Optional[str], before: float) -> None:
        if state == "CEK IR" and self._prev_state != "CEK IR":
            self._verify = {"before_w": round(before), "after_w": round(self._p), "result": "menunggu"}
        elif state not in VERIFY_STATES:
            self._verify = None
        if self._verify:
            self._verify["after_w"] = round(self._p)
            if not self.ac_on:
                self._verify["result"] = "berhasil"
            elif state == "IR GAGAL":
                self._verify["result"] = "gagal"
        self._prev_state = state

    @property
    def ac_on(self) -> bool:
        return bool(self._on is not None and self._on[self._ac_index])

    @property
    def _ac_index(self) -> int:
        return next(i for i, a in enumerate(self.apps) if a.id == AC_ID)

    def verdict(self) -> Optional[Dict[str, Any]]:
        """Jawaban singkat untuk ESP32."""
        with self._lock:
            if self._on is None:
                return None
            return {
                "ac_on": self.ac_on,
                "conf": round(float(self._conf[self._ac_index]) * 100),
                "count": int(self._on.sum()),
                "anomaly": self._anomaly["detected"],
            }

    def snapshot(self) -> Optional[Dict[str, Any]]:
        with self._lock:
            if self._on is None:
                return None
            return {
                "appliances": [
                    {
                        "id": a.id,
                        "name": a.short_name,
                        "on": bool(self._on[k]),
                        "confidence": round(float(self._conf[k]), 3),
                        "watts": a.rated_power_w,
                    }
                    for k, a in enumerate(self.apps)
                ],
                "anomaly": dict(self._anomaly),
                "verify": dict(self._verify) if self._verify else None,
                "events": list(self._events),
                "latency_ms": round(self._latency_ms, 1),
                "model": self.report,
            }
