import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { OccupancyMode, TelemetryPacket } from '../../types/telemetry';
import {
  createBreadboardTexture,
  createEsdMatTexture,
  createEsp32PcbTexture,
  createEsp32ShieldTexture,
  createPzemPcbTexture,
  createSongleRelayTexture,
  drawLiveOledCanvas,
} from './pcbTextures';

export type WireGroup = 'all' | 'pzem' | 'oled' | 'mmwave' | 'ir' | 'relay';

interface HardwareBoards3DProps {
  telemetry: TelemetryPacket;
  focusGroup: WireGroup;
  onSelectGroup: (g: WireGroup) => void;
  onToggleAppliance: (id: string) => void;
  onSetOccupancy: (mode: OccupancyMode) => void;
  onToggleIrBlock: () => void;
}

/** Realistic 3D Axial Carbon-Film Resistor with 4 color bands and bent tinned-copper leads. */
const AxialResistor3D: React.FC<{
  position: [number, number, number];
  bands: [string, string, string, string];
  rotationY?: number;
}> = ({ position, bands, rotationY = 0 }) => (
  <group position={position} rotation={[0, rotationY, 0]}>
    {/* Bent silver leads going into breadboard sockets */}
    <mesh position={[-0.24, -0.055, 0]}>
      <cylinderGeometry args={[0.011, 0.011, 0.14, 8]} />
      <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
    </mesh>
    <mesh position={[0.24, -0.055, 0]}>
      <cylinderGeometry args={[0.011, 0.011, 0.14, 8]} />
      <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
    </mesh>
    <mesh position={[0, 0.015, 0]} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[0.011, 0.011, 0.48, 8]} />
      <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
    </mesh>

    {/* Beige ceramic dog-bone body */}
    <mesh position={[0, 0.015, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[0.042, 0.042, 0.28, 16]} />
      <meshStandardMaterial color="#D8C29D" roughness={0.42} metalness={0.05} />
    </mesh>
    <mesh position={[-0.12, 0.015, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[0.048, 0.048, 0.06, 16]} />
      <meshStandardMaterial color="#D8C29D" roughness={0.42} />
    </mesh>
    <mesh position={[0.12, 0.015, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[0.048, 0.048, 0.06, 16]} />
      <meshStandardMaterial color="#D8C29D" roughness={0.42} />
    </mesh>

    {/* 4 Color Code Bands */}
    {[-0.085, -0.032, 0.022, 0.082].map((xOff, i) => (
      <mesh key={i} position={[xOff, 0.015, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.0435, 0.0435, 0.024, 16]} />
        <meshStandardMaterial color={bands[i]} roughness={0.35} metalness={i === 3 ? 0.75 : 0.1} />
      </mesh>
    ))}
  </group>
);

export const HardwareBoards3D: React.FC<HardwareBoards3DProps> = ({
  telemetry,
  onSelectGroup,
  onToggleAppliance,
  onSetOccupancy,
  onToggleIrBlock,
}) => {
  const { electrical, sensors, closed_loop, anomaly, appliances } = telemetry;

  // Procedural photorealistic PCB & mat textures
  const esdTex = useMemo(() => createEsdMatTexture(), []);
  const shieldTex = useMemo(() => createEsp32ShieldTexture(), []);
  const espPcbTex = useMemo(() => createEsp32PcbTexture(), []);
  const pzemTex = useMemo(() => createPzemPcbTexture(), []);
  const breadboardTex = useMemo(() => createBreadboardTexture(), []);
  const relay1Tex = useMemo(() => createSongleRelayTexture('CH1 · ZONA LAMPU'), []);
  const relay2Tex = useMemo(() => createSongleRelayTexture('CH2 · ZONA COLOKAN'), []);

  // Live updating SSD1306 Dual-Color OLED CanvasTexture
  const oledCanvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    return c;
  }, []);
  const oledTex = useMemo(() => {
    const t = new THREE.CanvasTexture(oledCanvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [oledCanvas]);

  useEffect(() => {
    drawLiveOledCanvas(oledCanvas, {
      fsm: closed_loop.fsm_state,
      pWatts: electrical.p_watts,
      pf: electrical.power_factor,
      vRms: electrical.v_rms,
      iRms: electrical.i_rms,
      mmWave: sensors.mmwave_detected,
      distM: sensors.mmwave_distance_m,
      relay1: sensors.relay_1_closed,
      relay2: sensors.relay_2_closed,
      irBlocked: sensors.ir_obstructed,
      anomaly: anomaly.detected,
    });
    oledTex.needsUpdate = true;
  }, [
    oledCanvas,
    oledTex,
    closed_loop.fsm_state,
    electrical.p_watts,
    electrical.power_factor,
    electrical.v_rms,
    electrical.i_rms,
    sensors.mmwave_detected,
    sensors.mmwave_distance_m,
    sensors.relay_1_closed,
    sensors.relay_2_closed,
    sensors.ir_obstructed,
    anomaly.detected,
  ]);

  const radarWavesRef = useRef<THREE.Group>(null);
  const irPulseRef = useRef<THREE.Group>(null);
  const irPaddleRef = useRef<THREE.Group>(null);

  const irFiring =
    sensors.ir_tx_active ||
    closed_loop.fsm_state === 'ACTUATING_IR' ||
    closed_loop.fsm_state === 'IR_RETRY';

  const txBlink = telemetry.tick % 2 === 0;
  const getAppOn = (id: string) => appliances.some((a) => a.id === id && a.actual_on);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);

    // 3D volumetric radar arcs pulsing upward from HLK-LD2410B patch array
    if (radarWavesRef.current && sensors.mmwave_detected) {
      radarWavesRef.current.children.forEach((child, idx) => {
        const phase = (t * 0.85 + idx / 3) % 1;
        child.position.y = 0.08 + phase * 0.85;
        const s = 0.45 + phase * 1.45;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(phase * Math.PI) * 0.65;
      });
    }

    // 3D IR 940nm wavefront rings shooting out from breadboard IR LED
    if (irPulseRef.current && irFiring) {
      irPulseRef.current.children.forEach((child, idx) => {
        const phase = (t * 2.2 + idx / 3) % 1;
        const maxDist = sensors.ir_obstructed ? 0.34 : 0.92;
        child.position.x = phase * maxDist;
        const s = 0.4 + phase * 1.1;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(phase * Math.PI) * 0.85;
      });
    }

    // Slide physical red obstruction paddle right in front of the breadboard IR LED
    if (irPaddleRef.current) {
      const targetZ = sensors.ir_obstructed ? 0.0 : -0.62;
      irPaddleRef.current.position.z = THREE.MathUtils.lerp(irPaddleRef.current.position.z, targetZ, dt * 7);
    }
  });

  const ptr = {
    onPointerOver: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      document.body.style.cursor = 'auto';
    },
  };

  const tinyLabel: React.CSSProperties = {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: '9.5px',
    fontWeight: 700,
    padding: '2px 6px',
    borderRadius: '4px',
    backgroundColor: 'rgba(15, 23, 34, 0.86)',
    color: '#E2E8F0',
    border: '1px solid rgba(148, 163, 184, 0.35)',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    userSelect: 'none',
  };

  return (
    <group>
      {/* ==================================================================== */}
      {/* WALNUT LAB DESK + ANTI-STATIC TEAL ESD SILICONE SOLDERING MAT        */}
      {/* ==================================================================== */}
      <mesh position={[0, -0.14, 0]} receiveShadow>
        <boxGeometry args={[18, 0.22, 13]} />
        <meshStandardMaterial color="#4A3B2D" roughness={0.72} metalness={0.05} />
      </mesh>
      <RoundedBox args={[11.2, 0.07, 7.1]} radius={0.03} smoothness={3} position={[0, 0.005, 0]} receiveShadow castShadow>
        <meshStandardMaterial map={esdTex} roughness={0.82} metalness={0.04} />
      </RoundedBox>

      {/* ==================================================================== */}
      {/* 1. CENTER HERO: PHOTOREALISTIC ESP32 DEVKIT V1 (30-PIN)              */}
      {/* ==================================================================== */}
      <group
        position={[0, 0.04, 0.62]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('all');
        }}
        {...ptr}
      >
        {/* High-Contrast Matte Black FR4 PCB (1.92 W x 3.24 L) with Crisp Silkscreen */}
        <RoundedBox args={[1.92, 0.06, 3.24]} radius={0.018} smoothness={2} position={[0, 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial map={espPcbTex} roughness={0.34} metalness={0.14} />
        </RoundedBox>

        {/* Gold PCB Wi-Fi Meander Antenna at North Edge */}
        <mesh position={[0, 0.065, -1.42]}>
          <boxGeometry args={[0.78, 0.008, 0.24]} />
          <meshStandardMaterial color="#E5B74B" metalness={0.95} roughness={0.14} />
        </mesh>

        {/* Brushed Stainless ESP-WROOM-32 RF Shield Can (Clean Margin from Pin Labels!) */}
        <RoundedBox args={[0.92, 0.14, 1.06]} radius={0.018} smoothness={3} position={[0, 0.13, -0.72]} castShadow>
          <meshStandardMaterial map={shieldTex} metalness={0.85} roughness={0.24} />
        </RoundedBox>

        {/* CP2102 QFN USB-UART IC + AMS1117 3.3V Regulator + SMD Caps */}
        <mesh position={[0, 0.088, 0.52]} castShadow>
          <boxGeometry args={[0.28, 0.055, 0.28]} />
          <meshStandardMaterial color="#111419" roughness={0.45} metalness={0.18} />
        </mesh>
        <mesh position={[-0.24, 0.088, 0.92]} castShadow>
          <boxGeometry args={[0.24, 0.055, 0.18]} />
          <meshStandardMaterial color="#12161C" roughness={0.4} metalness={0.22} />
        </mesh>

        {/* Shiny Metallic Micro-USB Connector Port */}
        <RoundedBox args={[0.42, 0.13, 0.28]} radius={0.016} smoothness={2} position={[0, 0.105, 1.54]} castShadow>
          <meshStandardMaterial color="#D6DCE4" metalness={0.93} roughness={0.16} />
        </RoundedBox>

        {/* Tactile Silver Micro-Switches (EN & BOOT) */}
        {[-0.36, 0.36].map((xPos, idx) => (
          <group key={idx} position={[xPos, 0.095, 1.30]}>
            <mesh castShadow>
              <boxGeometry args={[0.17, 0.065, 0.21]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.88} roughness={0.2} />
            </mesh>
            <mesh position={[0, 0.042, 0]}>
              <cylinderGeometry args={[0.045, 0.045, 0.045, 14]} />
              <meshStandardMaterial color="#181C22" roughness={0.5} />
            </mesh>
          </group>
        ))}

        {/* Glowing 0603 SMD LEDs: Red PWR + Blinking Blue TX */}
        <mesh position={[-0.24, 0.078, 0.16]}>
          <boxGeometry args={[0.07, 0.035, 0.045]} />
          <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={2.8} />
        </mesh>
        <mesh position={[0.24, 0.078, 0.16]}>
          <boxGeometry args={[0.07, 0.035, 0.045]} />
          <meshStandardMaterial
            color={txBlink ? '#38BDF8' : '#1E3A5F'}
            emissive={txBlink ? '#38BDF8' : '#000000'}
            emissiveIntensity={txBlink ? 3.0 : 0}
          />
        </mesh>

        {/* 30 PROMINENT 3D GOLD HEADER PINS + SILVER SOLDER CONES + BLACK HEADER COLLARS */}
        {[-0.82, 0.82].map((xCol, cIdx) => (
          <group key={cIdx} position={[xCol, 0.06, 0]}>
            {/* Slim black insulated pin header strip */}
            <mesh position={[0, 0.035, 0]} castShadow>
              <boxGeometry args={[0.11, 0.07, 2.82]} />
              <meshStandardMaterial color="#12151A" roughness={0.55} />
            </mesh>
            {Array.from({ length: 15 }).map((_, pIdx) => {
              const pz = -1.33 + pIdx * 0.19;
              return (
                <group key={pIdx} position={[0, 0, pz]}>
                  {/* Conical shiny silver solder fillet at PCB through-hole */}
                  <mesh position={[0, 0.075, 0]}>
                    <cylinderGeometry args={[0.026, 0.046, 0.04, 12]} />
                    <meshStandardMaterial color="#DCE3EC" metalness={0.95} roughness={0.14} />
                  </mesh>
                  {/* Thick, tall, gleaming gold square header pin */}
                  <mesh position={[0, 0.175, 0]} castShadow>
                    <boxGeometry args={[0.042, 0.24, 0.042]} />
                    <meshStandardMaterial color="#F5C542" metalness={0.96} roughness={0.12} />
                  </mesh>
                  {/* Chamfered gold pin tip */}
                  <mesh position={[0, 0.305, 0]}>
                    <coneGeometry args={[0.028, 0.035, 4]} />
                    <meshStandardMaterial color="#F8D264" metalness={0.96} roughness={0.12} />
                  </mesh>
                </group>
              );
            })}
          </group>
        ))}
      </group>

      {/* ==================================================================== */}
      {/* 2. TOP-CENTER: REALISTIC 3D OLED 0.96" SSD1306 MODULE                */}
      {/* ==================================================================== */}
      <group
        position={[0, 0.04, -1.94]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('oled');
        }}
        {...ptr}
      >
        {/* Glossy Royal-Blue FR4 PCB */}
        <RoundedBox args={[1.64, 0.055, 1.38]} radius={0.02} smoothness={3} position={[0, 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#1646A8" roughness={0.3} metalness={0.18} />
        </RoundedBox>

        {/* 4 Gold-Plated Corner Mounting Holes */}
        {[
          [-0.71, -0.58],
          [0.71, -0.58],
          [-0.71, 0.58],
          [0.71, 0.58],
        ].map(([mx, mz], i) => (
          <mesh key={i} position={[mx, 0.059, mz]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.045, 0.075, 18]} />
            <meshStandardMaterial color="#E5B74B" metalness={0.92} roughness={0.18} />
          </mesh>
        ))}

        {/* Brown FPC Ribbon Flex Cable */}
        <mesh position={[0, 0.062, 0.44]}>
          <boxGeometry args={[0.58, 0.012, 0.18]} />
          <meshStandardMaterial color="#9A5B25" roughness={0.45} metalness={0.25} />
        </mesh>

        {/* Reflective Black Glass OLED Panel + Live Updating Dual-Color Pixel Screen */}
        <RoundedBox args={[1.42, 0.048, 0.86]} radius={0.01} smoothness={2} position={[0, 0.084, -0.05]} castShadow>
          <meshStandardMaterial color="#0A0E14" roughness={0.1} metalness={0.35} />
        </RoundedBox>
        <mesh position={[0, 0.11, -0.05]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.28, 0.66]} />
          <meshStandardMaterial map={oledTex} emissive="#FFFFFF" emissiveMap={oledTex} emissiveIntensity={0.95} roughness={0.12} />
        </mesh>

        {/* 4-Pin Gold Header along South Edge (GND VCC SCL SDA) */}
        {[-0.24, -0.08, 0.08, 0.24].map((px, idx) => (
          <group key={idx} position={[px, 0.10, 0.60]}>
            <mesh>
              <boxGeometry args={[0.10, 0.07, 0.10]} />
              <meshStandardMaterial color="#14171C" roughness={0.55} />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <boxGeometry args={[0.028, 0.14, 0.028]} />
              <meshStandardMaterial color="#EAB308" metalness={0.95} roughness={0.14} />
            </mesh>
          </group>
        ))}
      </group>

      {/* ==================================================================== */}
      {/* 3. TOP-LEFT: REALISTIC 3D PZEM-004T v3.0 + SPLIT-CORE CT CLAMP       */}
      {/* ==================================================================== */}
      <group
        position={[-3.38, 0.04, -1.62]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('pzem');
        }}
        {...ptr}
      >
        {/* Emerald-Green FR4 PCB */}
        <RoundedBox args={[2.38, 0.06, 1.54]} radius={0.02} smoothness={2} position={[0, 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial map={pzemTex} roughness={0.32} metalness={0.16} />
        </RoundedBox>

        {/* Dark-Blue 4-Way AC Screw Terminal Block + Recessed Chrome Screws */}
        <RoundedBox args={[0.38, 0.36, 1.04]} radius={0.018} smoothness={2} position={[-0.96, 0.24, 0.06]} castShadow>
          <meshStandardMaterial color="#164E9E" roughness={0.38} />
        </RoundedBox>
        {[-0.36, -0.12, 0.12, 0.36].map((tz, i) => (
          <mesh key={i} position={[-0.96, 0.425, 0.06 + tz]}>
            <cylinderGeometry args={[0.065, 0.065, 0.02, 16]} />
            <meshStandardMaterial color="#D6DCE4" metalness={0.92} roughness={0.2} />
          </mesh>
        ))}

        {/* Large Black Electrolytic Capacitor with Metallic Vent Top */}
        <mesh position={[-0.38, 0.24, 0.28]} castShadow>
          <cylinderGeometry args={[0.15, 0.15, 0.36, 20]} />
          <meshStandardMaterial color="#181C24" roughness={0.35} metalness={0.2} />
        </mesh>
        <mesh position={[-0.38, 0.422, 0.28]}>
          <cylinderGeometry args={[0.135, 0.135, 0.01, 20]} />
          <meshStandardMaterial color="#D1D8E0" metalness={0.9} roughness={0.22} />
        </mesh>

        {/* Yellow Safety X2 Film Capacitor */}
        <RoundedBox args={[0.34, 0.24, 0.18]} radius={0.015} smoothness={2} position={[-0.36, 0.18, -0.22]} castShadow>
          <meshStandardMaterial color="#EAB308" roughness={0.35} />
        </RoundedBox>

        {/* 2 Black DIP-4 PC817 Optocouplers Across Isolation Slot */}
        {[-0.24, 0.22].map((oz, i) => (
          <RoundedBox key={i} args={[0.24, 0.12, 0.18]} radius={0.01} smoothness={2} position={[0.02, 0.12, oz]} castShadow>
            <meshStandardMaterial color="#14181F" roughness={0.45} />
          </RoundedBox>
        ))}

        {/* Main Metering IC + Blinking Green TX/RX LEDs */}
        <mesh position={[0.56, 0.09, -0.04]} castShadow>
          <boxGeometry args={[0.32, 0.06, 0.32]} />
          <meshStandardMaterial color="#151921" roughness={0.42} />
        </mesh>
        <mesh position={[0.82, 0.08, -0.34]}>
          <boxGeometry args={[0.06, 0.03, 0.04]} />
          <meshStandardMaterial color={txBlink ? '#22C55E' : '#14532D'} emissive={txBlink ? '#22C55E' : '#000000'} emissiveIntensity={txBlink ? 2.5 : 0} />
        </mesh>

        {/* 4-Pin TTL UART Header on Right Edge */}
        {[-0.27, -0.09, 0.09, 0.27].map((pz, idx) => (
          <group key={idx} position={[1.08, 0.10, pz]}>
            <mesh>
              <boxGeometry args={[0.10, 0.07, 0.10]} />
              <meshStandardMaterial color="#14171C" />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <boxGeometry args={[0.028, 0.14, 0.028]} />
              <meshStandardMaterial color="#EAB308" metalness={0.95} roughness={0.14} />
            </mesh>
          </group>
        ))}

        {/* 3D Hinged Split-Core 100A CT Clamp Wrapped Around Live AC Wire */}
        <group position={[-0.78, 0.22, 1.32]}>
          <RoundedBox args={[0.58, 0.42, 0.36]} radius={0.04} smoothness={3} castShadow>
            <meshStandardMaterial color="#19212D" roughness={0.4} metalness={0.15} />
          </RoundedBox>
          <RoundedBox args={[0.60, 0.14, 0.38]} radius={0.02} smoothness={2} position={[0, 0.18, 0]} castShadow>
            <meshStandardMaterial color="#1D5FD6" roughness={0.32} />
          </RoundedBox>
          <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.40, 18]} />
            <meshStandardMaterial color="#0A0D12" roughness={0.7} />
          </mesh>
          <Html position={[0.05, 0.45, 0]} center distanceFactor={9.5}>
            <div style={tinyLabel}>CT 100A · {electrical.i_rms.toFixed(2)}A</div>
          </Html>
        </group>
      </group>

      {/* ==================================================================== */}
      {/* 4. BOTTOM-LEFT: REALISTIC 3D AC LOAD SWITCH BOX (CLICKABLE ROCKERS!) */}
      {/* ==================================================================== */}
      <group position={[-3.35, 0.04, 1.56]}>
        {/* Anodized Charcoal Aluminum Test Enclosure */}
        <RoundedBox args={[2.95, 0.34, 2.08]} radius={0.04} smoothness={4} position={[0, 0.17, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#20252D" roughness={0.42} metalness={0.55} />
        </RoundedBox>
        <RoundedBox args={[2.80, 0.02, 1.94]} radius={0.02} smoothness={2} position={[0, 0.345, 0]}>
          <meshStandardMaterial color="#2A303B" roughness={0.35} metalness={0.6} />
        </RoundedBox>

        {/* 6 Real 3D Illuminated Rocker Switches (Click directly in 3D!) */}
        {[
          { id: 'ac_split', label: 'AC 750W', x: -0.90, z: -0.44, ess: false },
          { id: 'dispenser', label: 'Disp 350W', x: 0.0, z: -0.44, ess: false },
          { id: 'workstation', label: 'PC 185W', x: 0.90, z: -0.44, ess: false },
          { id: 'led_lights', label: 'LED 72W', x: -0.90, z: 0.46, ess: false },
          { id: 'exhaust_fan', label: 'Kipas 55W', x: 0.0, z: 0.46, ess: false },
          { id: 'fridge', label: 'Kulkas*', x: 0.90, z: 0.46, ess: true },
        ].map((sw) => {
          const on = getAppOn(sw.id);
          const col = sw.ess ? '#10B981' : sw.id === 'ac_split' && anomaly.detected ? '#EF4444' : '#F59E0B';
          return (
            <group
              key={sw.id}
              position={[sw.x, 0.36, sw.z]}
              onClick={(e) => {
                e.stopPropagation();
                onToggleAppliance(sw.id);
              }}
              {...ptr}
            >
              {/* Recessed Switch Bezel */}
              <RoundedBox args={[0.64, 0.05, 0.42]} radius={0.015} smoothness={2} castShadow>
                <meshStandardMaterial color="#12151B" roughness={0.45} />
              </RoundedBox>
              {/* Physically Tilting Illuminated Rocker Actuator */}
              <group position={[0, 0.045, 0]} rotation={[0, 0, on ? -0.22 : 0.22]}>
                <RoundedBox args={[0.50, 0.08, 0.30]} radius={0.02} smoothness={2} castShadow>
                  <meshStandardMaterial
                    color={on ? col : '#3B4250'}
                    emissive={on ? col : '#000000'}
                    emissiveIntensity={on ? 0.55 : 0}
                    roughness={0.28}
                  />
                </RoundedBox>
              </group>
              <Html position={[0, 0.14, 0.30]} center distanceFactor={10.5}>
                <div
                  style={{
                    ...tinyLabel,
                    fontSize: '8.5px',
                    color: on ? '#FFFFFF' : '#94A3B8',
                    borderColor: on ? col : 'rgba(148,163,184,0.25)',
                  }}
                >
                  {sw.label}
                </div>
              </Html>
            </group>
          );
        })}
      </group>

      {/* ==================================================================== */}
      {/* 5. TOP-RIGHT: REALISTIC 3D HLK-LD2410B 24GHz mmWave RADAR MODULE     */}
      {/* ==================================================================== */}
      <group
        position={[3.42, 0.04, -1.86]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('mmwave');
        }}
        {...ptr}
      >
        {/* Carrier Breakout Base */}
        <RoundedBox args={[2.36, 0.06, 1.56]} radius={0.02} smoothness={3} position={[0, 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#162955" roughness={0.34} metalness={0.22} />
        </RoundedBox>

        {/* Authentic 24GHz Rogers RF Radar Daughterboard with Raised Gold 2x4 Patch Antennas */}
        <RoundedBox args={[1.18, 0.06, 0.92]} radius={0.012} smoothness={2} position={[-0.36, 0.11, -0.18]} castShadow>
          <meshStandardMaterial color="#0E2046" roughness={0.28} metalness={0.25} />
        </RoundedBox>
        {[0, 1, 2, 3].map((col) => (
          <group key={col} position={[-0.72 + col * 0.24, 0.145, -0.18]}>
            <mesh position={[0, 0, -0.18]}>
              <boxGeometry args={[0.14, 0.012, 0.22]} />
              <meshStandardMaterial color="#EAB308" metalness={0.96} roughness={0.12} />
            </mesh>
            <mesh position={[0, 0, 0.18]}>
              <boxGeometry args={[0.14, 0.012, 0.22]} />
              <meshStandardMaterial color="#EAB308" metalness={0.96} roughness={0.12} />
            </mesh>
          </group>
        ))}

        {/* Expanding 3D Volumetric 24GHz Radar Detection Waves */}
        {sensors.mmwave_detected && (
          <group ref={radarWavesRef} position={[-0.36, 0.15, -0.18]}>
            {[0, 1, 2].map((i) => (
              <mesh key={i} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.32, 0.37, 32]} />
                <meshBasicMaterial color="#38BDF8" transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            ))}
          </group>
        )}

        {/* Presence Status LED */}
        <mesh position={[0.68, 0.09, -0.44]}>
          <sphereGeometry args={[0.055, 14, 14]} />
          <meshStandardMaterial
            color={sensors.mmwave_detected ? '#38BDF8' : '#334155'}
            emissive={sensors.mmwave_detected ? '#38BDF8' : '#000000'}
            emissiveIntensity={sensors.mmwave_detected ? 2.4 : 0}
          />
        </mesh>

        {/* 3 Clickable Physical Tactile Push-Buttons (Bergerak / Duduk Diam / Kosong) */}
        {(
          [
            { mode: 'moving', label: 'Gerak', x: -0.68 },
            { mode: 'static_seated', label: 'Diam', x: 0.0 },
            { mode: 'vacant', label: 'Kosong', x: 0.68 },
          ] as const
        ).map((btn) => {
          const active = sensors.occupancy_mode === btn.mode;
          return (
            <group
              key={btn.mode}
              position={[btn.x, 0.09, 0.50]}
              onClick={(e) => {
                e.stopPropagation();
                onSetOccupancy(btn.mode);
              }}
              {...ptr}
            >
              <RoundedBox args={[0.48, 0.07, 0.28]} radius={0.015} smoothness={2} castShadow>
                <meshStandardMaterial color="#181C24" roughness={0.45} />
              </RoundedBox>
              <RoundedBox args={[0.36, active ? 0.05 : 0.10, 0.20]} radius={0.02} smoothness={2} position={[0, active ? 0.05 : 0.075, 0]} castShadow>
                <meshStandardMaterial
                  color={active ? '#2563EB' : '#64748B'}
                  emissive={active ? '#2563EB' : '#000000'}
                  emissiveIntensity={active ? 0.6 : 0}
                  roughness={0.32}
                />
              </RoundedBox>
              <Html position={[0, 0.14, 0.24]} center distanceFactor={10.5}>
                <div style={{ ...tinyLabel, fontSize: '8.5px', color: active ? '#93C5FD' : '#CBD5E1' }}>
                  {btn.label}
                </div>
              </Html>
            </group>
          );
        })}

        {/* 3-Pin UART1 Header Left Edge */}
        {[-0.20, 0.0, 0.20].map((pz, i) => (
          <group key={i} position={[-1.08, 0.10, pz]}>
            <mesh>
              <boxGeometry args={[0.10, 0.07, 0.10]} />
              <meshStandardMaterial color="#14171C" />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <boxGeometry args={[0.028, 0.14, 0.028]} />
              <meshStandardMaterial color="#EAB308" metalness={0.95} roughness={0.14} />
            </mesh>
          </group>
        ))}
      </group>

      {/* ==================================================================== */}
      {/* 6. MID-RIGHT: 170-POINT MINI BREADBOARD + REALISTIC IR BLASTER STAGE */}
      {/* ==================================================================== */}
      <group
        position={[3.42, 0.04, 0.16]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('ir');
        }}
        {...ptr}
      >
        {/* Off-White ABS Solderless Mini Breadboard */}
        <RoundedBox args={[2.32, 0.24, 1.48]} radius={0.028} smoothness={3} position={[0, 0.12, 0]} castShadow receiveShadow>
          <meshStandardMaterial map={breadboardTex} roughness={0.42} metalness={0.04} />
        </RoundedBox>

        {/* Real 3D 1kΩ Axial Resistor (Brown-Black-Red-Gold) */}
        <AxialResistor3D position={[-0.58, 0.28, -0.22]} bands={['#7C2D12', '#111827', '#DC2626', '#EAB308']} />

        {/* Real 3D 33Ω Current-Limiting Resistor (Orange-Orange-Black-Gold) */}
        <AxialResistor3D position={[-0.08, 0.28, 0.26]} bands={['#EA580C', '#EA580C', '#111827', '#EAB308']} />

        {/* Real 3D TO-92 2N2222A D-Shaped Black NPN Transistor with 3 Silver Legs */}
        <group position={[0.04, 0.24, -0.22]}>
          {[-0.06, 0, 0.06].map((lx, i) => (
            <mesh key={i} position={[lx, 0.08, 0]}>
              <cylinderGeometry args={[0.01, 0.01, 0.18, 8]} />
              <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
            </mesh>
          ))}
          <mesh position={[0, 0.24, 0]} castShadow>
            <cylinderGeometry args={[0.10, 0.10, 0.20, 16, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color="#15181F" roughness={0.4} metalness={0.15} />
          </mesh>
          <mesh position={[0, 0.24, 0]} castShadow>
            <boxGeometry args={[0.20, 0.20, 0.05]} />
            <meshStandardMaterial color="#15181F" roughness={0.4} />
          </mesh>
        </group>

        {/* Real 3D 5mm Clear-Dome 940nm IR Emitter LED */}
        <group position={[0.56, 0.24, -0.02]}>
          <mesh position={[0, 0.06, -0.03]}>
            <cylinderGeometry args={[0.011, 0.011, 0.16, 8]} />
            <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
          </mesh>
          <mesh position={[0, 0.06, 0.03]}>
            <cylinderGeometry args={[0.011, 0.011, 0.16, 8]} />
            <meshStandardMaterial color="#D4DCE5" metalness={0.92} roughness={0.18} />
          </mesh>
          {/* Base Flange */}
          <mesh position={[0, 0.15, 0]}>
            <cylinderGeometry args={[0.11, 0.11, 0.04, 20]} />
            <meshStandardMaterial color="#273248" roughness={0.2} transparent opacity={0.85} />
          </mesh>
          {/* Clear/Dark-Blue Tinted LED Barrel + Hemispherical Dome */}
          <mesh position={[0, 0.26, 0]} castShadow>
            <cylinderGeometry args={[0.095, 0.095, 0.18, 20]} />
            <meshStandardMaterial
              color={irFiring ? '#60A5FA' : '#1E293B'}
              emissive={irFiring ? '#3B82F6' : '#000000'}
              emissiveIntensity={irFiring ? 3.2 : 0}
              transparent
              opacity={0.82}
              roughness={0.08}
            />
          </mesh>
          <mesh position={[0, 0.35, 0]}>
            <sphereGeometry args={[0.095, 20, 16]} />
            <meshStandardMaterial
              color={irFiring ? '#93C5FD' : '#1E293B'}
              emissive={irFiring ? '#60A5FA' : '#000000'}
              emissiveIntensity={irFiring ? 3.5 : 0}
              transparent
              opacity={0.85}
              roughness={0.08}
            />
          </mesh>

          {/* Expanding 3D IR 38kHz Pulse Wavefront Rings */}
          {irFiring && (
            <group ref={irPulseRef} position={[0.12, 0.28, 0]}>
              {[0, 1, 2].map((i) => (
                <mesh key={i} rotation={[0, Math.PI / 2, 0]}>
                  <ringGeometry args={[0.09, 0.13, 24]} />
                  <meshBasicMaterial
                    color={sensors.ir_obstructed ? '#EF4444' : '#60A5FA'}
                    transparent
                    opacity={0.8}
                    side={THREE.DoubleSide}
                    depthWrite={false}
                  />
                </mesh>
              ))}
            </group>
          )}
        </group>

        {/* Clickable Physical Red IR Obstruction Paddle right on Breadboard Edge */}
        <group
          ref={irPaddleRef}
          position={[0.96, 0.28, -0.62]}
          onClick={(e) => {
            e.stopPropagation();
            onToggleIrBlock();
          }}
          {...ptr}
        >
          <RoundedBox args={[0.06, 0.56, 0.48]} radius={0.015} smoothness={2} position={[0, 0.24, 0]} castShadow>
            <meshStandardMaterial color={sensors.ir_obstructed ? '#C82E2E' : '#475569'} roughness={0.4} />
          </RoundedBox>
          <Html position={[0, 0.62, 0]} center distanceFactor={10}>
            <div
              style={{
                ...tinyLabel,
                backgroundColor: sensors.ir_obstructed ? '#B91C1C' : 'rgba(15,23,34,0.88)',
                color: '#FFFFFF',
                pointerEvents: 'auto',
                cursor: 'pointer',
              }}
              onClick={(e) => {
                e.stopPropagation();
                onToggleIrBlock();
              }}
            >
              {sensors.ir_obstructed ? 'IR Terhalang (Klik Buka)' : 'Halangi IR'}
            </div>
          </Html>
        </group>
      </group>

      {/* ==================================================================== */}
      {/* 7. BOTTOM-RIGHT: REALISTIC 3D 2-CH BLUE SONGLE RELAY MODULE          */}
      {/* ==================================================================== */}
      <group
        position={[3.42, 0.04, 2.08]}
        onClick={(e) => {
          e.stopPropagation();
          onSelectGroup('relay');
        }}
        {...ptr}
      >
        {/* Deep Navy/Black Relay Module PCB */}
        <RoundedBox args={[2.46, 0.06, 1.54]} radius={0.02} smoothness={3} position={[0, 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#182233" roughness={0.32} metalness={0.2} />
        </RoundedBox>

        {/* TWO Iconic Glossy Royal-Blue Songle Relay Cubes with White Top Print */}
        {[
          { tex: relay1Tex, closed: sensors.relay_1_closed, z: -0.36 },
          { tex: relay2Tex, closed: sensors.relay_2_closed, z: 0.36 },
        ].map((r, idx) => (
          <group key={idx} position={[0.04, 0.06, r.z]}>
            <RoundedBox args={[0.96, 0.54, 0.62]} radius={0.025} smoothness={3} position={[0, 0.27, 0]} castShadow receiveShadow>
              <meshStandardMaterial color="#1462B8" roughness={0.22} metalness={0.08} />
            </RoundedBox>
            <mesh position={[0, 0.542, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.88, 0.54]} />
              <meshStandardMaterial map={r.tex} roughness={0.25} />
            </mesh>

            {/* White PC817 Optocoupler Chip */}
            <RoundedBox args={[0.20, 0.11, 0.16]} radius={0.01} smoothness={2} position={[-0.78, 0.055, 0]} castShadow>
              <meshStandardMaterial color="#F1F5F9" roughness={0.4} />
            </RoundedBox>

            {/* Glowing Channel Status SMD LED */}
            <mesh position={[-0.58, 0.04, 0]}>
              <sphereGeometry args={[0.045, 12, 12]} />
              <meshStandardMaterial
                color={r.closed ? '#22C55E' : '#EF4444'}
                emissive={r.closed ? '#22C55E' : '#EF4444'}
                emissiveIntensity={2.5}
              />
            </mesh>

            {/* Bright Green 3-Way AC Screw Terminal Block (NO / COM / NC) */}
            <RoundedBox args={[0.36, 0.38, 0.56]} radius={0.015} smoothness={2} position={[0.86, 0.19, 0]} castShadow>
              <meshStandardMaterial color="#15803D" roughness={0.36} />
            </RoundedBox>
            {[-0.18, 0, 0.18].map((sz, sIdx) => (
              <mesh key={sIdx} position={[0.86, 0.385, sz]}>
                <cylinderGeometry args={[0.055, 0.055, 0.018, 14]} />
                <meshStandardMaterial color="#D6DCE4" metalness={0.92} roughness={0.18} />
              </mesh>
            ))}
          </group>
        ))}

        {/* Yellow JD-VCC Optical Isolation Jumper Cap */}
        <RoundedBox args={[0.14, 0.22, 0.22]} radius={0.015} smoothness={2} position={[-1.02, 0.17, 0.52]} castShadow>
          <meshStandardMaterial color="#FACC15" roughness={0.35} />
        </RoundedBox>

        {/* Control Input Header Pins (IN1, IN2) Left Edge */}
        {[-0.32, 0.16].map((pz, i) => (
          <group key={i} position={[-1.12, 0.10, pz]}>
            <mesh>
              <boxGeometry args={[0.10, 0.07, 0.10]} />
              <meshStandardMaterial color="#14171C" />
            </mesh>
            <mesh position={[0, 0.07, 0]}>
              <boxGeometry args={[0.028, 0.14, 0.028]} />
              <meshStandardMaterial color="#EAB308" metalness={0.95} roughness={0.14} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
};
