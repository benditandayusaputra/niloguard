"""Gateway main logic: Sense -> Think -> Act -> Verify for every room on the broker.

Time is passed in (now, in seconds) so the same code runs live and in accelerated simulation.
"""

from __future__ import annotations

import json
import queue
from collections import deque
from dataclasses import dataclass, field
from typing import Callable, Optional

from . import contract as C
from .bus import Inbox
from .control import Action, DecisionEngine, Outcome, Pending, Verifier
from .events import EventDetector
from .models import ANOMALY_VOTES, NilmModel
from .store import Store

Log = Callable[[float, str, str], None]

HISTORY_S = 15 * 60
TARIFF_RP_KWH = 1444.70  # PLN R-1 tariff, also used in the proposal's savings estimate


@dataclass
class Room:
    ruang: str
    wait_s: float
    detector: EventDetector = field(default_factory=EventDetector)
    verifier: Verifier = field(default_factory=Verifier)
    on: dict[str, float] = field(default_factory=dict)        # appliance -> watts, from events
    last: Optional[C.Telemetry] = None
    last_seq: Optional[int] = None
    node_state: str = "unknown"
    saving: dict[str, tuple[float, float]] = field(default_factory=dict)  # appliance -> (t0, W)
    lost: int = 0
    anomaly_votes: dict[str, list[bool]] = field(default_factory=dict)
    anomaly_open: set[str] = field(default_factory=set)  # alerted, not yet back to normal
    received: int = 0
    history: deque = field(default_factory=lambda: deque(maxlen=HISTORY_S))  # (t, p) at 1 Hz
    last_score: dict[str, float] = field(default_factory=dict)  # appliance -> latest anomaly score

    def __post_init__(self) -> None:
        self.decision = DecisionEngine(self.wait_s)


