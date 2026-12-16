"""Notifikasi ke HP lewat Web Push saat alat menyala, mati, atau bermasalah."""

from __future__ import annotations

import base64
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Literal, Optional, Sequence, Tuple
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02
from pydantic import BaseModel, Field, field_validator
from pywebpush import WebPushException, webpush

from .history import History

log = logging.getLogger("niloguard.notify")

PROBLEM = "masalah"
Topic = Literal["ac_split", "fridge", "led_lights", "exhaust_fan", "dispenser", "workstation", "masalah"]
MAX_SUBS = 300
# Server hanya boleh mengirim ke layanan push resmi, bukan ke alamat sembarang.
PUSH_HOSTS = ("fcm.googleapis.com", "web.push.apple.com", "push.services.mozilla.com", "notify.windows.com")


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSubscription(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _official_host(cls, v: str) -> str:
        url = urlsplit(v)
        host = url.hostname or ""
        if url.scheme != "https" or not any(host == h or host.endswith("." + h) for h in PUSH_HOSTS):
            raise ValueError("layanan push tidak dikenal")
        return v


class SubscribeRequest(BaseModel):
    subscription: PushSubscription
    topics: List[Topic] = Field(max_length=7)


class UnsubscribeRequest(BaseModel):
    endpoint: str = Field(max_length=1000)


@dataclass
class Notice:
    """Satu kejadian. `changes` disaring per pelanggan, `problem` hanya untuk topik masalah."""

    changes: Sequence[Tuple[str, str, bool]] = field(default_factory=list)  # (id, nama, menyala)
    reason: Optional[Literal["kosong", "kembali", "web"]] = None
    still_on: Sequence[str] = ()  # semua alat yang menyala setelah perubahan
    watts: Optional[float] = None
    problem: Optional[Tuple[str, str]] = None  # (judul, isi)
    solved: bool = False  # kabar baik di topik masalah, misalnya alat tersambung lagi

    @property
    def topics(self) -> set[str]:
        return {PROBLEM} if self.problem else {c[0] for c in self.changes}

    @property
    def tone(self) -> Literal["danger", "success", "info"]:
        if self.problem:
            return "success" if self.solved else "danger"
        return "success" if self.reason == "kosong" else "info"


def _names(items: Sequence[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} dan {items[-1]}"


def render(notice: Notice, topics: set[str]) -> Optional[Dict[str, str]]:
    """Teks notifikasi untuk satu pelanggan, atau None kalau tidak ada yang dia ikuti."""
    if notice.problem:
        title, body = notice.problem
        return {"title": title, "body": body, "tag": PROBLEM} if PROBLEM in topics else None
    mine = [c for c in notice.changes if c[0] in topics]
    if not mine:
        return None
    on = [name for _, name, is_on in mine if is_on]
    off = [name for _, name, is_on in mine if not is_on]
    title = ", ".join(([f"{_names(off)} mati"] if off else []) + ([f"{_names(on)} menyala"] if on else []))
    lead = {"kosong": "Dimatikan otomatis, ruangan kosong. ", "kembali": "Ada orang lagi. ", "web": "Diatur lewat web. "}.get(notice.reason or "", "")
    now_on = f"Yang menyala sekarang: {_names(notice.still_on)}. " if notice.still_on else "Semua alat mati. "
    body = lead + now_on + (f"Daya sekarang {round(notice.watts)} W." if notice.watts is not None else "")
    return {"title": title, "body": body.strip(), "tag": "-".join(sorted(c[0] for c in mine))}


def _new_vapid_key() -> str:
    key = Vapid02()
    key.generate_keys()
    raw = key.private_key.private_numbers().private_value.to_bytes(32, "big")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


class Notifier:
    def __init__(self, history: History, contact: str, send: Callable[..., Any] = webpush) -> None:
        self._history = history
        self._contact = contact
        self._send = send
        self._key = history.setting("vapid_private", _new_vapid_key)
        public = Vapid02.from_raw(self._key.encode()).public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        self.public_key = base64.urlsafe_b64encode(public).rstrip(b"=").decode()
        self._pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="push")

    def subscribe(self, req: SubscribeRequest) -> bool:
        return self._history.save_sub(req.subscription.model_dump(), req.topics, MAX_SUBS)

    def publish(self, notice: Notice) -> None:
        for item in self._history.subs():
            message = render(notice, item["topics"])
            if message:
                self._pool.submit(self._push, item["sub"], message)

    def send_test(self, subscription: PushSubscription) -> None:
        message = {"title": "Notifikasi aktif", "body": "Kamu akan diberi tahu saat alat menyala atau mati.", "tag": "tes"}
        self._pool.submit(self._push, subscription.model_dump(), message)

    def _push(self, sub: Dict[str, Any], message: Dict[str, str]) -> None:
        try:
            self._send(
                subscription_info=sub,
                data=json.dumps(message),
                vapid_private_key=self._key,
                vapid_claims={"sub": self._contact},
                ttl=300,
                timeout=10,
                headers={"Urgency": "high"},
            )
        except WebPushException as exc:
            status = exc.response.status_code if exc.response is not None else None
            if status in (404, 410):  # pengguna sudah mematikan notifikasi
                self._history.delete_sub(sub["endpoint"])
            else:
                log.warning("push gagal, status %s", status)
        except Exception as exc:  # jaringan; notifikasi berikutnya tetap dicoba
            log.warning("push gagal: %s", type(exc).__name__)
