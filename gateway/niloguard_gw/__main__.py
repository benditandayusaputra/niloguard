"""Command line.

  python -m niloguard_gw sim  [--scenario NAME] [--minutes N]   accelerated, no broker needed
  python -m niloguard_gw run  [--host H] ...                     live gateway on Mosquitto
  python -m niloguard_gw node [--host H] [--scenario NAME] ...   fake ESP32 on Mosquitto
"""

from __future__ import annotations

import argparse
import os
import sys
import time

from . import contract as C
from .bus import MemoryBus, MqttBus
from .fake_node import FakeNode, Scenario
from .gateway import Gateway
from .models import NilmModel, simulate_events
from .room_sim import DEFAULT_PROFILES, RoomSim
from .store import Store

AC, KULKAS, LAMPU, DISPENSER = (p.name for p in DEFAULT_PROFILES)

SCENARIOS = {
    "kelas-normal": "Kelas berjalan, lalu semua pergi dan lupa mematikan AC, lampu, dispenser.",
    "duduk-diam": "Orang duduk diam membaca: radar tetap mendeteksi, tidak ada aksi.",
    "ir-terhalang": "IR ke AC terhalang: ack datang tapi daya tidak turun, retry 2x lalu peringatan.",
    "ac-bermasalah": "Daya AC 25% di atas biasanya: Isolation Forest memberi peringatan perawatan.",
    "gateway-mati": "Gateway berhenti: node masuk mode cadangan dan bertindak sendiri setelah 30 menit kosong.",
}


def train(seed: int = 1) -> NilmModel:
    ev, lab = simulate_events(DEFAULT_PROFILES, 60, seed=seed)
    return NilmModel(DEFAULT_PROFILES).fit(ev, lab)


def _printer(t0: float):
    def log(now: float, ruang: str, msg: str) -> None:
        m, s = divmod(int(now - t0), 60)
        print(f"[{m:3d}:{s:02d}] {ruang}  {msg}", flush=True)
    return log


def build_sim(scenario: str, wait_s: float, db: str, log, t0: float = 0.0):
    """Gateway + fake node in one process on a MemoryBus. Returns (gateway, tick), where
    tick(t) advances one simulated second t; the gateway clock reads t0 + t."""
    bus = MemoryBus()
    sim = RoomSim(seed=3)
    if scenario == "ac-bermasalah":
        sim.loads[AC].scale = 1.25
    node = FakeNode(bus, "lab01", sim, Scenario(ir_blocked=scenario == "ir-terhalang"))
    gw = Gateway(bus, train(), Store(db), wait_s=wait_s, log=log)
    state = {"alive": True, "now": t0}

    def node_status(t: str, d: dict) -> None:
        if d.get("type") == "fallback" and not state["alive"]:
            log(state["now"], "lab01", f"node: mode cadangan {d.get('event')} ({d.get('reason')})")
    bus.subscribe(C.topic("lab01", "status"), node_status)

    def plan(t: int) -> None:
        if t == 5:
            node.set_presence(C.RADAR_BOTH)
            node.user_switch(KULKAS, True)
        if t == 30:
            node.user_switch(LAMPU, True)
        if t == 60:
            node.user_switch(AC, True)
        if t == 120:
            node.user_switch(DISPENSER, True)
        if scenario == "ac-bermasalah" and t in (400, 700, 1000):
            node.user_switch(AC, False)
        if scenario == "ac-bermasalah" and t in (500, 800, 1100):
            node.user_switch(AC, True)
        if t == 200:
            stays = scenario in ("duduk-diam", "ac-bermasalah")
            node.set_presence(C.RADAR_STILL if stays else C.RADAR_EMPTY)
        if scenario == "gateway-mati" and t == 150:
            state["alive"] = False
            log(state["now"], "lab01", "-- gateway dimatikan --")

    def tick(t: int) -> bool:
        """Returns False once the gateway is down."""
        now = t0 + t
        state["now"] = now
        plan(t)
        node.tick(now)
        if state["alive"]:
            gw.step(now)
        return state["alive"]

    gw.node = node
    return gw, tick


def simulate(scenario: str, minutes: float, wait_s: float, db: str, quiet: bool = False) -> Gateway:
    """Accelerated: one simulated second per loop, as fast as the CPU allows."""
    log = (lambda *a: None) if quiet else _printer(0.0)
    gw, tick = build_sim(scenario, wait_s, db, log)
    for t in range(int(minutes * 60)):
        tick(t)
    return gw


def summary(gw: Gateway, now: float) -> None:
    st = gw.store
    print("\nRingkasan")
    for kind, n in st.rows("SELECT kind, COUNT(*) FROM alerts GROUP BY kind"):
        print(f"  peringatan {kind}: {n}")
    for res, n in st.rows("SELECT result, COUNT(*) FROM verifications GROUP BY result"):
        print(f"  verifikasi {res}: {n}")
    print(f"  energi dihemat: {gw.saved_wh(now):.1f} Wh")
    for r in gw.rooms.values():
        print(f"  {r.ruang}: telemetri diterima {r.received}, hilang {r.lost}")
    print(f"  daya terakhir di PZEM: {gw.bus.log[-1][1].get('pzem', {}).get('p', '-') if gw.bus.log else '-'} W"
          if hasattr(gw.bus, "log") else "")


