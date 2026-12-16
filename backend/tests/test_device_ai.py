"""AI untuk node fisik: pengenalan alat, verifikasi perintah, anomali, dan perintah dua arah."""

import math

import pytest

from app.device import DeviceStore, DeviceSyncRequest
from app.device_ai import DeviceAI

BASE = {"fridge", "led_lights", "workstation", "ac_split"}


@pytest.fixture(scope="module")
def ai() -> DeviceAI:
    return DeviceAI()


def meter(ai: DeviceAI, on: set, fault: bool = False) -> tuple:
    p, q = 2.5, 0.0
    for app, (ap, aq) in zip(ai.apps, ai._sig):
        if app.id in on:
            if fault and app.id == "ac_split":
                ap *= 1.28
                aq = ap * math.tan(math.acos(0.77))
            p, q = p + ap, q + aq
    return 220.0, round(math.hypot(p, q) / 220.0, 3), round(p, 1)


def recognized(ai: DeviceAI) -> set:
    return {a["id"] for a in ai.snapshot()["appliances"] if a["on"]}


def test_recognizes_each_switch_from_total_power_only(ai: DeviceAI) -> None:
    ai.reset()
    for on in (BASE, BASE | {"dispenser"}, BASE - {"fridge"}, {"fridge", "ac_split"}, {"fridge"}):
        ai.observe(*meter(ai, on), "PANTAU")
        assert recognized(ai) == on
        assert ai.snapshot()["anomaly"]["detected"] is False


@pytest.mark.parametrize("ac_turns_off,expected", [(True, "berhasil"), (False, "gagal")])
def test_verifies_ac_off_command(ai: DeviceAI, ac_turns_off: bool, expected: str) -> None:
    ai.reset()
    ai.observe(*meter(ai, {"fridge", "ac_split"}), "LEPAS ZONA")
    ai.observe(*meter(ai, {"fridge", "ac_split"}), "CEK IR")
    assert ai.snapshot()["verify"]["result"] == "menunggu"
    on = {"fridge"} if ac_turns_off else {"fridge", "ac_split"}
    ai.observe(*meter(ai, on), "HEMAT" if ac_turns_off else "IR GAGAL")
    assert ai.snapshot()["verify"]["result"] == expected
    assert ai.verdict()["ac_on"] is not ac_turns_off


def test_flags_abnormal_ac_and_recovers(ai: DeviceAI) -> None:
    ai.reset()
    ai.observe(*meter(ai, BASE), "PANTAU")
    ai.observe(*meter(ai, BASE, fault=True), "PANTAU")
    assert ai.snapshot()["anomaly"]["detected"] is True
    assert recognized(ai) == BASE  # tebakan terakhir dipertahankan
    ai.observe(*meter(ai, BASE), "PANTAU")
    assert ai.snapshot()["anomaly"]["detected"] is False


def payload(ai: DeviceAI, **extra) -> DeviceSyncRequest:
    v, i, p = meter(ai, BASE)
    return DeviceSyncRequest(
        fsm_state="PANTAU", zones_on=True, meter_source="simulasi", loads={k: True for k in BASE},
        v_rms=v, i_rms=i, p_watts=p, **extra,
    )


def test_command_resent_until_acknowledged(ai: DeviceAI) -> None:
    store = DeviceStore()
    assert store.send_command("fridge", False) is False  # alat belum tersambung
    store.update(payload(ai), None)
    assert store.reply(0)["ai"]["ac_on"] is True
    store.send_command("fridge", False)
    cmds = store.reply(0)["cmds"]
    assert [(c["key"], c["on"]) for c in cmds] == [("fridge", False)]
    assert store.reply(0)["cmds"] == cmds
    assert store.reply(cmds[0]["id"])["cmds"] == []


def test_ai_disabled_for_real_meter(ai: DeviceAI) -> None:
    store = DeviceStore()
    req = payload(ai)
    req.meter_source = "pzem"
    store.update(req, None)
    assert store.reply(0)["ai"] is None and store.snapshot()["ai"] is None


@pytest.mark.parametrize("volt", [200.0, 240.0])
def test_mains_voltage_change_is_not_mistaken_for_a_switch(ai: DeviceAI, volt: float) -> None:
    ai.reset()
    v, i, p = meter(ai, BASE)
    ai.observe(v, i, p, "PANTAU")
    k = (volt / 220.0) ** 2
    ai.observe(volt, round(i * volt / 220.0, 3), round(p * k, 1), "PANTAU")
    snap = ai.snapshot()
    assert recognized(ai) == BASE
    assert snap["anomaly"]["detected"] is False


def test_watts_shown_stay_as_measured(ai: DeviceAI) -> None:
    ai.reset()
    v, i, p = meter(ai, {"fridge", "ac_split"})
    k = (240.0 / 220.0) ** 2
    ai.observe(240.0, round(i * 240 / 220, 3), round(p * k, 1), "LEPAS ZONA")
    ai.observe(240.0, round(i * 240 / 220, 3), round(p * k, 1), "CEK IR")
    assert ai.snapshot()["verify"]["before_w"] == round(p * k)
