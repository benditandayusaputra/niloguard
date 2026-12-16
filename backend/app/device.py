"""State of the physical ESP32 node, kept fully separate from the web simulation."""

from __future__ import annotations

import socket
import time
from collections import deque
from typing import Any, Callable, Deque, Dict, Literal, Optional

from pydantic import BaseModel, ConfigDict

from .device_ai import DeviceAI

# Node mengirim data tiap 1 sampai 2 detik. Lewat dari batas ini dianggap terputus.
OFFLINE_AFTER_S = 8.0
MAX_EVENTS = 50
PLN_TARIFF_IDR_PER_KWH = 1444.70
SAVING_STATES = ("LEPAS ZONA", "CEK IR", "HEMAT", "IR GAGAL")

OCCUPANCY_TEXT = {
    "moving": "Ada gerakan terdeteksi",
    "static_seated": "Orang duduk diam terdeteksi",
    "vacant": "Tidak ada orang terdeteksi",
}


class DeviceSyncRequest(BaseModel):
    """Payload firmware ESP32. Semua opsional supaya firmware lama tetap diterima."""

    model_config = ConfigDict(extra="ignore")

    occupancy_mode: Optional[Literal["moving", "static_seated", "vacant"]] = None
    ir_obstructed: Optional[bool] = None
    fsm_state: Optional[str] = None
    zones_on: Optional[bool] = None
    presence_sensor: Optional[str] = None
    meter_source: Optional[str] = None
    pir_ready: Optional[bool] = None
    radar_ok: Optional[bool] = None
    distance_cm: Optional[int] = None
    ac_on: Optional[bool] = None
    ac_fault: Optional[bool] = None
    loads: Optional[Dict[str, bool]] = None
    decided_by: Optional[str] = None
    last_cmd: Optional[int] = None
    ir_learned: Optional[bool] = None
    grace_ms: Optional[int] = None
    grace_left_ms: Optional[int] = None
    uptime_s: Optional[int] = None
    rssi: Optional[int] = None
    v_rms: Optional[float] = None
    i_rms: Optional[float] = None
    p_watts: Optional[float] = None
    q_var: Optional[float] = None
    pf: Optional[float] = None
    freq_hz: Optional[float] = None
    energy_kwh: Optional[float] = None


class DeviceCommandRequest(BaseModel):
    key: Literal["ac_split", "fridge", "led_lights", "exhaust_fan", "dispenser", "workstation", "ac_fault"]
    on: bool


def is_physical_node_payload(payload: Dict[str, Any]) -> bool:
    """Firmware fisik selalu mengirim dua field ini, sketch Wokwi tidak."""
    return "fsm_state" in payload and "zones_on" in payload