class Gateway:
    def __init__(self, bus, model: NilmModel, store: Optional[Store] = None,
                 wait_s: float = 600.0, log: Optional[Log] = None) -> None:
        self.bus, self.model = bus, model
        self.store = store or Store()
        self.wait_s = wait_s
        self.rooms: dict[str, Room] = {}
        self.inbox = Inbox()
        self.log = log or (lambda t, ruang, msg: None)
        self.hb_n = 0
        self.last_hb: Optional[float] = None
        self.cmd_n = 0
        self.manual_q: "queue.Queue[tuple[str, dict]]" = queue.Queue()  # from the dashboard thread
        for kind in ("telemetri", "status", "node", "pong"):
            bus.subscribe(f"niloguard/+/{kind}", self.inbox)

    # ---- main loop ------------------------------------------------------
    def step(self, now: float) -> None:
        for t, payload in self.inbox.drain():
            self._handle(now, t, payload)
        while not self.manual_q.empty():
            self._on_manual(now, *self.manual_q.get_nowait())
        if self.last_hb is None or now - self.last_hb >= C.HB_INTERVAL_S:
            self.hb_n += 1
            self.last_hb = now
            self.bus.publish(C.HB_TOPIC, {"v": C.SCHEMA_V, "n": self.hb_n, "ts": int(now * 1000)}, qos=0)
        for room in self.rooms.values():
            self._verify_and_send(now, room)

    def room(self, ruang: str) -> Room:
        if ruang not in self.rooms:
            self.rooms[ruang] = Room(ruang, self.wait_s)
        return self.rooms[ruang]

    # ---- inbound --------------------------------------------------------
    def _handle(self, now: float, t: str, d: dict) -> None:
        ruang, kind = C.room_of(t), t.rsplit("/", 1)[-1]
        if not ruang or ruang == "gateway":
            return
        room = self.room(ruang)
        if kind == "telemetri":
            self._on_telemetry(now, room, d)
        elif kind == "status" and d.get("type") == "ack":
            room.verifier.on_ack(str(d.get("id")), int(d.get("try", 0)), bool(d.get("ok")), now)
            self.store.add("acks", t=now, ruang=ruang, id=d.get("id"), **{"try": d.get("try")},
                           ok=int(bool(d.get("ok"))), err=d.get("err"))
            if not d.get("ok"):
                self._alert(now, ruang, "ack", f"Node menolak perintah {d.get('id')}: {d.get('err')}")
        elif kind == "status" and d.get("type") == "fallback":
            self._alert(now, ruang, "fallback", f"Node {d.get('event')} mode cadangan ({d.get('reason')})")
        elif kind == "node":
            state = str(d.get("state", "unknown"))
            if state != room.node_state:
                room.node_state = state
                self.log(now, ruang, f"node {state}")
                if state == "offline":
                    self._alert(now, ruang, "node", "Node terputus (Last Will)")

    def _on_telemetry(self, now: float, room: Room, d: dict) -> None:
        try:
            tel = C.parse_telemetry(d)
        except C.ContractError as e:
            self._alert(now, room.ruang, "contract", f"Telemetri ditolak: {e}")
            return
        if room.last_seq is not None:
            if 0 <= room.last_seq - tel.seq < 100:
                return  # duplicate (QoS 1) or out of order
            if tel.seq > room.last_seq + 1:
                room.lost += tel.seq - room.last_seq - 1
        room.last_seq = tel.seq
        room.received += 1
        room.last = tel
        if tel.power_ok:
            room.history.append((now, tel.p))
        q = tel.q
        self.store.add("telemetry", t=now, ruang=room.ruang, seq=tel.seq, p=tel.p, q=q, v=tel.v, i=tel.i,
                       pf=tel.pf, radar_state=tel.radar_state, relay1=int(tel.relay[0]),
                       relay2=int(tel.relay[1]), mode=tel.mode)

        if tel.power_ok:
            ev = room.detector.feed(now, tel.p, q, tel.pf or 1.0)
            if ev:
                self._on_event(now, room, ev)

        if tel.occupied:
            self._close_savings(now, room)
        paths = {n: p.path for n, p in self.model.profiles.items()}
        for a in room.decision.update(now, tel.occupied, room.on, paths, tel.relay):
            room.verifier.queue.append((a, None, 1))
            self.log(now, room.ruang, f"keputusan: {a.label}")

    def _on_event(self, now: float, room: Room, ev) -> None:
        pred = self.model.predict(ev)
        score = self.model.anomaly_score(pred.appliance, ev)
        if ev.direction == "on":
            room.on[pred.appliance] = abs(ev.dp)
            self._close_savings(now, room, pred.appliance)
        else:
            room.on.pop(pred.appliance, None)
        cur = room.verifier.current
        if cur and cur.action.appliance != pred.appliance:
            room.verifier.explain(ev.dp)
        self.store.add("events", t=now, ruang=room.ruang, appliance=pred.appliance, direction=ev.direction,
                       dp=ev.dp, dq=ev.dq, dpf=ev.dpf, settle_s=ev.settle_s, p_after=ev.p_after,
                       confidence=pred.confidence, anomaly=score)
        self.log(now, room.ruang, f"kejadian: {pred.appliance} {ev.direction} "
                                  f"dP={ev.dp:+.0f} W (yakin {pred.confidence:.2f})")
        if score is not None:
            room.last_score[pred.appliance] = score
            need, last_n = ANOMALY_VOTES
            votes = room.anomaly_votes.setdefault(pred.appliance, [])
            votes.append(self.model.is_anomalous(pred.appliance, score))
            del votes[:-last_n]
            if not votes[-1]:
                room.anomaly_open.discard(pred.appliance)
            elif sum(votes) >= need and pred.appliance not in room.anomaly_open:
                room.anomaly_open.add(pred.appliance)
                typical = self.model.typical_w.get(pred.appliance, 0.0)
                self._alert(now, room.ruang, "anomali",
                            f"Daya {pred.appliance} tidak wajar: {abs(ev.dp):.0f} W "
                            f"(biasanya {typical:.0f} W), skor {score:.2f}")

    # ---- manual control from the dashboard --------------------------------
    def manual(self, ruang: str, msg: dict) -> None:
        """Thread-safe: called from the dashboard server, handled in the next step()."""
        self.manual_q.put((ruang, msg))

    def _on_manual(self, now: float, ruang: str, msg: dict) -> None:
        room = self.room(ruang)
        paths = {n: p.path for n, p in self.model.profiles.items()}
        if msg.get("cmd") == "relay" and msg.get("ch") in (1, 2):
            ch, on = int(msg["ch"]), bool(msg.get("on"))
            names = [n for n in room.on if paths.get(n) == f"relay{ch}"]
            expect = 0.0 if on else sum(room.on[n] for n in names)
            a = Action("relay", {"ch": ch, "on": on}, names[0] if names else None, expect,
                       f"Relay {ch} -> {'nyala' if on else 'putus'} (manual)")
        elif msg.get("cmd") == "ir":
            ac = next((n for n, p in paths.items() if p == "ir"), None)
            a = Action("ir", {"code": "ac_off"}, ac, room.on.get(ac, 0.0), f"IR ac_off ({ac}) (manual)")
        else:
            return
        room.verifier.queue.append((a, None, 1))
        self.log(now, ruang, f"perintah manual: {a.label}")

    # ---- act + verify ---------------------------------------------------
    def _verify_and_send(self, now: float, room: Room) -> None:
        v = room.verifier
        p_now = room.last.p if room.last and room.last.power_ok else None
        out = v.check(now, p_now)
        if out:
            self._report(now, room, out)
        if v.current is None and v.queue:
            action, cmd_id, try_no = v.queue.pop(0)
            if cmd_id is None:
                self.cmd_n += 1
                cmd_id = f"c{self.cmd_n:04d}"
            v.current = Pending(action, cmd_id, try_no, now, p_now if p_now is not None else 0.0)
            self.bus.publish(C.topic(room.ruang, "perintah"), C.command(cmd_id, try_no, action.cmd, **action.args))
            self.store.add("commands", t=now, ruang=room.ruang, id=cmd_id, **{"try": try_no}, cmd=action.cmd,
                           args=json.dumps(action.args), appliance=action.appliance, expect_w=action.expect_w)
            self.log(now, room.ruang, f"kirim {cmd_id} coba {try_no}: {action.label}")

    def _report(self, now: float, room: Room, out: Outcome) -> None:
        c = out.pending
        msg = C.verif(c.cmd_id, c.try_no, c.action.expect_w, out.drop_w, out.result)
        self.bus.publish(C.topic(room.ruang, "status"), msg)
        self.store.add("verifications", t=now, ruang=room.ruang, id=c.cmd_id, **{"try": c.try_no},
                       expect_w=c.action.expect_w, drop_w=out.drop_w, ratio=msg["ratio"], result=out.result,
                       reason=out.reason)
        self.log(now, room.ruang, f"verifikasi {c.cmd_id} coba {c.try_no}: {out.result} "
                                  f"(turun {out.drop_w:.0f} / {c.action.expect_w:.0f} W, {out.reason})")
        if out.result == "ok":
            self._apply_known_change(now, room, c.action)
        if out.result == "fail":
            self._alert(now, room.ruang, "aksi", f"{c.action.label} gagal setelah {c.try_no} percobaan")

    def _apply_known_change(self, now: float, room: Room, action: Action) -> None:
        """Our verified command switched these loads off: update the list ourselves instead of
        waiting for the detector, which would merge back-to-back drops into one event."""
        paths = {n: p.path for n, p in self.model.profiles.items()}
        if action.cmd == "relay" and not action.args.get("on"):
            gone = [n for n in room.on if paths.get(n) == f"relay{action.args['ch']}"]
        elif action.cmd == "ir":
            gone = [action.appliance] if action.appliance in room.on else []
        else:
            gone = []
        for name in gone:
            room.saving[name] = (now, room.on.pop(name))
        room.detector.reset()

    def saved_wh(self, now: float, ruang: Optional[str] = None) -> float:
        """E_hemat = sum of P_i * t_i: closed periods in SQLite plus loads still kept off."""
        live = sum(w * (now - t0) / 3600.0 for r in self.rooms.values() if ruang in (None, r.ruang)
                   for t0, w in r.saving.values())
        return self.store.saved_wh(ruang) + live

    def _close_savings(self, now: float, room: Room, only: Optional[str] = None) -> None:
        for name in [n for n in room.saving if only is None or n == only]:
            t0, w = room.saving.pop(name)
            self.store.add("savings", t_start=t0, t_end=now, ruang=room.ruang, appliance=name, p_w=w,
                           wh=w * (now - t0) / 3600.0)

    def _alert(self, now: float, ruang: str, kind: str, message: str) -> None:
        self.store.add("alerts", t=now, ruang=ruang, kind=kind, message=message)
        self.log(now, ruang, f"PERINGATAN [{kind}] {message}")

    # ---- for the dashboard ----------------------------------------------
    def snapshot(self, now: float) -> dict:
        """Everything the dashboard shows, per room. Times are the gateway clock (epoch s live)."""
        return {"now": now, "wait_s": self.wait_s, "tariff": TARIFF_RP_KWH,
                "rooms": {r.ruang: self._room_view(now, r) for r in self.rooms.values()}}

    def _room_view(self, now: float, r: Room) -> dict:
        tel, cur = r.last, r.verifier.current
        paths = {n: p.path for n, p in self.model.profiles.items()}
        p_now = tel.p if tel and tel.power_ok else None

        pending = None
        if cur is not None:
            drop = (cur.p_before - p_now + cur.offset_w) if p_now is not None else 0.0
            exp = cur.action.expect_w
            pending = {"id": cur.cmd_id, "try": cur.try_no, "max_tries": r.verifier.max_tries,
                       "label": cur.action.label, "cmd": cur.action.cmd, "args": cur.action.args,
                       "appliance": cur.action.appliance, "expect_w": exp, "drop_w": max(drop, 0.0),
                       "ratio": max(drop, 0.0) / exp if exp >= 20 else None, "sent_t": cur.sent_t,
                       "elapsed_s": now - cur.sent_t, "window_s": r.verifier.window_s,
                       "acked": cur.acked_t is not None}

        # one row per command id: its first send, last try and latest verdict
        acts = []
        for cid, t0, cmd, args, appl, exp in self.store.rows(
                "SELECT id, MIN(t), cmd, args, appliance, expect_w FROM commands WHERE ruang=? "
                "GROUP BY id ORDER BY MIN(t) DESC LIMIT 6", (r.ruang,)):
            v = self.store.rows("SELECT result, try, ratio, drop_w FROM verifications WHERE id=? AND ruang=? "
                                "ORDER BY t DESC LIMIT 1", (cid, r.ruang))
            res, tr, ratio, drop = v[0] if v else (None, None, None, None)
            if cur is not None and cur.cmd_id == cid:
                res = "pending"
                tr = cur.try_no
            acts.append({"id": cid, "t": t0, "cmd": cmd, "args": json.loads(args), "appliance": appl,
                         "expect_w": exp, "result": res, "try": tr, "ratio": ratio, "drop_w": drop})
        finals = self.store.rows(
            "SELECT result FROM verifications v WHERE ruang=? AND result IN ('ok','fail')", (r.ruang,))

        appliances = []
        for name, prof in self.model.profiles.items():
            thr = self.model.threshold.get(name)
            score = r.last_score.get(name)
            if cur is not None and cur.action.appliance == name:
                status = "turning_off"
            elif name in r.on:
                status = "on"
            elif name in r.saving:
                status = "cut"
            else:
                status = "off"
            appliances.append({"name": name, "path": prof.path, "essential": prof.essential,
                               "power_w": r.on.get(name) or self.model.typical_w.get(name, prof.p_w),
                               "status": status, "anomaly": name in r.anomaly_open,
                               "score": score, "threshold": thr})

        step = max(1, -(-len(r.history) // 180))  # ceil, so at most 180 points
        hist = [(round(t, 1), round(p, 1)) for t, p in list(r.history)[::step]]
        alerts = [{"t": t, "kind": k, "message": m} for t, k, m in self.store.rows(
            "SELECT t, kind, message FROM alerts WHERE ruang=? ORDER BY t DESC LIMIT 5", (r.ruang,))]
        saved = self.saved_wh(now, r.ruang)
        return {
            "node": r.node_state,
            "power_w": p_now,
            "occupied": tel.occupied if tel else None,
            "radar": None if tel is None else {"ok": tel.radar_ok, "state": tel.radar_state,
                                               "mov_cm": tel.mov_cm, "sta_cm": tel.sta_cm},
            "relay": list(tel.relay) if tel else None,
            "mode": tel.mode if tel else None,
            "empty_since": r.decision.empty_since,
            "acted": r.decision.acted,
            "pending": pending,
            "queue": [{"cmd": a.cmd, "args": a.args, "appliance": a.appliance, "try": tr}
                      for a, _cid, tr in r.verifier.queue],
            "appliances": appliances,
            "history": hist,
            "actions": acts,
            "actions_ok": sum(1 for (x,) in finals if x == "ok"),
            "actions_total": len(finals),
            "alerts": alerts,
            "alerts_total": self.store.rows("SELECT COUNT(*) FROM alerts WHERE ruang=?", (r.ruang,))[0][0],
            "saved_wh": saved,
            "saved_rp": saved / 1000.0 * TARIFF_RP_KWH,
            "delivery_ratio": r.received / max(1, r.received + r.lost),
        }
