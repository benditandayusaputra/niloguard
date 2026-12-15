import json

import pytest

from niloguard_gw import contract as C
from niloguard_gw.__main__ import AC, DISPENSER, KULKAS, LAMPU, simulate, train
from niloguard_gw.bus import MemoryBus, topic_matches
from niloguard_gw.control import Action, Pending, Verifier
from niloguard_gw.events import EventDetector
from niloguard_gw.fake_node import FakeNode, Scenario
from niloguard_gw.gateway import Gateway
from niloguard_gw.room_sim import RoomSim


@pytest.fixture(scope="module")
def model():
    return train()


def results(gw):
    return [r[0] for r in gw.store.rows("SELECT result FROM verifications ORDER BY t")]


def alerts(gw, kind):
    return gw.store.rows("SELECT message FROM alerts WHERE kind=?", (kind,))


# ---- contract -------------------------------------------------------------

def test_topic_wildcards():
    assert topic_matches("niloguard/+/telemetri", "niloguard/lab01/telemetri")
    assert not topic_matches("niloguard/+/telemetri", "niloguard/lab01/status")
    assert topic_matches("niloguard/#", "niloguard/gateway/hb")


def test_telemetry_fits_node_buffer():
    bus = MemoryBus()
    FakeNode(bus).tick(0.0)
    t, payload = next((t, p) for t, p in bus.log if t.endswith("/telemetri"))
    assert len(json.dumps(payload, separators=(",", ":"))) < 512  # PubSubClient setBufferSize(512)


def test_null_reading_is_not_power():
    tel = C.parse_telemetry({"v": 1, "seq": 1, "pzem": {"ok": False, "v": None, "i": None, "p": None},
                             "radar": {"ok": True, "state": 0}, "relay": [True, True]})
    assert not tel.power_ok and tel.q is None and tel.occupied is False


def test_wrong_schema_rejected():
    with pytest.raises(C.ContractError):
        C.parse_telemetry({"v": 2, "seq": 1})


# ---- sense / think ------------------------------------------------------------

def test_detector_needs_20w_and_3s_stable():
    det = EventDetector()
    out = [det.feed(t, p, 0, 1) for t, p in enumerate([100] * 5 + [110] * 5 + [150] * 5)]
    evs = [e for e in out if e]
    # +10 W is below the threshold, so it is absorbed into the baseline: the event is +40 W
    assert len(evs) == 1 and evs[0].dp == pytest.approx(40, abs=1) and evs[0].settle_s == 0


def test_ac_ramp_is_one_event_with_settle_time():
    sim, det = RoomSim(seed=1), EventDetector()
    evs = []
    for t in range(80):
        if t == 10:
            sim.set(AC, True)
        r = sim.step()
        q = max((r["v"] * r["i"]) ** 2 - r["p"] ** 2, 0) ** 0.5
        e = det.feed(t, r["p"], q, r["pf"])
        evs += [e] if e else []
    assert len(evs) == 1 and evs[0].settle_s >= 15


def test_occupied_room_never_acts(model):
    gw = simulate("duduk-diam", 25, 600, ":memory:", quiet=True)
    assert gw.store.rows("SELECT COUNT(*) FROM commands")[0][0] == 0


# ---- act / verify -------------------------------------------------------------

def test_empty_room_switches_off_and_verifies(model):
    gw = simulate("kelas-normal", 25, 600, ":memory:", quiet=True)
    cmds = gw.store.rows("SELECT cmd, args, t FROM commands ORDER BY t")
    assert [c[0] for c in cmds] == ["relay", "relay", "ir"]
    assert cmds[0][2] >= 200 + 600  # waited the full empty period
    assert results(gw) == ["ok", "ok", "ok"]
    assert gw.rooms["lab01"].on.keys() == {KULKAS}  # fridge is essential, untouched
    assert gw.saved_wh(25 * 60) > 100