def _live(gw: Gateway, port: int):
    if not port:
        return None
    from .live import LiveServer
    srv = LiveServer(gw, port=port, token=os.environ.get("NG_DASH_TOKEN") or None).start()
    print(f"Feed dasbor: ws://0.0.0.0:{port}")
    return srv


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="niloguard_gw")
    sub = ap.add_subparsers(dest="mode", required=True)
    s = sub.add_parser("sim", help="simulasi dipercepat tanpa broker")
    s.add_argument("--scenario", choices=SCENARIOS, default="kelas-normal")
    s.add_argument("--minutes", type=float, default=0)
    s.add_argument("--wait", type=float, default=600, help="detik ruang kosong sebelum bertindak")
    s.add_argument("--db", default=":memory:")
    d = sub.add_parser("demo", help="simulasi waktu nyata + feed dasbor, tanpa broker")
    d.add_argument("--scenario", choices=SCENARIOS, default="kelas-normal")
    d.add_argument("--speed", type=float, default=1.0, help="detik simulasi per detik nyata")
    d.add_argument("--wait", type=float, default=60)
    d.add_argument("--db", default=":memory:")
    for name in ("run", "node"):
        p = sub.add_parser(name)
        p.add_argument("--host", default=os.environ.get("NG_MQTT_HOST", "localhost"))
        p.add_argument("--port", type=int, default=int(os.environ.get("NG_MQTT_PORT", "1883")))
        p.add_argument("--user", default=os.environ.get("NG_MQTT_USER"))
        p.add_argument("--password", default=os.environ.get("NG_MQTT_PASS"))
    sub.choices["run"].add_argument("--wait", type=float, default=600)
    sub.choices["run"].add_argument("--db", default="niloguard.db")
    for name in ("run", "demo"):
        sub.choices[name].add_argument("--ws-port", type=int, default=8770, help="feed dasbor (0 = mati)")
    sub.choices["node"].add_argument("--ruang", default="lab01")
    sub.choices["node"].add_argument("--scenario", choices=["normal", "ir-terhalang", "ac-bermasalah"],
                                     default="normal")
    a = ap.parse_args(argv)

    if a.mode == "sim":
        default_min = {"gateway-mati": 40, "ac-bermasalah": 20}.get(a.scenario, 25)
        print(f"Skenario {a.scenario}: {SCENARIOS[a.scenario]}\n")
        minutes = a.minutes or default_min
        gw = simulate(a.scenario, minutes, a.wait, a.db)
        summary(gw, minutes * 60)
        return 0

    if a.mode == "demo":
        t0 = time.time()
        log = _printer(t0)
        gw, tick = build_sim(a.scenario, a.wait, a.db, log, t0=t0)
        live = _live(gw, a.ws_port)
        print(f"Demo {a.scenario} x{a.speed:g}: {SCENARIOS[a.scenario]}")
        t = 0
        try:
            while True:
                alive = tick(t)
                if live and alive:
                    live.publish(gw.snapshot(t0 + t))
                t += 1
                time.sleep(1.0 / a.speed)
        except KeyboardInterrupt:
            return 0

    if a.mode == "run":
        bus = MqttBus(a.host, a.port, "ng-gateway", a.user, a.password)
        gw = Gateway(bus, train(), Store(a.db), wait_s=a.wait, log=_printer(time.time()))
        live = _live(gw, a.ws_port)
        bus.start()
        print(f"Gateway jalan, broker {a.host}:{a.port}. Ctrl+C untuk berhenti.")
        last_pub = 0.0
        try:
            while True:
                now = time.time()
                gw.step(now)
                if live and now - last_pub >= 1.0:
                    live.publish(gw.snapshot(now))
                    last_pub = now
                time.sleep(0.1)
        except KeyboardInterrupt:
            bus.stop()
        return 0

    if a.mode == "node":
        will = (C.topic(a.ruang, "node"), {"v": C.SCHEMA_V, "state": "offline"})
        bus = MqttBus(a.host, a.port, f"ng-node-{a.ruang}", a.user, a.password, will=will)
        bus.start()
        time.sleep(1.0)
        sim = RoomSim()
        if a.scenario == "ac-bermasalah":
            sim.loads[AC].scale = 1.25
        node = FakeNode(bus, a.ruang, sim, Scenario(ir_blocked=a.scenario == "ir-terhalang"))
        node.set_presence(C.RADAR_BOTH)
        for name in (KULKAS, LAMPU, AC):
            node.user_switch(name, True)
        print("Node palsu jalan. Ketik: kosong | ada | diam | on <alat> | off <alat>   (alat: ac kulkas lampu dispenser)")
        import threading
        names = {"ac": AC, "kulkas": KULKAS, "lampu": LAMPU, "dispenser": DISPENSER}

        def repl() -> None:
            for line in sys.stdin:
                w = line.split()
                if not w:
                    continue
                if w[0] in ("kosong", "ada", "diam"):
                    node.set_presence({"kosong": C.RADAR_EMPTY, "ada": C.RADAR_BOTH, "diam": C.RADAR_STILL}[w[0]])
                elif w[0] in ("on", "off") and len(w) > 1 and w[1] in names:
                    node.user_switch(names[w[1]], w[0] == "on")
        threading.Thread(target=repl, daemon=True).start()
        try:
            while True:
                node.tick(time.time())
                time.sleep(1.0)
        except KeyboardInterrupt:
            bus.stop()
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
