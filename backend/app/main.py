"""FastAPI server exposing NiloGuard AIoT REST API and 4Hz WebSocket telemetry stream."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any, Dict, Set

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from .benchmarks import run_24h_building_benchmark
from .controller import NiloGuardSimulation
from .device import (
    DeviceCommandRequest,
    DeviceStore,
    DeviceSyncRequest,
    is_physical_node_payload,
)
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
device = DeviceStore()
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


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_simulation_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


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


@app.post("/api/device/sync")
def device_sync(req: DeviceSyncRequest, request: Request) -> Dict[str, Any]:
    """Data from the physical ESP32 node. Never touches the web simulation."""
    device.update(req, request.client.host if request.client else None)
    return device.reply(req.last_cmd)


@app.post("/api/device/command")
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
