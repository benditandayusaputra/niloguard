"""State of the physical ESP32 node, kept fully separate from the web simulation."""

from __future__ import annotations

import socket
import time
from collections import deque
from typing import Any, Callable, Deque, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict

from .device_ai import AC_ID, DeviceAI
from .history import OTHER_ID, SAVED_ID, TOTAL_ID, History
from .notify import Notice, render

# Node mengirim data tiap 1 sampai 2 detik. Lewat dari batas ini dianggap terputus.
OFFLINE_AFTER_S = 8.0
OFFLINE_NOTICE_S = 60.0  # putus sebentar tidak perlu dikabarkan ke HP
MAX_GAP_S = OFFLINE_AFTER_S  # jeda lebih lama dari ini tidak dihitung sebagai pemakaian
MAX_EVENTS = 50
MAX_NOTICES = 10
PLN_TARIFF_IDR_PER_KWH = 1444.70
# Kalimat di halaman log. Panel alat tetap memakai nama status singkat dari ESP32.
STATE_LOG = {
    "PANTAU": ("sistem", "info", "Kembali memantau ruangan"),
    "TENGGANG": ("sistem", "info", "Hitung mundur dimulai, ruangan kosong"),
    "LEPAS ZONA": ("sistem", "info", "Relay memutus zona lampu"),
    "CEK IR": ("sistem", "info", "Perintah AC OFF dikirim, AI mengecek daya"),
    "HEMAT": ("sistem", "success", "Mode hemat aktif"),
    "IR GAGAL": ("masalah", "danger", "AC tidak mau mati, perintah sudah dikirim ulang"),
}
REASON_LOG = {"kosong": "Otomatis, ruangan kosong", "kembali": "Otomatis, ada orang lagi", "web": "Lewat web"}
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
    ir_block: Optional[bool] = None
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
    key: Literal["ac_split", "fridge", "led_lights", "exhaust_fan", "dispenser", "workstation", "ac_fault", "ir_block"]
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
    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        history: Optional[History] = None,
        on_notice: Optional[Callable[[Notice], None]] = None,
        public_url: str = "",
    ) -> None:
        self._clock = clock
        self._history = history
        self._on_notice = on_notice
        self._public_url = public_url.rstrip("/")
        self._notices: Deque[Dict[str, Any]] = deque(maxlen=MAX_NOTICES)
        # Dimulai dari jam server supaya id tetap naik walau backend dijalankan ulang.
        self._notice_id = int(time.time())
        self._offline_notified = False
        self._anomaly_notified = False
        self._verify_result: Optional[str] = None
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

    def _track_savings(self, new: Dict[str, Any], seconds: float) -> float:
        """Daya yang sedang dihemat (W), dibanding sebelum ruangan dikosongkan."""
        power = new.get("p_watts")
        if power is None:
            return 0.0
        if new["fsm_state"] not in SAVING_STATES:
            self._before_save_w = power
            return 0.0
        saved = max(0.0, (self._before_save_w or power) - power)
        self._saved_wh += saved * seconds / 3600.0
        return saved

    def _watts_by_appliance(self, power: float) -> Dict[str, float]:
        """Bagi daya total ke alat yang menurut AI menyala, sehingga jumlahnya tetap sama."""
        ai = self.ai.snapshot() if self._ai_usable() else None
        on = {a["id"]: float(a["watts"]) for a in ai["appliances"] if a["on"]} if ai else {}
        rated = sum(on.values())
        if not rated:
            return {OTHER_ID: power}
        if ai and ai["anomaly"]["detected"] and AC_ID in on and power > rated:
            return {**on, AC_ID: on[AC_ID] + power - rated}  # kelebihan daya milik AC yang boros
        return {key: w * power / rated for key, w in on.items()}

    def _record_usage(self, new: Dict[str, Any], seconds: float, saved_w: float) -> None:
        power = new.get("p_watts")
        if self._history is None or power is None or seconds <= 0:
            return
        watts = {TOTAL_ID: power, **self._watts_by_appliance(power)}
        if saved_w > 0:
            watts[SAVED_ID] = saved_w
        self._history.record(seconds, watts)

    def _notify(self, **kwargs: Any) -> None:
        notice = Notice(**kwargs)
        message = render(notice, notice.topics)
        if message:
            self._notice_id += 1
            self._notices.append(
                {**message, "id": self._notice_id, "tone": notice.tone, "topics": sorted(notice.topics), "at": self._clock()}
            )
        if self._on_notice:
            self._on_notice(notice)

    def _notify_changes(self, old: Dict[str, Any], new: Dict[str, Any]) -> None:
        before, after = old.get("loads"), new.get("loads")
        if before and after:
            names = {a.id: a.short_name for a in self.ai.apps}
            changes: List[tuple[str, str, bool]] = [
                (key, names[key], on) for key, on in after.items() if key in names and key in before and before[key] != on
            ]
            if changes:
                reason: Optional[Literal["kosong", "kembali", "web"]] = None
                if all(self._asked_from_web(key, on, new) for key, _, on in changes):
                    reason = "web"
                elif new["fsm_state"] in SAVING_STATES and not any(on for _, _, on in changes):
                    reason = "kosong"
                elif old.get("zones_on") is False and new["zones_on"]:
                    reason = "kembali"
                watts = new.get("p_watts") if self._power_followed(old, new, changes) else None
                still_on = [name for key, name in names.items() if after.get(key)]
                self._notify(changes=changes, reason=reason, watts=watts, still_on=still_on)
                for key, name, on in changes:
                    why = "web" if self._asked_from_web(key, on, new) else reason
                    self._keep("nyala" if on else "mati", "info", f"{name} {'menyala' if on else 'mati'}", REASON_LOG.get(why or "", ""))
        if new["fsm_state"] == "IR GAGAL" and old.get("fsm_state") != "IR GAGAL":
            self._notify(problem=("AC tidak mau mati", "Perintah OFF sudah dikirim ulang. Cek AC di ruangan."))

    def _asked_from_web(self, key: str, on: bool, new: Dict[str, Any]) -> bool:
        cmd = self._commands.get(key)
        return bool(cmd and cmd["on"] == on and cmd["id"] <= (new.get("last_cmd") or 0))

    def _log_verify(self) -> None:
        """Bukti dari AI bahwa AC benar mati, lengkap dengan daya sebelum dan sesudahnya."""
        ai = self.ai.snapshot() if self._ai_usable() else None
        verify = ai["verify"] if ai else None
        result = verify["result"] if verify else None
        if result == "berhasil" and self._verify_result != "berhasil":
            self._keep("sistem", "success", "AI memastikan AC sudah mati", f"{verify['before_w']} W menjadi {verify['after_w']} W")
        self._verify_result = result

    def _power_followed(self, old: Dict[str, Any], new: Dict[str, Any], changes: List[tuple[str, str, bool]]) -> bool:
        """ESP32 membaca daya sebelum relay bergerak, jadi data pertama bisa masih berisi daya lama."""
        before, after = old.get("p_watts"), new.get("p_watts")
        if before is None or after is None:
            return False
        rated = {a.id: a.rated_power_w for a in self.ai.apps}
        expected = sum(rated[key] if on else -rated[key] for key, _, on in changes)
        return abs((after - before) - expected) <= 0.5 * abs(expected)

    def _notify_anomaly(self) -> None:
        verdict = self._ai_verdict()
        detected = bool(verdict and verdict["anomaly"])
        if detected and not self._anomaly_notified:
            self._notify(problem=("Pemakaian listrik tidak wajar", "Daya lebih tinggi dari pola normal. Periksa AC."))
            self._keep("masalah", "danger", "Pemakaian listrik tidak wajar", "Daya lebih tinggi dari pola normal")
        self._anomaly_notified = detected

    def tick(self) -> None:
        """Dipanggil berkala supaya alat yang putus tetap ketahuan walau tidak ada yang membuka web."""
        self._refresh_online()
        if self._last_at is None or self._online or self._offline_notified:
            return
        if self._clock() - self._last_at >= OFFLINE_NOTICE_S:
            self._offline_notified = True
            self._notify(problem=("Alat terputus", "ESP32 berhenti mengirim data. Cek listrik dan WiFi-nya."))

    def _keep(self, kind: str, level: str, text: str, detail: str = "") -> None:
        """Simpan ke halaman log. Tidak hilang saat server dijalankan ulang."""
        if self._history:
            self._history.add_log(kind, level, text, detail)

    def _log(self, level: str, text: str, kind: Optional[str] = "sistem") -> None:
        """Catat di panel alat. kind None berarti tidak ikut ke halaman log."""
        if kind:
            self._keep(kind, level, text)
        self._event_id += 1
        self._events.appendleft(
            {"id": self._event_id, "time": time.strftime("%H:%M:%S"), "level": level, "text": text}
        )

    def _refresh_online(self) -> None:
        if self._online and self._last_at is not None and self._clock() - self._last_at > OFFLINE_AFTER_S:
            self._online = False
            self._log("danger", "ESP32 terputus", "masalah")

    def update(self, req: DeviceSyncRequest, ip: Optional[str]) -> None:
        self._refresh_online()
        new = req.model_dump()
        old = self._data or {}

        if not self._online:
            self._log("success", "ESP32 tersambung" if self._public_url or not ip else f"ESP32 tersambung dari {ip}")
            self._commands.clear()
            self.ai.reset()
        elif new["uptime_s"] is not None and old.get("uptime_s") is not None and new["uptime_s"] < old["uptime_s"]:
            self._log("warning", "ESP32 menyala ulang")
            self._commands.clear()
            self.ai.reset()

        mode = new["occupancy_mode"]
        # Selama pemanasan PIR, "moving" hanya nilai aman bawaan, bukan deteksi.
        if mode and mode != old.get("occupancy_mode") and new["pir_ready"] is not False:
            self._log("info", OCCUPANCY_TEXT[mode], "orang")
        if new["radar_ok"] is False and old.get("radar_ok") is not False:
            self._log("danger", "Radar tidak mengirim data", "masalah")
        elif new["radar_ok"] and old.get("radar_ok") is False:
            self._log("success", "Radar tersambung lagi")
        if new["zones_on"] is not None and old.get("zones_on") is not None and new["zones_on"] != old["zones_on"]:
            level, text = ("success", "Zona dinyalakan") if new["zones_on"] else ("warning", "Zona dimatikan")
            self._log(level, text, None if new["loads"] else "sistem")  # dengan loads, tiap alat dicatat sendiri
        if new["ac_on"] is not None and old.get("ac_on") is not None and new["ac_on"] != old["ac_on"]:
            self._log("info" if new["ac_on"] else "success", f"Kipas/AC {'menyala' if new['ac_on'] else 'mati'}",
                      None if new["loads"] else ("nyala" if new["ac_on"] else "mati"))
        if new["fsm_state"] and new["fsm_state"] != old.get("fsm_state"):
            self._log("danger" if new["fsm_state"] == "IR GAGAL" else "info", f"Status: {new['fsm_state']}", None)
            if old:
                self._keep(*STATE_LOG.get(new["fsm_state"], ("sistem", "info", f"Status: {new['fsm_state']}")))

        now = self._clock()
        was_online = self._online
        seconds = now - self._last_at if was_online and self._last_at is not None else 0.0
        saved_w = self._track_savings(new, seconds) if was_online else 0.0
        self._command_id = max(self._command_id, req.last_cmd or 0)  # backend baru dijalankan ulang
        self._data = new
        self._ip = ip
        self._last_at = now
        self._online = True
        if self._ai_usable() and None not in (req.v_rms, req.i_rms, req.p_watts):
            self.ai.observe(req.v_rms, req.i_rms, req.p_watts, req.fsm_state)
        self._record_usage(new, min(seconds, MAX_GAP_S), saved_w)
        if was_online:
            self._notify_changes(old, new)
            self._log_verify()
            self._notify_anomaly()
        elif self._offline_notified:
            self._offline_notified = False
            self._notify(problem=("Alat tersambung lagi", "Data dari ESP32 sudah masuk."), solved=True)

    def snapshot(self, port: int = 8000) -> Dict[str, Any]:
        self._refresh_online()
        base = self._public_url or f"http://{lan_ip() or 'IP-LAPTOP'}:{port}"
        return {
            "connected": self._online,
            "ever_connected": self._data is not None,
            "seconds_since": None if self._last_at is None else round(self._clock() - self._last_at, 1),
            "offline_after_s": OFFLINE_AFTER_S,
            "ip": None if self._public_url else self._ip,  # web publik: jangan tampilkan IP rumah
            "public": bool(self._public_url),
            "expected_url": f"{base}/api/device/sync",
            "data": self._data,
            "events": list(self._events),
            # Untuk pemberitahuan di dalam web. Isinya sama dengan notifikasi HP.
            "notices": [
                {**{k: v for k, v in n.items() if k != "at"}, "age_s": round(self._clock() - n["at"], 1)} for n in self._notices
            ],
            "ai": self.ai.snapshot() if self._ai_usable() else None,
            "saved_wh": round(self._saved_wh, 2),
            "saved_idr": round(self._saved_wh / 1000.0 * PLN_TARIFF_IDR_PER_KWH, 2),
        }
