"""Decision rules (proposal Table 5) and closed-loop verification (proposal 3.3 step 6)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from .contract import ACK_TIMEOUT_S, MAX_TRIES, VERIFY_RATIO, VERIFY_WINDOW_S


@dataclass
class Action:
    cmd: str               # "ir" | "relay"
    args: dict
    appliance: Optional[str]
    expect_w: float        # power the room should lose; 0 = only the ack can be checked
    label: str


class DecisionEngine:
    """Empty room for wait_s with non-essential loads on -> IR off the AC, cut the relays.
    Fires once per empty period. Someone comes back -> lamp zone on again, AC stays off."""

    def __init__(self, wait_s: float = 600.0) -> None:
        self.wait_s = wait_s
        self.empty_since: Optional[float] = None
        self.acted = False
        self.lamp_cut_by_us = False

    def update(self, now: float, occupied: Optional[bool], appliances_on: dict[str, float],
               paths: dict[str, str], relay: tuple[bool, bool]) -> list[Action]:
        if occupied is None:
            return []  # radar fault: never act on unknown occupancy
        if occupied:
            self.empty_since = None
            self.acted = False
            if self.lamp_cut_by_us and not relay[0]:
                self.lamp_cut_by_us = False
                return [Action("relay", {"ch": 1, "on": True}, None, 0.0, "Relay 1 -> nyala (orang kembali)")]
            return []
        if self.empty_since is None:
            self.empty_since = now
        if self.acted or now - self.empty_since < self.wait_s:
            return []
        acts: list[Action] = []
        for ch in (1, 2):
            if relay[ch - 1]:
                w = sum(p for n, p in appliances_on.items() if paths.get(n) == f"relay{ch}")
                name = next((n for n in appliances_on if paths.get(n) == f"relay{ch}"), None)
                acts.append(Action("relay", {"ch": ch, "on": False}, name, w, f"Relay {ch} -> putus"))
                if ch == 1:
                    self.lamp_cut_by_us = True
        for n, p in appliances_on.items():
            if paths.get(n) == "ir":
                acts.append(Action("ir", {"code": "ac_off"}, n, p, f"IR ac_off ({n})"))
        self.acted = True
        return acts

    def remaining_s(self, now: float) -> Optional[float]:
        if self.empty_since is None or self.acted:
            return None
        return max(0.0, self.wait_s - (now - self.empty_since))


@dataclass
class Pending:
    action: Action
    cmd_id: str
    try_no: int
    sent_t: float
    p_before: float
    acked_t: Optional[float] = None
    offset_w: float = 0.0   # power changes during the window explained by other appliances


@dataclass
class Outcome:
    pending: Pending
    drop_w: float
    result: str            # "ok" | "retry" | "fail"
    reason: str


@dataclass
class Verifier:
    """One command in flight at a time, so each drop is attributed to one command."""
    window_s: float = VERIFY_WINDOW_S
    ratio: float = VERIFY_RATIO
    ack_timeout_s: float = ACK_TIMEOUT_S
    max_tries: int = MAX_TRIES
    current: Optional[Pending] = None
    queue: list[tuple[Action, Optional[str], int]] = field(default_factory=list)  # (action, id to reuse, try)

    def on_ack(self, cmd_id: str, try_no: int, ok: bool, now: float) -> None:
        c = self.current
        if c and c.cmd_id == cmd_id and c.try_no == try_no and ok and c.acked_t is None:
            c.acked_t = now

    def explain(self, delta_w: float) -> None:
        """Another appliance changed during the window (e.g. the fridge compressor):
        keep it out of this command's drop."""
        if self.current:
            self.current.offset_w += delta_w

    def check(self, now: float, p_now: Optional[float]) -> Optional[Outcome]:
        c = self.current
        if c is None:
            return None
        if c.acked_t is None:
            if now - c.sent_t >= self.ack_timeout_s:
                return self._fail(c, 0.0, "ack tidak datang")
            return None
        if p_now is None:
            return None
        drop = c.p_before - p_now + c.offset_w
        exp = c.action.expect_w
        if exp < 20.0:  # nothing measurable on that line: the ack is all we can check
            self.current = None
            return Outcome(c, max(drop, 0.0), "ok", "ack saja, beban di jalur ini tidak terdeteksi")
        if drop >= self.ratio * exp:
            self.current = None
            return Outcome(c, drop, "ok", "daya turun sesuai harapan")
        if now - c.sent_t >= self.window_s:
            return self._fail(c, drop, "penurunan daya kurang dari 70%")
        return None

    def _fail(self, c: Pending, drop: float, why: str) -> Outcome:
        self.current = None
        if c.try_no < self.max_tries:
            self.queue.insert(0, (c.action, c.cmd_id, c.try_no + 1))  # retry next, same id
            return Outcome(c, max(drop, 0.0), "retry", why)
        return Outcome(c, max(drop, 0.0), "fail", why)