def lan_ip() -> Optional[str]:
    """IP laptop di jaringan lokal. connect() pada UDP tidak mengirim paket apa pun."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))
            return str(s.getsockname()[0])
        except OSError:
            return None


class DeviceStore:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._data: Optional[Dict[str, Any]] = None
        self._ip: Optional[str] = None
        self._last_at: Optional[float] = None
        self._online = False
        self._events: Deque[Dict[str, Any]] = deque(maxlen=MAX_EVENTS)
        self._event_id = 0
        self._commands: Dict[str, Dict[str, Any]] = {}
        self._command_id = 0
        self._before_save_w: Optional[float] = None
        self._saved_wh = 0.0
        self.ai = DeviceAI()

    def send_command(self, key: str, on: bool) -> bool:
        """Antre perintah untuk ESP32. Diambil alat pada pengiriman data berikutnya."""
        self._refresh_online()
        if not self._online:
            return False
        self._command_id += 1
        self._commands[key] = {"id": self._command_id, "key": key, "on": on}
        return True

    def reply(self, last_cmd: Optional[int]) -> Dict[str, Any]:
        """Balasan untuk ESP32: hasil AI dan perintah yang belum diterima."""
        done = last_cmd or 0
        self._commands = {k: c for k, c in self._commands.items() if c["id"] > done}
        pending = sorted(self._commands.values(), key=lambda c: c["id"])
        return {"ok": True, "ai": self._ai_verdict(), "cmds": pending}

    def _ai_usable(self) -> bool:
        # Model dilatih dengan beban contoh. Beban asli lewat PZEM perlu dilatih dulu.
        return self._data is not None and self._data.get("meter_source") == "simulasi" and self._data.get("loads") is not None

    def _ai_verdict(self) -> Optional[Dict[str, Any]]:
        return self.ai.verdict() if self._ai_usable() else None

    def _track_savings(self, new: Dict[str, Any], seconds: float) -> None:
        power = new.get("p_watts")
        if power is None:
            return
        if new["fsm_state"] not in SAVING_STATES:
            self._before_save_w = power
        elif self._before_save_w is not None:
            self._saved_wh += max(0.0, self._before_save_w - power) * seconds / 3600.0

    def _log(self, level: str, text: str) -> None:
        self._event_id += 1
        self._events.appendleft(
            {"id": self._event_id, "time": time.strftime("%H:%M:%S"), "level": level, "text": text}
        )

    def _refresh_online(self) -> None:
        if self._online and self._last_at is not None and self._clock() - self._last_at > OFFLINE_AFTER_S:
            self._online = False
            self._log("danger", "ESP32 terputus")

    def update(self, req: DeviceSyncRequest, ip: Optional[str]) -> None:
        self._refresh_online()
        new = req.model_dump()
        old = self._data or {}

        if not self._online:
            self._log("success", f"ESP32 tersambung dari {ip or 'alamat tidak diketahui'}")
            self._commands.clear()
            self.ai.reset()
        elif new["uptime_s"] is not None and old.get("uptime_s") is not None and new["uptime_s"] < old["uptime_s"]:
            self._log("warning", "ESP32 menyala ulang")
            self._commands.clear()
            self.ai.reset()

        mode = new["occupancy_mode"]
        # Selama pemanasan PIR, "moving" hanya nilai aman bawaan, bukan deteksi.
        if mode and mode != old.get("occupancy_mode") and new["pir_ready"] is not False:
            self._log("info", OCCUPANCY_TEXT[mode])
        if new["radar_ok"] is False and old.get("radar_ok") is not False:
            self._log("danger", "Radar tidak mengirim data")
        elif new["radar_ok"] and old.get("radar_ok") is False:
            self._log("success", "Radar tersambung lagi")
        if new["zones_on"] is not None and old.get("zones_on") is not None and new["zones_on"] != old["zones_on"]:
            self._log(*(("success", "Zona dinyalakan") if new["zones_on"] else ("warning", "Zona dimatikan")))
        if new["ac_on"] is not None and old.get("ac_on") is not None and new["ac_on"] != old["ac_on"]:
            self._log("info" if new["ac_on"] else "success", f"Kipas/AC {'menyala' if new['ac_on'] else 'mati'}")
        if new["fsm_state"] and new["fsm_state"] != old.get("fsm_state"):
            self._log("danger" if new["fsm_state"] == "IR GAGAL" else "info", f"Status: {new['fsm_state']}")

        now = self._clock()
        if self._online and self._last_at is not None:
            self._track_savings(new, now - self._last_at)
        self._command_id = max(self._command_id, req.last_cmd or 0)  # backend baru dijalankan ulang
        self._data = new
        self._ip = ip
        self._last_at = now
        self._online = True
        if self._ai_usable() and None not in (req.v_rms, req.i_rms, req.p_watts):
            self.ai.observe(req.v_rms, req.i_rms, req.p_watts, req.fsm_state)

    def snapshot(self, port: int = 8000) -> Dict[str, Any]:
        self._refresh_online()
        host = lan_ip()
        return {
            "connected": self._online,
            "ever_connected": self._data is not None,
            "seconds_since": None if self._last_at is None else round(self._clock() - self._last_at, 1),
            "offline_after_s": OFFLINE_AFTER_S,
            "ip": self._ip,
            "expected_url": f"http://{host or 'IP-LAPTOP'}:{port}/api/device/sync",
            "data": self._data,
            "events": list(self._events),
            "ai": self.ai.snapshot() if self._ai_usable() else None,
            "saved_wh": round(self._saved_wh, 2),
            "saved_idr": round(self._saved_wh / 1000.0 * PLN_TARIFF_IDR_PER_KWH, 2),
        }
