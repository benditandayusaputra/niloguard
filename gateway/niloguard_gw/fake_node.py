"""Fake ESP32 node that speaks contract v1, for building the gateway before the board is ready.

It does what the firmware must do: 1 Hz telemetry with seq, absolute-state commands, ack,
retained online/offline status with a Last Will, and the 30-minute fallback when the
gateway heartbeat is gone.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from . import contract as C
from .room_sim import RoomSim


@dataclass
class Scenario:
    """Knobs that the demo scenarios turn."""
    ir_blocked: bool = False       # IR command acks but the AC never hears it
    relay_stuck: bool = False      # relay acks but the contact does not move
    drop_every: int = 0            # lose every n-th telemetry message (0 = none)
    radar_fault: bool = False


@dataclass
class FakeNode:
    bus: object
    ruang: str = "lab01"
    sim: RoomSim = field(default_factory=RoomSim)
    scenario: Scenario = field(default_factory=Scenario)

    def __post_init__(self) -> None:
        self.seq = 0
        self.occupied_state = C.RADAR_STILL
        self.relay = [True, True]
        self.mode = "normal"
        self.last_hb: Optional[float] = None
        self.empty_since: Optional[float] = None
        self.fallback_acted = False
        self.now = 0.0
        self.learned = {"ac_off"}
        self._wanted: dict[str, bool] = {}  # what people last set on each appliance
        self.client_id = f"ng-node-{self.ruang}"
        if hasattr(self.bus, "set_will"):
            self.bus.set_will(self.client_id, C.topic(self.ruang, "node"),
                              {"v": C.SCHEMA_V, "state": "offline"})
        self.bus.subscribe(C.topic(self.ruang, "perintah"), self._on_command)
        self.bus.subscribe(C.HB_TOPIC, self._on_hb)
        self.bus.subscribe(C.topic(self.ruang, "ping"), self._on_ping)
        self.bus.publish(C.topic(self.ruang, "node"), {"v": C.SCHEMA_V, "state": "online", "fw": "fake-1"},
                         retain=True)

    # ---- people ---------------------------------------------------------
    def set_presence(self, state: int) -> None:
        self.occupied_state = state

    # ---- inbound --------------------------------------------------------
    def _on_hb(self, t: str, d: dict) -> None:
        self.last_hb = self.now
        if self.mode == "fallback":
            self.mode = "normal"
            self._status({"type": "fallback", "event": "exit", "reason": "no_hb"})

    def _on_ping(self, t: str, d: dict) -> None:
        self.bus.publish(C.topic(self.ruang, "pong"), {"v": C.SCHEMA_V, "n": d.get("n"), "t0": d.get("t0")}, qos=0)

    def _on_command(self, t: str, d: dict) -> None:
        cid, tr, cmd = d.get("id"), int(d.get("try", 1)), d.get("cmd")
        if d.get("v") != C.SCHEMA_V:
            return self._ack(cid, tr, False, "bad_version")
        if cmd == "relay":
            ch = int(d.get("ch", 0))
            if ch not in (1, 2):
                return self._ack(cid, tr, False, "bad_channel")
            if not self.scenario.relay_stuck:
                self._set_relay(ch, bool(d.get("on")))
            return self._ack(cid, tr, True)
        if cmd == "ir":
            code = d.get("code")
            if code not in self.learned:
                return self._ack(cid, tr, False, "unknown_code")
            if code == "ac_off" and not self.scenario.ir_blocked:
                self._ir_off()
            return self._ack(cid, tr, True)
        if cmd == "ir_learn":
            self.learned.add(str(d.get("code")))
            return self._ack(cid, tr, True)
        return self._ack(cid, tr, False, "unknown_cmd")

    def _ack(self, cid, tr, ok, err=None) -> None:
        self._status(C.ack(cid, tr, ok, err))

    def _status(self, d: dict) -> None:
        self.bus.publish(C.topic(self.ruang, "status"), {"v": C.SCHEMA_V, **d})

    # ---- actuators ------------------------------------------------------
    def _set_relay(self, ch: int, on: bool) -> None:
        self.relay[ch - 1] = on
        for p in self.sim.profiles:
            if p.path == f"relay{ch}":
                self.sim.set(p.name, on and self._wanted.get(p.name, True))

    def _ir_off(self) -> None:
        for p in self.sim.profiles:
            if p.path == "ir":
                self.sim.set(p.name, False)

    def user_switch(self, name: str, on: bool) -> None:
        """Someone flips an appliance's own switch. A relay-fed load only runs if its relay is on."""
        self._wanted[name] = on
        prof = next(p for p in self.sim.profiles if p.name == name)
        if prof.path.startswith("relay") and not self.relay[int(prof.path[-1]) - 1]:
            return
        self.sim.set(name, on)

    # ---- 1 Hz tick -------------------------------------------------------
    def tick(self, now: float) -> None:
        self.now = now
        if self.last_hb is None:
            self.last_hb = now
        self._fallback(now)
        r = self.sim.step(1.0)
        self.seq += 1
        if self.scenario.drop_every and self.seq % self.scenario.drop_every == 0:
            return
        radar = ({"ok": False, "state": None} if self.scenario.radar_fault else
                 {"ok": True, "state": self.occupied_state, "mov_cm": 180 if self.occupied_state in (1, 3) else 0,
                  "mov_en": 60 if self.occupied_state in (1, 3) else 0,
                  "sta_cm": 150 if self.occupied_state in (2, 3) else 0,
                  "sta_en": 45 if self.occupied_state in (2, 3) else 0})
        self.bus.publish(C.topic(self.ruang, "telemetri"), {
            "v": C.SCHEMA_V, "seq": self.seq, "ts": int(now * 1000),
            "pzem": {"ok": True, **r}, "radar": radar, "relay": list(self.relay), "mode": self.mode})

    def _fallback(self, now: float) -> None:
        if self.mode == "normal" and now - self.last_hb >= C.HB_MISSING_S:
            self.mode = "fallback"
            self._status({"type": "fallback", "event": "enter", "reason": "no_hb"})
        occupied = self.occupied_state != C.RADAR_EMPTY
        if occupied:
            self.empty_since = None
            if self.fallback_acted and self.mode == "fallback" and not self.relay[0]:
                self._set_relay(1, True)
            self.fallback_acted = False
            return
        if self.empty_since is None:
            self.empty_since = now
        if self.mode == "fallback" and not self.fallback_acted and now - self.empty_since >= C.FALLBACK_EMPTY_S:
            self._ir_off()
            self._set_relay(1, False)
            self._set_relay(2, False)
            self.fallback_acted = True
            self._status({"type": "fallback", "event": "action", "reason": "no_hb"})