def test_blocked_ir_retries_twice_then_alerts(model):
    gw = simulate("ir-terhalang", 25, 600, ":memory:", quiet=True)
    assert results(gw) == ["ok", "ok", "retry", "retry", "fail"]
    tries = gw.store.rows("SELECT id, try FROM commands WHERE cmd='ir' ORDER BY t")
    assert [t for _, t in tries] == [1, 2, 3] and len({i for i, _ in tries}) == 1
    assert len(alerts(gw, "aksi")) == 1


def test_missing_ack_counts_as_a_try():
    v = Verifier()
    a = Action("ir", {"code": "ac_off"}, AC, 742, "IR")
    v.current = Pending(a, "c1", 1, sent_t=0.0, p_before=900)
    assert v.check(4.9, 900) is None
    out = v.check(5.0, 900)
    assert out.result == "retry" and v.queue[0][1:] == ("c1", 2)


def test_other_appliance_during_window_does_not_fool_verifier():
    v = Verifier()
    a = Action("ir", {"code": "ac_off"}, AC, 742, "IR")
    v.current = Pending(a, "c1", 1, sent_t=0.0, p_before=900)
    v.on_ack("c1", 1, True, 1.0)
    v.explain(-115)  # fridge compressor stopped meanwhile
    assert v.check(119, 900 - 115 - 100) is None  # only 100 W came from the AC
    assert v.check(120, 900 - 115 - 100).result == "retry"


# ---- anomaly -------------------------------------------------------------------

def test_degraded_ac_alerts_once(model):
    gw = simulate("ac-bermasalah", 20, 600, ":memory:", quiet=True)
    msgs = alerts(gw, "anomali")
    assert len(msgs) == 1 and "AC" in msgs[0][0]


def test_healthy_room_has_no_anomaly_alert(model):
    gw = simulate("kelas-normal", 25, 600, ":memory:", quiet=True)
    assert alerts(gw, "anomali") == []


# ---- fast calibration ---------------------------------------------------------------

def test_enroll_new_appliance_from_one_recording(model):
    from niloguard_gw.room_sim import DEFAULT_PROFILES, ApplianceProfile
    kipas = ApplianceProfile("Kipas angin", 55, 0.9, rise_s=3, fall_s=4)
    sim = RoomSim(DEFAULT_PROFILES + [kipas], seed=4)
    det, got = EventDetector(), []
    for t in range(30):  # proposal: 10 s recording; 30 s here covers the 3 s stability rule
        if t == 5:
            sim.set("Kipas angin", True)
        r = sim.step()
        q = max((r["v"] * r["i"]) ** 2 - r["p"] ** 2, 0) ** 0.5
        e = det.feed(t, r["p"], q, r["pf"])
        got += [e] if e else []
    model.enroll("Kipas angin", got[0])
    sim2, det2, hits = RoomSim(DEFAULT_PROFILES + [kipas], seed=9), EventDetector(), []
    for t in range(200):
        if t % 40 == 5:
            sim2.set("Kipas angin", not sim2.is_on("Kipas angin"))
        r = sim2.step()
        q = max((r["v"] * r["i"]) ** 2 - r["p"] ** 2, 0) ** 0.5
        e = det2.feed(t, r["p"], q, r["pf"])
        if e:
            hits.append(model.predict(e).appliance == "Kipas angin")
    assert len(hits) >= 4 and sum(hits) / len(hits) >= 0.8


# ---- robustness ---------------------------------------------------------------------

def test_duplicate_and_lost_messages(model):
    bus = MemoryBus()
    gw = Gateway(bus, model)
    node = FakeNode(bus, scenario=Scenario(drop_every=10))
    for t in range(100):
        node.tick(float(t))
        gw.step(float(t))
    bus.publish("niloguard/lab01/telemetri", bus.log[-1][1] if bus.log[-1][0].endswith("telemetri") else
                next(p for t, p in reversed(bus.log) if t.endswith("telemetri")))
    room = gw.rooms["lab01"]
    gw.step(100.0)
    # seq 10..90 lost (9); seq 100 was lost too but nothing came after it yet
    assert room.lost == 9 and room.received == 90


