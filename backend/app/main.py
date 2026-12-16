"""FastAPI server exposing NiloGuard AIoT REST API and 4Hz WebSocket telemetry stream."""

from __future__ import annotations

import asyncio
import json
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Dict, List, Literal, Optional, Set

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError

from .access import Access
from .benchmarks import run_24h_building_benchmark
from .controller import NiloGuardSimulation
from .device import (
    DeviceCommandRequest,
    DeviceStore,
    DeviceSyncRequest,
    is_physical_node_payload,
)
from .history import MAX_SPAN_S, History
from .notify import Notifier, SubscribeRequest, UnsubscribeRequest
from .schemas import (
    CalibrationStartRequest,
    DemoPresetRequest,
    OccupancyRequest,
    ScenarioRequest,
    ToggleApplianceRequest,
)


class ConnectionManager:
    def __init__(self) -> None:
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)

    async def broadcast_text(self, payload: str) -> None:
        dead = []
        for ws in list(self.active):
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.discard(ws)


sim = NiloGuardSimulation(tick_dt=0.25)
manager = ConnectionManager()
ROBUSTNESS_FILE = Path(__file__).with_name("robustness.json")
PUBLIC_URL = os.environ.get("PUBLIC_URL", "")
history = History(os.environ.get("DATA_DIR"))
notifier = Notifier(history, contact=PUBLIC_URL or "mailto:niloguard@localhost")
access = Access(
    device_key=os.environ.get("DEVICE_KEY", ""),
    pin=os.environ.get("CONTROL_PIN", ""),
    secret=history.setting("token_secret", lambda: os.urandom(32).hex()),
)
device = DeviceStore(history=history, on_notice=notifier.publish, public_url=PUBLIC_URL)
latest_packet_json: str = sim.step().model_dump_json()


async def _simulation_loop() -> None:
    global latest_packet_json
    while True:
        try:
            packet = sim.step()
            latest_packet_json = packet.model_dump_json()
            if manager.active:
                await manager.broadcast_text(latest_packet_json)
        except Exception as exc:
            sim.log("critical", "SYSTEM", f"Simulation loop warning: {exc}")
        await asyncio.sleep(sim.tick_dt)


async def _device_watch() -> None:
    while True:
        await asyncio.sleep(2)
        device.tick()


