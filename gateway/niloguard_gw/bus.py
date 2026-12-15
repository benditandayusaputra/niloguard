"""Message transport. MqttBus talks to Mosquitto; MemoryBus runs everything in-process
(tests and the accelerated simulator), with the same topics and payloads."""

from __future__ import annotations

import json
import queue
from collections import defaultdict
from typing import Callable, Optional

Handler = Callable[[str, dict], None]


def topic_matches(pattern: str, t: str) -> bool:
    pp, tp = pattern.split("/"), t.split("/")
    for i, seg in enumerate(pp):
        if seg == "#":
            return True
        if i >= len(tp) or (seg != "+" and seg != tp[i]):
            return False
    return len(pp) == len(tp)


class MemoryBus:
    def __init__(self) -> None:
        self.subs: list[tuple[str, Handler]] = []
        self.retained: dict[str, dict] = {}
        self.log: list[tuple[str, dict]] = []
        self.wills: dict[str, tuple[str, dict]] = {}

    def subscribe(self, pattern: str, handler: Handler) -> None:
        self.subs.append((pattern, handler))
        for t, msg in list(self.retained.items()):
            if topic_matches(pattern, t):
                handler(t, msg)

    def publish(self, t: str, payload: dict, qos: int = 1, retain: bool = False) -> None:
        payload = json.loads(json.dumps(payload))  # same round-trip as the wire
        self.log.append((t, payload))
        if retain:
            self.retained[t] = payload
        for pattern, h in list(self.subs):
            if topic_matches(pattern, t):
                h(t, payload)

    def set_will(self, client_id: str, t: str, payload: dict) -> None:
        self.wills[client_id] = (t, payload)

    def drop(self, client_id: str) -> None:
        """Simulate a client vanishing: the broker publishes its Last Will."""
        if client_id in self.wills:
            t, p = self.wills.pop(client_id)
            self.publish(t, p, retain=True)


class MqttBus:
    """paho-mqtt 2.x client. Callbacks arrive on paho's thread; handlers should only enqueue."""

    def __init__(self, host: str, port: int, client_id: str, username: Optional[str] = None,
                 password: Optional[str] = None, will: Optional[tuple[str, dict]] = None,
                 keepalive: int = 15) -> None:
        import paho.mqtt.client as mqtt
        self._mqtt = mqtt
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id,
                                  clean_session=True)
        if username:
            self.client.username_pw_set(username, password)
        if will:
            self.client.will_set(will[0], json.dumps(will[1]), qos=1, retain=True)
        self.subs: dict[str, list[Handler]] = defaultdict(list)
        self.client.on_message = self._on_message
        self.client.on_connect = self._on_connect
        self.connected = False
        self.host, self.port, self.keepalive = host, port, keepalive

    def start(self) -> None:
        self.client.connect_async(self.host, self.port, keepalive=self.keepalive)
        self.client.loop_start()

    def stop(self) -> None:
        self.client.loop_stop()
        self.client.disconnect()

    def _on_connect(self, client, userdata, flags, reason_code, properties) -> None:
        self.connected = not reason_code.is_failure
        for pattern in self.subs:
            client.subscribe(pattern, qos=1)

    def _on_message(self, client, userdata, msg) -> None:
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return
        for pattern, hs in self.subs.items():
            if topic_matches(pattern, msg.topic):
                for h in hs:
                    h(msg.topic, payload)

    def subscribe(self, pattern: str, handler: Handler) -> None:
        self.subs[pattern].append(handler)
        if self.connected:
            self.client.subscribe(pattern, qos=1)

    def publish(self, t: str, payload: dict, qos: int = 1, retain: bool = False) -> None:
        self.client.publish(t, json.dumps(payload, separators=(",", ":")), qos=qos, retain=retain)


class Inbox:
    """Thread-safe hand-off from bus callbacks to the gateway's main loop."""

    def __init__(self) -> None:
        self.q: "queue.Queue[tuple[str, dict]]" = queue.Queue()

    def __call__(self, t: str, payload: dict) -> None:
        self.q.put((t, payload))

    def drain(self):
        while True:
            try:
                yield self.q.get_nowait()
            except queue.Empty:
                return
