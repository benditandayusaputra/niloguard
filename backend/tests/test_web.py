import time

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

import app.main as main
from app.access import MAX_TRIES_PER_IP, Access
from app.device import DeviceStore, DeviceSyncRequest
from app.history import FINE_S, History
from app.notify import Notice, Notifier, PushSubscription, SubscribeRequest, render

ALL_ON = {"ac_split": True, "fridge": True, "led_lights": True, "workstation": True, "dispenser": False, "exhaust_fan": False}
SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "x", "auth": "y"}}


def payload(**over):
    base = dict(occupancy_mode="moving", fsm_state="PANTAU", zones_on=True, meter_source="simulasi",
                radar_ok=True, ac_on=True, loads=ALL_ON, v_rms=220.0, i_rms=5.32, p_watts=1124.5, uptime_s=5)
    return DeviceSyncRequest(**{**base, **over})


class Clock:
    t = 100.0

    def __call__(self):
        return self.t


def store_with(history=None):
    clock, notices = Clock(), []
    return DeviceStore(clock=clock, history=history, on_notice=notices.append), clock, notices


def test_usage_adds_up_per_appliance():
    h = History()
    store, clock, _ = store_with(h)
    for _ in range(61):
        store.update(payload(), None)
        clock.t += 1.0
    now = time.time()
    out = h.query(now - 900, now + 1, [a.id for a in store.ai.apps])
    t = out["totals"]
    assert t["total"]["wh"] == pytest.approx(1124.5 * 60 / 3600, rel=1e-3)
    parts = sum(t[a.id]["wh"] for a in store.ai.apps) + t["other"]["wh"]
    assert parts == pytest.approx(t["total"]["wh"], rel=1e-3)
    assert t["ac_split"]["on_s"] == 60 and t["dispenser"]["on_s"] == 0
    assert sum(out["series"]["ac_split"]) == pytest.approx(t["ac_split"]["wh"], rel=1e-3)


def test_offline_gap_is_not_counted():
    h = History()
    store, clock, _ = store_with(h)
    store.update(payload(), None)
    clock.t += 3600
    store.update(payload(), None)
    now = time.time()
    assert h.query(now - 900, now + 1, [])["totals"]["total"]["wh"] == 0


def test_query_buckets_follow_wib_days_and_survive_fine_pruning():
    h = History()
    noon = 1_797_000_000
    midnight = (noon + 25200) // 86400 * 86400 - 25200
    h.record(60, {"total": 600.0}, now=midnight - 30)
    h.record(60, {"total": 1200.0}, now=midnight + 90)
    out = h.query(midnight - 6 * 86400, midnight + 3600, [])
    assert out["bucket_s"] == 86400 and midnight in out["buckets"]
    i = out["buckets"].index(midnight)
    assert out["series"]["total"][i - 1 : i + 1] == [10.0, 20.0]
    fine = h._db.execute("SELECT COUNT(*) FROM usage WHERE res = ?", (FINE_S,)).fetchone()[0]
    h.record(1, {"total": 1.0}, now=midnight + 20 * 3600)
    assert h._db.execute("SELECT COUNT(*) FROM usage WHERE res = ?", (FINE_S,)).fetchone()[0] <= fine


def test_history_survives_restart(tmp_path):
    h = History(str(tmp_path))
    h.record(10, {"total": 360.0})
    key = Notifier(h, "mailto:a@b.c").public_key
    again = History(str(tmp_path))
    now = time.time()
    assert again.query(now - 600, now + 1, [])["totals"]["total"]["wh"] == pytest.approx(1.0)
    assert Notifier(again, "mailto:a@b.c").public_key == key