def test_last_will_raises_alert(model):
    bus = MemoryBus()
    gw = Gateway(bus, model)
    node = FakeNode(bus)
    node.tick(0)
    gw.step(0)
    bus.drop(node.client_id)
    gw.step(1)
    assert gw.rooms["lab01"].node_state == "offline" and alerts(gw, "node")


def test_radar_fault_never_acts(model):
    bus = MemoryBus()
    gw = Gateway(bus, model, wait_s=10)
    node = FakeNode(bus, scenario=Scenario(radar_fault=True))
    node.user_switch(AC, True)
    for t in range(200):
        node.tick(float(t))
        gw.step(float(t))
    assert gw.store.rows("SELECT COUNT(*) FROM commands")[0][0] == 0


def test_fallback_acts_after_30_min_without_gateway(model):
    gw = simulate("gateway-mati", 40, 600, ":memory:", quiet=True)
    status = [p for t, p in gw.bus.log if t.endswith("/status") and p.get("type") == "fallback"]
    assert [s["event"] for s in status] == ["enter", "action"]
    last = next(p for t, p in reversed(gw.bus.log) if t.endswith("/telemetri"))
    assert last["relay"] == [False, False] and last["mode"] == "fallback"
    assert last["pzem"]["p"] < 150  # only the fridge left


def test_person_returning_turns_lamp_back_on(model):
    bus = MemoryBus()
    gw = Gateway(bus, model, wait_s=60)
    node = FakeNode(bus)
    node.set_presence(C.RADAR_BOTH)
    for t in range(400):
        if t in (5, 15, 25):
            node.user_switch((KULKAS, LAMPU, DISPENSER)[t // 10], True)
        if t == 40:
            node.set_presence(C.RADAR_EMPTY)
        if t == 300:
            node.set_presence(C.RADAR_MOVING)
        node.tick(float(t))
        gw.step(float(t))
    assert node.relay == [True, False]  # lamp back, sockets stay off
    assert gw.store.rows("SELECT COUNT(*) FROM savings")[0][0] >= 1


# ---- dashboard feed -----------------------------------------------------------------

def test_snapshot_is_json_and_tracks_verification(model):
    from niloguard_gw.__main__ import build_sim
    gw, tick = build_sim("ir-terhalang", 60, ":memory:", lambda *a: None, t0=1_797_350_000)
    for t in range(300):
        tick(t)
    snap = json.loads(json.dumps(gw.snapshot(1_797_350_299)))
    r = snap["rooms"]["lab01"]
    assert r["pending"]["cmd"] == "ir" and r["pending"]["acked"]
    assert [a["result"] for a in r["actions"]] == ["pending", "ok", "ok"]
    assert r["actions_ok"] == 2 and r["saved_wh"] > 0 and len(r["history"]) <= 181


def test_manual_command_queues_behind_inflight_and_is_verified(model):
    bus = MemoryBus()
    gw = Gateway(bus, model, wait_s=10_000)
    node = FakeNode(bus)
    node.set_presence(C.RADAR_BOTH)
    for t in range(120):
        if t in (5, 25):
            node.user_switch((KULKAS, DISPENSER)[t // 20], True)
        if t == 60:
            gw.manual("lab01", {"cmd": "relay", "ch": 2, "on": False})
            gw.manual("lab01", {"cmd": "relay", "ch": 1, "on": False})
        if t == 61:
            assert [q["args"]["ch"] for q in gw.snapshot(t)["rooms"]["lab01"]["queue"]] == [1]
        node.tick(float(t))
        gw.step(float(t))
    assert node.relay == [False, False]
    assert results(gw) == ["ok", "ok"]
    drop = gw.store.rows("SELECT drop_w FROM verifications ORDER BY t")[0][0]
    assert drop > 300  # dispenser really went off


def test_live_server_reports_busy_port(model):
    import socket
    from niloguard_gw.live import LiveServer
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    s.listen()
    port = s.getsockname()[1]
    try:
        with pytest.raises(OSError, match="port"):
            LiveServer(Gateway(MemoryBus(), model), host="127.0.0.1", port=port).start()
    finally:
        s.close()
