"""Pengaman saat web dibuka ke internet. Tanpa DEVICE_KEY dan CONTROL_PIN (di laptop), semua terbuka."""

from __future__ import annotations

import hashlib
import hmac
import time
from collections import defaultdict, deque
from typing import Callable, Deque, Dict, Optional

TOKEN_DAYS = 30
WINDOW_S = 300.0
MAX_TRIES_PER_IP = 5
MAX_TRIES_TOTAL = 60


class Access:
    def __init__(self, device_key: str, pin: str, secret: str, clock: Callable[[], float] = time.time) -> None:
        self._device_key = device_key
        self._pin = pin
        # PIN ikut membentuk kunci, jadi mengganti PIN membatalkan semua token lama.
        self._secret = hashlib.sha256(f"{secret}:{pin}".encode()).digest()
        self._clock = clock
        self._fails: Dict[str, Deque[float]] = defaultdict(deque)

    @property
    def pin_required(self) -> bool:
        return bool(self._pin)

    def device_ok(self, key: Optional[str]) -> bool:
        return not self._device_key or hmac.compare_digest((key or "").encode(), self._device_key.encode())

    def _recent(self, who: str) -> int:
        q = self._fails[who]
        while q and self._clock() - q[0] > WINDOW_S:
            q.popleft()
        n = len(q)
        if not n:
            del self._fails[who]
        return n

    def locked(self, ip: str) -> bool:
        return self._recent(ip) >= MAX_TRIES_PER_IP or self._recent("*") >= MAX_TRIES_TOTAL

    def login(self, pin: str, ip: str) -> Optional[str]:
        if not hmac.compare_digest(pin.encode(), self._pin.encode()):
            for who in (ip, "*"):
                self._fails[who].append(self._clock())
            return None
        expires = str(int(self._clock() + TOKEN_DAYS * 86400))
        return f"{expires}.{self._sign(expires)}"

    def _sign(self, text: str) -> str:
        return hmac.new(self._secret, text.encode(), hashlib.sha256).hexdigest()

    def token_ok(self, token: Optional[str]) -> bool:
        if not self.pin_required:
            return True
        expires, _, sig = (token or "").partition(".")
        return expires.isdigit() and hmac.compare_digest(sig.encode(), self._sign(expires).encode()) and int(expires) > self._clock()