def test_notice_when_room_empties_and_person_returns():
    store, clock, notices = store_with()
    store.update(payload(), None)
    clock.t += 1
    store.update(payload(), None)
    assert notices == []
    off = {**ALL_ON, "led_lights": False, "workstation": False}
    store.update(payload(fsm_state="LEPAS ZONA", zones_on=False, loads=off, p_watts=867.0, i_rms=4.6), None)
    msg = render(notices[0], {"led_lights"})
    assert msg == {"title": "Lampu LED mati", "body": "Dimatikan otomatis, ruangan kosong. Yang menyala sekarang: AC Split dan Kulkas Lab. Daya sekarang 867 W.", "tag": "led_lights"}
    assert render(notices[0], {"fridge"}) is None
    store.update(payload(), None)
    both = render([n for n in notices if n.changes][1], {"led_lights", "workstation"})
    assert both["title"] == "Lampu LED dan Workstation menyala" and both["body"].startswith("Ada orang lagi.")


def test_offline_notice_once_then_recovery():
    store, clock, notices = store_with()
    store.update(payload(), None)
    for _ in range(10):
        clock.t += 20
        store.tick()
    store.update(payload(), None)
    assert [n.problem[0] for n in notices] == ["Alat terputus", "Alat tersambung lagi"]


def test_ir_failure_and_anomaly_notice_once():
    store, clock, notices = store_with()
    for _ in range(3):
        store.update(payload(fsm_state="IR GAGAL", p_watts=1340.0, i_rms=6.6), None)
        clock.t += 1
    titles = [n.problem[0] for n in notices if n.problem]
    assert titles.count("Pemakaian listrik tidak wajar") <= 1
    assert render(Notice(problem=("a", "b")), {"ac_split"}) is None


def test_push_only_to_official_services():
    for url in ("http://fcm.googleapis.com/x", "https://evil.com/x", "https://fcm.googleapis.com.evil.com/x", "https://127.0.0.1/"):
        with pytest.raises(ValidationError):
            PushSubscription(endpoint=url, keys=SUB["keys"])
    PushSubscription(endpoint="https://web.push.apple.com/abc", keys=SUB["keys"])


def test_notifier_sends_filtered_message():
    sent = []
    n = Notifier(History(), "mailto:a@b.c", send=lambda **kw: sent.append(kw))
    n.subscribe(SubscribeRequest(subscription=SUB, topics=["ac_split"]))
    n.publish(Notice(changes=[("fridge", "Kulkas Lab", False)]))
    n.publish(Notice(changes=[("ac_split", "AC Split", True)], watts=900))
    n._pool.shutdown(wait=True)
    assert len(sent) == 1 and "AC Split menyala" in sent[0]["data"]


def test_access_pin_token_and_lockout():
    clock = Clock()
    a = Access("kunci", "123456", "s", clock=clock)
    assert a.device_ok("kunci") and not a.device_ok("x") and not a.device_ok(None)
    token = a.login("123456", "1.1.1.1")
    assert a.token_ok(token) and not a.token_ok(None) and not a.token_ok("9999999999.palsu")
    assert not Access("kunci", "654321", "s", clock=clock).token_ok(token)
    for _ in range(MAX_TRIES_PER_IP):
        assert a.login("0", "2.2.2.2") is None
    assert a.locked("2.2.2.2") and not a.locked("1.1.1.1")
    clock.t += 301
    assert not a.locked("2.2.2.2")
    clock.t += 31 * 86400
    assert not a.token_ok(token)


def test_public_server_requires_key_and_pin(monkeypatch):
    monkeypatch.setattr(main, "access", Access("kunci", "123456", "s"))
    body = payload().model_dump(exclude_none=True)
    with TestClient(main.app) as c:
        assert c.post("/api/device/sync", json=body).status_code == 401
        assert c.post("/api/wokwi/sync", json=body).status_code == 401
        assert c.post("/api/device/sync", json=body, headers={"X-Device-Key": "kunci"}).status_code == 200
        cmd = {"key": "fridge", "on": False}
        assert c.post("/api/device/command", json=cmd).status_code == 401
        assert c.post("/api/auth/pin", json={"pin": "0"}).status_code == 401
        token = c.post("/api/auth/pin", json={"pin": "123456"}).json()["token"]
        assert c.post("/api/device/command", json=cmd, headers={"X-Control-Token": token}).status_code == 200


