"""WebSocket feed for the dashboard: pushes Gateway.snapshot() every second and passes
manual commands back. Runs in its own thread; the gateway loop stays synchronous."""

from __future__ import annotations

import asyncio
import json
import threading
from typing import Optional

ALLOWED = {"relay", "ir"}
DEFAULT_PORT = 8770


class LiveServer:
    def __init__(self, gateway, host: str = "0.0.0.0", port: int = DEFAULT_PORT,
                 token: Optional[str] = None) -> None:
        """token: when set, manual commands must carry it (anyone on the hotspot can open the page)."""
        self.gw, self.host, self.port, self.token = gateway, host, port, token
        self.latest: Optional[str] = None
        self.clients: set = set()
        self.loop: Optional[asyncio.AbstractEventLoop] = None

    def publish(self, snapshot: dict) -> None:
        """Called from the gateway thread with a fresh snapshot."""
        self.latest = json.dumps({"type": "state", **snapshot}, separators=(",", ":"), default=str)
        if self.loop and self.clients:
            asyncio.run_coroutine_threadsafe(self._broadcast(self.latest), self.loop)

    async def _broadcast(self, text: str) -> None:
        for ws in list(self.clients):
            try:
                await ws.send(text)
            except Exception:
                self.clients.discard(ws)

    async def _handler(self, ws) -> None:
        self.clients.add(ws)
        try:
            if self.latest:
                await ws.send(self.latest)
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (TypeError, json.JSONDecodeError):
                    continue
                if self.token and msg.get("token") != self.token:
                    await ws.send(json.dumps({"type": "error", "message": "token salah"}))
                    continue
                if msg.get("type") == "cmd" and msg.get("cmd") in ALLOWED:
                    self.gw.manual(str(msg.get("ruang", "")), msg)
        finally:
            self.clients.discard(ws)

    async def _main(self, ready: threading.Event, err: list) -> None:
        from websockets.asyncio.server import serve
        self.loop = asyncio.get_running_loop()
        try:
            server = await serve(self._handler, self.host, self.port)
        except OSError as e:
            err.append(e)
            ready.set()
            return
        ready.set()
        async with server:
            await asyncio.Future()

    def start(self) -> "LiveServer":
        """Blocks until the port is bound; raises OSError if it cannot be (e.g. already in use)."""
        ready, err = threading.Event(), []
        threading.Thread(target=lambda: asyncio.run(self._main(ready, err)), daemon=True, name="live-ws").start()
        ready.wait(5)
        if err:
            raise OSError(f"Feed dasbor tidak bisa memakai port {self.port}: {err[0].strerror}. "
                          f"Pakai --ws-port lain.") from err[0]
        return self