@asynccontextmanager
async def lifespan(app: FastAPI):
    tasks = [asyncio.create_task(_simulation_loop()), asyncio.create_task(_device_watch())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(
    title="NiloGuard AIoT Telemetry & NILM Engine",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "niloguard-aiot",
        "tick": sim.tick_count,
        "macro_f1": sim.nilm.eval_report["macro_f1"],
        "appliance_count": len(sim.appliances),
    }


@app.get("/api/state")
def get_state() -> Dict[str, Any]:
    return sim.step().model_dump()


@app.get("/api/appliances")
def get_appliances() -> Dict[str, Any]:
    return {
        "appliances": [a.to_spec().model_dump() for a in sim.appliances],
        "active_map": sim.active_map,
    }


@app.post("/api/appliances/toggle")
def toggle_appliance(req: ToggleApplianceRequest) -> Dict[str, Any]:
    try:
        new_state = sim.toggle_appliance(req.appliance_id, req.state)
        return {"ok": True, "appliance_id": req.appliance_id, "state": new_state}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/occupancy")
def set_occupancy(req: OccupancyRequest) -> Dict[str, Any]:
    sim.set_occupancy(req.mode)
    return {"ok": True, "occupancy_mode": sim.occupancy_mode}


@app.post("/api/scenario")
def update_scenario(req: ScenarioRequest) -> Dict[str, Any]:
    sim.update_scenario(
        ir_obstructed=req.ir_obstructed,
        ac_fault_injected=req.ac_fault_injected,
        control_mode=req.control_mode,
        grace_period_seconds=req.grace_period_seconds,
    )
    return {
        "ok": True,
        "ir_obstructed": sim.ir_obstructed,
        "ac_fault_injected": sim.ac_fault_injected,
        "control_mode": sim.control_mode,
        "grace_period_seconds": sim.grace_period_seconds,
    }


@app.post("/api/preset")
def apply_preset(req: DemoPresetRequest) -> Dict[str, Any]:
    sim.apply_demo_preset(req.preset)
    return {"ok": True, "preset": req.preset}


@app.post("/api/calibration/start")
def start_calibration(req: CalibrationStartRequest) -> Dict[str, Any]:
    sim.start_fast_calibration(
        name=req.name,
        rated_power_w=req.rated_power_w,
        load_type=req.load_type,
        duration_seconds=req.duration_seconds,
    )
    return {"ok": True, "device_name": req.name, "duration_seconds": req.duration_seconds}


def require_device(request: Request) -> None:
    if not access.device_ok(request.headers.get("x-device-key")):
        raise HTTPException(status_code=401, detail="Kunci alat salah")


def require_control(x_control_token: Annotated[Optional[str], Header()] = None) -> None:
    if not access.token_ok(x_control_token):
        raise HTTPException(status_code=401, detail="Masukkan PIN dulu")


class PinRequest(BaseModel):
    pin: str = Field(max_length=32)


@app.post("/api/auth/pin")
def login(req: PinRequest, request: Request) -> Dict[str, Any]:
    ip = request.client.host if request.client else "?"
    if not access.pin_required:
        return {"ok": True, "token": ""}
    if access.locked(ip):
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan, tunggu 5 menit")
    token = access.login(req.pin, ip)
    if token is None:
        raise HTTPException(status_code=401, detail="PIN salah")
    return {"ok": True, "token": token}


@app.get("/api/usage")
def get_usage(start: Annotated[float, Query(ge=0)], end: Annotated[float, Query(ge=0)]) -> Dict[str, Any]:
    """Pemakaian per alat (Wh) dalam satu rentang waktu, dalam detik Unix."""
    end = min(end, time.time())
    if not 0 < end - start <= MAX_SPAN_S:
        raise HTTPException(status_code=422, detail="Rentang waktu tidak valid")
    return history.query(start, end, [a.id for a in device.ai.apps])


@app.get("/api/log")
def get_log(
    kind: Annotated[List[Literal["nyala", "mati", "orang", "masalah", "sistem"]], Query()] = [],
    start: Annotated[float, Query(ge=0)] = 0,
    end: Annotated[Optional[float], Query(ge=0)] = None,
    before: Annotated[Optional[int], Query(ge=1, le=2**62)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Dict[str, Any]:
    """Riwayat kejadian alat asli, terbaru lebih dulu."""
    return history.logs(kind, start, end, before, limit)


@app.get("/api/ai/robustness")
def get_robustness() -> Dict[str, Any]:
    """Hasil scripts/uji_ketahanan.py. Dihitung di luar server karena butuh beberapa menit."""
    return json.loads(ROBUSTNESS_FILE.read_text(encoding="utf-8"))


@app.get("/api/push/key")
def push_key() -> Dict[str, str]:
    return {"key": notifier.public_key}


@app.post("/api/push/subscribe")
def push_subscribe(req: SubscribeRequest, test: bool = False) -> Dict[str, Any]:
    if not notifier.subscribe(req):
        raise HTTPException(status_code=503, detail="Jumlah penerima notifikasi sudah penuh")
    if test:
        notifier.send_test(req.subscription)
    return {"ok": True}


@app.post("/api/push/unsubscribe")
def push_unsubscribe(req: UnsubscribeRequest) -> Dict[str, Any]:
    history.delete_sub(req.endpoint)
    return {"ok": True}


@app.post("/api/device/sync", dependencies=[Depends(require_device)])
def device_sync(req: DeviceSyncRequest, request: Request) -> Dict[str, Any]:
    """Data from the physical ESP32 node. Never touches the web simulation."""
    device.update(req, request.client.host if request.client else None)
    return device.reply(req.last_cmd)


@app.post("/api/device/command", dependencies=[Depends(require_control)])
def device_command(req: DeviceCommandRequest) -> Dict[str, Any]:
    """Perintah dari dashboard ke alat fisik: nyalakan atau matikan satu beban."""
    if not device.send_command(req.key, req.on):
        raise HTTPException(status_code=409, detail="ESP32 tidak tersambung")
    return {"ok": True}


@app.get("/api/device")
def get_device(request: Request) -> Dict[str, Any]:
    return device.snapshot(port=request.url.port or 8000)


@app.post("/api/wokwi/sync")
def wokwi_sync(payload: Dict[str, Any], request: Request) -> Dict[str, Any]:
    """Optional bridge endpoint allowing Wokwi ESP32 sketch to mirror states into the Digital Twin."""
    # Firmware fisik versi lama masih mengirim ke sini. Alihkan supaya tidak mengubah simulasi.
    if is_physical_node_payload(payload):
        require_device(request)
        try:
            req = DeviceSyncRequest.model_validate(payload)
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=exc.errors(include_context=False)) from exc
        return device_sync(req, request)
    if "occupancy_mode" in payload and payload["occupancy_mode"] in (
        "moving",
        "static_seated",
        "vacant",
    ):
        sim.set_occupancy(payload["occupancy_mode"])
    if "ir_obstructed" in payload:
        sim.update_scenario(ir_obstructed=bool(payload["ir_obstructed"]))
    if isinstance(payload.get("appliances"), dict):
        for aid, state in payload["appliances"].items():
            if any(a.id == aid for a in sim.appliances):
                sim.active_map[aid] = bool(state)
    return {
        "ok": True,
        "fsm_state": sim.fsm_state,
        "relay_1_closed": sim.relay_1_closed,
        "relay_2_closed": sim.relay_2_closed,
        "ir_tx_active": sim.ir_tx_pulse_ticks > 0,
    }


@app.get("/api/benchmarks/run")
def get_benchmarks() -> Dict[str, Any]:
    return run_24h_building_benchmark(sim.nilm)


@app.websocket("/ws/telemetry")
async def websocket_telemetry(ws: WebSocket) -> None:
    await manager.connect(ws)
    try:
        await ws.send_text(latest_packet_json)
        while True:
            # Keep connection alive; optionally accept ping/control frames
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        manager.disconnect(ws)
    except Exception:
        manager.disconnect(ws)