def test_usage_endpoint_validates_range():
    now = time.time()
    with TestClient(main.app) as c:
        assert c.get("/api/usage", params={"start": now, "end": now - 10}).status_code == 422
        assert c.get("/api/usage", params={"start": 0, "end": now}).status_code == 422
        out = c.get("/api/usage", params={"start": now - 900, "end": now}).json()
        assert len(out["buckets"]) == len(out["series"]["ac_split"])


def test_public_mode_hides_home_ip():
    store = DeviceStore(public_url="https://contoh.id/")
    store.update(payload(), "203.0.113.9")
    snap = store.snapshot()
    assert snap["ip"] is None and "203.0.113.9" not in str(snap)
    assert snap["expected_url"] == "https://contoh.id/api/device/sync"


def test_web_notices_match_phone_notifications():
    store, clock, sent = store_with()
    store.update(payload(), None)
    assert store.snapshot()["notices"] == []
    clock.t += 1
    store.update(payload(loads={**ALL_ON, "fridge": False}, p_watts=1010.0), None)
    clock.t += 2
    first = store.snapshot()["notices"][0]
    assert first["title"] == render(sent[0], {"fridge"})["title"] == "Kulkas Lab mati"
    assert (first["topics"], first["tone"], first["age_s"]) == (["fridge"], "info", 2.0)
    clock.t += 60
    store.tick()
    clock.t += 1
    store.update(payload(), None)
    lost, back = store.snapshot()["notices"][-2:]
    assert (lost["title"], lost["tone"]) == ("Alat terputus", "danger")
    assert (back["title"], back["tone"]) == ("Alat tersambung lagi", "success")
    assert first["id"] < lost["id"] < back["id"]


def test_stale_power_is_not_mentioned():
    store, clock, notices = store_with()
    store.update(payload(), None)
    clock.t += 1
    off = {**ALL_ON, "led_lights": False, "workstation": False}
    store.update(payload(fsm_state="LEPAS ZONA", zones_on=False, loads=off), None)  # daya masih angka lama
    assert notices[0].watts is None
    assert store.snapshot()["notices"][0]["body"] == "Dimatikan otomatis, ruangan kosong. Yang menyala sekarang: AC Split dan Kulkas Lab."


def test_log_keeps_every_switch_with_its_cause():
    h = History()
    store, clock, _ = store_with(h)
    store.update(payload(), None)
    store.send_command("fridge", False)
    store.reply(0)
    clock.t += 1
    store.update(payload(loads={**ALL_ON, "fridge": False}, last_cmd=1), None)
    store.reply(1)
    clock.t += 1
    off = {k: False for k in ALL_ON}
    store.update(payload(fsm_state="LEPAS ZONA", zones_on=False, ac_on=False, occupancy_mode="vacant", loads=off, last_cmd=1), None)
    clock.t += 20
    store.tick()
    rows = [(r["kind"], r["text"], r["detail"]) for r in h.logs()["items"]]
    assert ("mati", "Kulkas Lab mati", "Lewat web") in rows
    assert ("mati", "AC Split mati", "Otomatis, ruangan kosong") in rows
    assert ("orang", "Tidak ada orang terdeteksi", "") in rows
    assert rows[0] == ("masalah", "ESP32 terputus", "")
    assert [r["text"] for r in h.logs(["mati"])["items"]].count("AC Split mati") == 1
    assert not any("Zona" in t or "Kipas/AC" in t for _, t, _ in rows)


def test_log_pages_and_filters():
    h = History()
    for i in range(5):
        h.add_log("nyala" if i % 2 else "mati", "info", f"k{i}", now=1000.0 + i)
    first = h.logs(limit=2)
    assert [r["text"] for r in first["items"]] == ["k4", "k3"] and first["more"]
    rest = h.logs(before=first["items"][-1]["id"], limit=10)
    assert [r["text"] for r in rest["items"]] == ["k2", "k1", "k0"] and not rest["more"]
    assert [r["text"] for r in h.logs(["nyala"], start=1002, end=1004)["items"]] == ["k3"]
    client = TestClient(main.app)
    assert client.get("/api/log?kind=mati&kind=nyala&limit=5").status_code == 200
    assert client.get("/api/log?kind=lain").status_code == 422
