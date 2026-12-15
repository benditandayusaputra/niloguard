"""MQTT contract v1 (approved 15 Dec 2026): topics, payload shapes and timings.

Every payload is JSON with "v": 1. See gateway/README.md for the full contract.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Optional

SCHEMA_V = 1

HB_TOPIC = "niloguard/gateway/hb"
HB_INTERVAL_S = 5.0
HB_MISSING_S = 30.0  # node enters fallback after this long without a heartbeat

ACK_TIMEOUT_S = 5.0
VERIFY_WINDOW_S = 120.0
VERIFY_RATIO = 0.70
MAX_TRIES = 3  # first send + 2 retries

FALLBACK_EMPTY_S = 30 * 60

RADAR_EMPTY, RADAR_MOVING, RADAR_STILL, RADAR_BOTH = 0, 1, 2, 3


def topic(ruang: str, kind: str) -> str:
    """kind: telemetri | perintah | status | node | ping | pong"""
    return f"niloguard/{ruang}/{kind}"


def room_of(t: str) -> str:
    parts = t.split("/")
    return parts[1] if len(parts) >= 3 else ""


def _num(x: Any) -> Optional[float]:
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else f


@dataclass
class Telemetry:
    seq: int
    ts: int
    v: Optional[float]
    i: Optional[float]
    p: Optional[float]
    e: Optional[float]
    pf: Optional[float]
    f: Optional[float]
    pzem_ok: bool
    radar_state: Optional[int]
    radar_ok: bool
    mov_cm: Optional[float]
    sta_cm: Optional[float]
    mov_en: Optional[float]
    sta_en: Optional[float]
    relay: tuple[bool, bool]
    mode: str

    @property
    def power_ok(self) -> bool:
        return self.pzem_ok and self.p is not None and self.v is not None and self.i is not None

    @property
    def q(self) -> Optional[float]:
        """Reactive power magnitude, computed on the gateway (proposal p. 5)."""
        if not self.power_ok:
            return None
        s = self.v * self.i
        return math.sqrt(max(s * s - self.p * self.p, 0.0))

    @property
    def occupied(self) -> Optional[bool]:
        if not self.radar_ok or self.radar_state is None:
            return None
        return self.radar_state != RADAR_EMPTY


class ContractError(ValueError):
    pass


def parse_telemetry(d: dict) -> Telemetry:
    if d.get("v") != SCHEMA_V:
        raise ContractError(f"unsupported schema v={d.get('v')!r}")
    if "seq" not in d:
        raise ContractError("missing seq")
    pz = d.get("pzem") or {}
    rd = d.get("radar") or {}
    relay = d.get("relay") or [True, True]
    state = rd.get("state")
    return Telemetry(
        seq=int(d["seq"]),
        ts=int(d.get("ts") or 0),
        v=_num(pz.get("v")), i=_num(pz.get("i")), p=_num(pz.get("p")),
        e=_num(pz.get("e")), pf=_num(pz.get("pf")), f=_num(pz.get("f")),
        pzem_ok=bool(pz.get("ok", False)),
        radar_state=int(state) if state is not None else None,
        radar_ok=bool(rd.get("ok", False)),
        mov_cm=_num(rd.get("mov_cm")), sta_cm=_num(rd.get("sta_cm")),
        mov_en=_num(rd.get("mov_en")), sta_en=_num(rd.get("sta_en")),
        relay=(bool(relay[0]), bool(relay[1] if len(relay) > 1 else True)),
        mode=str(d.get("mode", "normal")),
    )


def command(cmd_id: str, try_no: int, cmd: str, **fields: Any) -> dict:
    """cmd: ir (code) | relay (ch, on) | ir_learn (code, timeout_s)."""
    return {"v": SCHEMA_V, "id": cmd_id, "try": try_no, "cmd": cmd, **fields}


def ack(cmd_id: str, try_no: int, ok: bool, err: Optional[str] = None) -> dict:
    return {"v": SCHEMA_V, "type": "ack", "id": cmd_id, "try": try_no, "ok": ok, "err": err}


def verif(cmd_id: str, try_no: int, expect_w: float, drop_w: float, result: str) -> dict:
    ratio = drop_w / expect_w if expect_w > 0 else 1.0
    return {"v": SCHEMA_V, "type": "verif", "id": cmd_id, "try": try_no,
            "expect_w": round(expect_w, 1), "drop_w": round(drop_w, 1),
            "ratio": round(ratio, 2), "result": result}
