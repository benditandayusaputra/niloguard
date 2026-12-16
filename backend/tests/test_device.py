"""Physical ESP32 node endpoints: isolated from the simulation, with offline detection."""

from fastapi.testclient import TestClient

from app.device import OFFLINE_AFTER_S, DeviceStore, DeviceSyncRequest
from app.main import app, sim

REAL = {"occupancy_mode": "vacant", "ir_obstructed": True, "fsm_state": "PANTAU", "zones_on": True}


def test_never_connected_then_online_then_offline() -> None:
    now = [100.0]
    store = DeviceStore(clock=lambda: now[0])
    snap = store.snapshot()
    assert snap["connected"] is False and snap["ever_connected"] is False and snap["data"] is None

    store.update(DeviceSyncRequest(**REAL), "10.0.0.5")
    snap = store.snapshot()
    assert snap["connected"] is True and snap["ip"] == "10.0.0.5"

    now[0] += OFFLINE_AFTER_S + 1
    snap = store.snapshot()
    assert snap["connected"] is False and snap["ever_connected"] is True
    assert snap["data"]["fsm_state"] == "PANTAU"
    assert snap["events"][0]["text"] == "ESP32 terputus"


def test_events_only_on_change() -> None:
    store = DeviceStore()
    store.update(DeviceSyncRequest(**REAL), "10.0.0.5")
    before = len(store.snapshot()["events"])
    store.update(DeviceSyncRequest(**REAL), "10.0.0.5")
    assert len(store.snapshot()["events"]) == before
    store.update(DeviceSyncRequest(**{**REAL, "zones_on": False, "fsm_state": "LEPAS ZONA"}), "10.0.0.5")
    texts = [e["text"] for e in store.snapshot()["events"][:2]]
    assert texts == ["Status: LEPAS ZONA", "Zona dimatikan"]


def test_warmup_is_not_logged_as_motion() -> None:
    store = DeviceStore()
    store.update(DeviceSyncRequest(**{**REAL, "occupancy_mode": "moving", "pir_ready": False}), None)
    assert not any("gerakan" in e["text"] for e in store.snapshot()["events"])


def test_radar_loss_and_recovery_logged_once() -> None:
    store = DeviceStore()
    for ok in (True, False, False, True):
        store.update(DeviceSyncRequest(**{**REAL, "radar_ok": ok}), None)
    texts = [e["text"] for e in store.snapshot()["events"]]
    assert texts.count("Radar tidak mengirim data") == 1
    assert texts.count("Radar tersambung lagi") == 1


def test_physical_node_never_touches_simulation() -> None:
    with TestClient(app) as client:
        client.post("/api/occupancy", json={"mode": "moving"})
        client.post("/api/scenario", json={"ir_obstructed": False})
        # Endpoint baru, dan endpoint lama yang masih dipakai firmware sebelumnya.
        for url in ("/api/device/sync", "/api/wokwi/sync"):
            r = client.post(url, json=REAL)
            assert r.status_code == 200 and r.json()["ok"] is True
            assert sim.occupancy_mode == "moving"
            assert sim.ir_obstructed is False
        snap = client.get("/api/device").json()
        assert snap["connected"] is True
        assert snap["data"]["occupancy_mode"] == "vacant"
        assert snap["expected_url"].endswith("/api/device/sync")


def test_invalid_payload_rejected() -> None:
    with TestClient(app) as client:
        bad = {**REAL, "occupancy_mode": "terbang"}
        assert client.post("/api/device/sync", json=bad).status_code == 422
        assert client.post("/api/wokwi/sync", json=bad).status_code == 422
