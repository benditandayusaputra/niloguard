import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { TelemetryPacket } from '../../types/telemetry';
import {
  createEnclosureLidTexture,
  createEsdMatTexture,
  createEsp32PcbTexture,
  createEsp32ShieldTexture,
  createPzemPcbTexture,
  createSongleRelayTexture,
  drawLiveOledCanvas,
} from './pcbTextures';

export type EnclosureLidMode = 'closed' | 'hinged' | 'exploded';

interface EnclosureNode3DProps {
  telemetry: TelemetryPacket;
  lidMode: EnclosureLidMode;
  showCallouts: boolean;
  onToggleLid: () => void;
}

/** Realistic Industrial IP54 NiloGuard Enclosure (180x135x68mm scale) with Open/Close/Exploded Lid! */
export const EnclosureNode3D: React.FC<EnclosureNode3DProps> = ({
  telemetry,
  lidMode,
  showCallouts,
  onToggleLid,
}) => {
  const { electrical, sensors, closed_loop, anomaly } = telemetry;

  const esdTex = useMemo(() => createEsdMatTexture(), []);
  const lidTex = useMemo(() => createEnclosureLidTexture(), []);
  const espPcbTex = useMemo(() => createEsp32PcbTexture(), []);
  const shieldTex = useMemo(() => createEsp32ShieldTexture(), []);
  const pzemTex = useMemo(() => createPzemPcbTexture(), []);
  const relay1Tex = useMemo(() => createSongleRelayTexture('CH1 · LAMPU'), []);
  const relay2Tex = useMemo(() => createSongleRelayTexture('CH2 · COLOKAN'), []);

  // Live updating SSD1306 OLED canvas visible straight through the closed acrylic viewing window!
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

  const lidPivotRef = useRef<THREE.Group>(null);
  const lidExplodeRef = useRef<THREE.Group>(null);
  const radarWavesRef = useRef<THREE.Group>(null);
  const irWavesRef = useRef<THREE.Group>(null);

  const txBlink = telemetry.tick % 2 === 0;
  const irFiring =
    sensors.ir_tx_active ||
    closed_loop.fsm_state === 'ACTUATING_IR' ||
    closed_loop.fsm_state === 'IR_RETRY';

  const statusColor = anomaly.detected
    ? '#EF4444'
    : closed_loop.fsm_state === 'ESCALATED_BLOCKED' || closed_loop.fsm_state === 'IR_RETRY'
      ? '#EF4444'
      : closed_loop.fsm_state === 'VERIFYING_IR_DROP' || closed_loop.fsm_state === 'GRACE_COUNTDOWN'
        ? '#F59E0B'
        : '#10B981';

  // Smooth hinged / exploded lid animation + live radar & IR emission
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    if (lidPivotRef.current && lidExplodeRef.current) {
      const targetAngle = lidMode === 'hinged' ? -1.85 : 0.0; // Hinges cleanly open ~106 deg backward!
      const targetLift = lidMode === 'exploded' ? 2.15 : 0.0; // Lifts straight up for CAD exploded view!
      lidPivotRef.current.rotation.x = THREE.MathUtils.lerp(
        lidPivotRef.current.rotation.x,
        targetAngle,
        dt * 5.2
      );
      lidExplodeRef.current.position.y = THREE.MathUtils.lerp(
        lidExplodeRef.current.position.y,
        targetLift,
        dt * 5.2
      );
    }

    if (radarWavesRef.current && sensors.mmwave_detected) {
      radarWavesRef.current.children.forEach((child, idx) => {
        const p = (t * 0.8 + idx / 3) % 1;
        child.position.z = p * 1.45;
        const s = 0.4 + p * 1.4;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(p * Math.PI) * 0.55;
      });
    }

    if (irWavesRef.current && irFiring) {
      irWavesRef.current.children.forEach((child, idx) => {
        const p = (t * 2.1 + idx / 3) % 1;
        child.position.z = p * 1.3;
        const s = 0.35 + p * 1.25;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(p * Math.PI) * 0.85;
      });
    }
  });

  // Enclosure outer dimensions: 4.80 (W) x 1.22 (H) x 3.60 (D)
  const shellColor = '#DFDDD6';
  const innerShellColor = '#CECCC4';
  const gasketColor = '#20242B';
  const isExploded = lidMode === 'exploded';

  // Internal curved harnesses connecting HV -> ESP32 -> LV modules cleanly inside the box
  const harnessCurves = useMemo(() => {
    const mk = (pts: Array<[number, number, number]>) =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))),
        20,
        0.024,
        8,
        false
      );
    return [
      { geo: mk([[-0.82, 0.42, -0.75], [-0.20, 0.52, -0.58], [0.22, 0.46, -0.25]]), col: '#3B82F6' }, // UART2 PZEM
      { geo: mk([[-0.82, 0.42, -0.58], [-0.18, 0.48, -0.35], [0.22, 0.46, -0.05]]), col: '#60A5FA' },
      { geo: mk([[-0.76, 0.42, 0.62], [-0.15, 0.48, 0.58], [0.22, 0.46, 0.42]]), col: '#F59E0B' }, // Relay Z1/Z2
      { geo: mk([[-0.76, 0.42, 0.92], [-0.15, 0.46, 0.82], [0.22, 0.46, 0.62]]), col: '#EAB308' },
      { geo: mk([[1.12, 0.46, -0.28], [1.46, 0.72, -0.45], [1.46, 0.88, -0.52]]), col: '#10B981' }, // I2C OLED
      { geo: mk([[1.12, 0.46, 0.28], [1.48, 0.50, 0.62], [1.62, 0.44, 0.96]]), col: '#38BDF8' }, // UART1 mmWave
      { geo: mk([[1.12, 0.46, 0.58], [1.18, 0.48, 1.12], [0.85, 0.56, 1.56]]), col: '#EF4444' }, // IR 38kHz LED
    ];
  }, []);

  const calloutStyle: React.CSSProperties = {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: '9.5px',
    fontWeight: 700,
    padding: '3px 7px',
    borderRadius: '5px',
    backgroundColor: 'rgba(18, 22, 29, 0.9)',
    color: '#F1F5F9',
    border: '1px solid rgba(148, 163, 184, 0.35)',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    userSelect: 'none',
    boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
  };

  return (
    <group>
      {/* Walnut Desk + Subtle ESD Mat beneath Enclosure */}
      <mesh position={[0, -0.14, 0]} receiveShadow>
        <boxGeometry args={[18, 0.22, 13]} />
        <meshStandardMaterial color="#4A3B2D" roughness={0.72} metalness={0.05} />
      </mesh>
      <RoundedBox args={[9.4, 0.06, 6.4]} radius={0.03} smoothness={3} position={[0, 0.0, 0]} receiveShadow>
        <meshStandardMaterial map={esdTex} roughness={0.85} metalness={0.04} />
      </RoundedBox>

      {/* ==================================================================== */}
      {/* ENCLOSURE LOWER HOUSING (HOLLOW INDUSTRIAL ABS IP54 JUNCTION BOX)    */}
      {/* ==================================================================== */}
      <group position={[0, 0.03, 0]}>
        {/* 4 External Wall / DIN-Rail Mounting Ears at Base Corners */}
        {[
          [-2.58, -1.35],
          [2.58, -1.35],
          [-2.58, 1.35],
          [2.58, 1.35],
        ].map(([ex, ez], idx) => (
          <group key={idx} position={[ex, 0.08, ez]}>
            <RoundedBox args={[0.42, 0.16, 0.46]} radius={0.03} smoothness={2} castShadow receiveShadow>
              <meshStandardMaterial color={shellColor} roughness={0.5} />
            </RoundedBox>
            <mesh position={[0, 0.082, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.06, 0.10, 18]} />
              <meshStandardMaterial color="#9CA3AF" metalness={0.7} roughness={0.3} />
            </mesh>
          </group>
        ))}

        {/* Bottom Base Slab */}
        <RoundedBox args={[4.80, 0.14, 3.60]} radius={0.04} smoothness={3} position={[0, 0.07, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={shellColor} roughness={0.48} metalness={0.06} />
        </RoundedBox>

        {/* 4 Outer Enclosure Walls (Forming True Hollow Interior!) */}
        {/* Back Wall (Z = -1.72) */}
        <RoundedBox args={[4.80, 1.12, 0.16]} radius={0.03} smoothness={2} position={[0, 0.64, -1.72]} castShadow receiveShadow>
          <meshStandardMaterial color={shellColor} roughness={0.48} transparent={isExploded} opacity={isExploded ? 0.38 : 1} depthWrite={!isExploded} />
        </RoundedBox>
        {/* Front Wall (Z = +1.72) */}
        <RoundedBox args={[4.80, 1.12, 0.16]} radius={0.03} smoothness={2} position={[0, 0.64, 1.72]} castShadow receiveShadow>
          <meshStandardMaterial color={shellColor} roughness={0.48} transparent={isExploded} opacity={isExploded ? 0.30 : 1} depthWrite={!isExploded} />
        </RoundedBox>
        {/* Left Wall (X = -2.32) */}
        <RoundedBox args={[0.16, 1.12, 3.46]} radius={0.03} smoothness={2} position={[-2.32, 0.64, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={shellColor} roughness={0.48} transparent={isExploded} opacity={isExploded ? 0.38 : 1} depthWrite={!isExploded} />
        </RoundedBox>
        {/* Right Wall (X = +2.32) */}
        <RoundedBox args={[0.16, 1.12, 3.46]} radius={0.03} smoothness={2} position={[2.32, 0.64, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={shellColor} roughness={0.48} transparent={isExploded} opacity={isExploded ? 0.38 : 1} depthWrite={!isExploded} />
        </RoundedBox>

        {/* Internal Anodized Aluminum Mounting Subplate & Rear DIN-Rail Channel */}
        <mesh position={[0, 0.145, 0]} receiveShadow>
          <boxGeometry args={[4.38, 0.02, 3.18]} />
          <meshStandardMaterial color="#B5BBC3" metalness={0.65} roughness={0.42} />
        </mesh>

        {/* Cooling Ventilation Louvers + Micro-USB Service Port Cap on Right Side Wall */}
        {[-0.65, -0.45, -0.25, -0.05, 0.15, 0.35].map((vz, idx) => (
          <mesh key={idx} position={[2.405, 0.62, vz]}>
            <boxGeometry args={[0.02, 0.42, 0.08]} />
            <meshStandardMaterial color="#3A404B" roughness={0.7} />
          </mesh>
        ))}
        <group position={[2.405, 0.42, 0.85]}>
          <RoundedBox args={[0.04, 0.24, 0.32]} radius={0.01} smoothness={2}>
            <meshStandardMaterial color="#20252D" roughness={0.6} />
          </RoundedBox>
          <mesh position={[0.022, 0, 0]}>
            <boxGeometry args={[0.01, 0.08, 0.18]} />
            <meshStandardMaterial color="#9CA3AF" metalness={0.85} roughness={0.25} />
          </mesh>
        </group>

        {/* Matte Black IP54 Silicone Perimeter Gasket Ring along Top Rim */}
        <mesh position={[0, 1.21, -1.72]}><boxGeometry args={[4.66, 0.035, 0.08]} /><meshStandardMaterial color={gasketColor} roughness={0.85} /></mesh>
        <mesh position={[0, 1.21, 1.72]}><boxGeometry args={[4.66, 0.035, 0.08]} /><meshStandardMaterial color={gasketColor} roughness={0.85} /></mesh>
        <mesh position={[-2.32, 1.21, 0]}><boxGeometry args={[0.08, 0.035, 3.46]} /><meshStandardMaterial color={gasketColor} roughness={0.85} /></mesh>
        <mesh position={[2.32, 1.21, 0]}><boxGeometry args={[0.08, 0.035, 3.46]} /><meshStandardMaterial color={gasketColor} roughness={0.85} /></mesh>

        {/* 4 Internal Corner Brass Threaded M3 Bosses */}
        {[
          [-2.14, -1.54],
          [2.14, -1.54],
          [-2.14, 1.54],
          [2.14, 1.54],
        ].map(([bx, bz], i) => (
          <group key={i} position={[bx, 0.64, bz]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.11, 0.12, 1.06, 16]} />
              <meshStandardMaterial color={innerShellColor} roughness={0.55} />
            </mesh>
            <mesh position={[0, 0.535, 0]}>
              <cylinderGeometry args={[0.052, 0.052, 0.04, 14]} />
              <meshStandardMaterial color="#D4AF37" metalness={0.92} roughness={0.2} />
            </mesh>
          </group>
        ))}

        {/* INTERNAL FLAME-RETARDANT DIELECTRIC BARRIER WALL (STRICT HV / LV SEPARATION!) */}
        <RoundedBox args={[0.07, 0.94, 3.24]} radius={0.015} smoothness={2} position={[-0.26, 0.62, 0]} castShadow>
          <meshStandardMaterial color="#DC2626" transparent opacity={0.34} roughness={0.2} metalness={0.08} />
        </RoundedBox>

        {/* ================================================================ */}
        {/* EXTERNAL FRONT INTERFACES (PG CABLE GLANDS, IR LENS, STATUS LED) */}
        {/* ================================================================ */}
        {/* 3 Nylon PG9/PG11 Cable Glands on Left-Front HV Edge + Real AC/CT Cables */}
        {[
          { x: -1.86, col: '#DC2626', lbl: 'AC IN' },
          { x: -1.32, col: '#2563EB', lbl: 'AC OUT' },
          { x: -0.78, col: '#181C24', lbl: 'CT 100A' },
        ].map((g, i) => (
          <group key={i} position={[g.x, 0.44, 1.88]}>
            {/* Hex Locknut */}
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.16, 0.16, 0.12, 6]} />
              <meshStandardMaterial color="#4B5563" roughness={0.42} />
            </mesh>
            {/* Domed Strain-Relief Nut */}
            <mesh position={[0, 0, 0.14]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.12, 0.15, 0.18, 16]} />
              <meshStandardMaterial color="#374151" roughness={0.45} />
            </mesh>
            {/* Exiting Insulated Cable */}
            <mesh position={[0, 0, 0.62]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.062, 0.062, 0.92, 14]} />
              <meshStandardMaterial color={g.col} roughness={0.5} />
            </mesh>
          </group>
        ))}

        {/* External Hinged Split-Core 100A CT Clamp attached to CT Gland Lead */}
        <group position={[-0.78, 0.44, 2.94]}>
          <RoundedBox args={[0.62, 0.44, 0.36]} radius={0.04} smoothness={3} castShadow>
            <meshStandardMaterial color="#19212D" roughness={0.38} />
          </RoundedBox>
          <RoundedBox args={[0.64, 0.14, 0.38]} radius={0.02} smoothness={2} position={[0, 0.18, 0]} castShadow>
            <meshStandardMaterial color="#1D5FD6" roughness={0.3} />
          </RoundedBox>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.07, 0.07, 1.4, 14]} />
            <meshStandardMaterial color="#DC2626" roughness={0.45} />
          </mesh>
        </group>

        {/* Front External 940nm IR Blaster Emitter Bezel (Protrudes cleanly outside box!) */}
        <group position={[0.85, 0.62, 1.82]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.13, 0.15, 0.10, 18]} />
            <meshStandardMaterial color="#181C22" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0, 0.08]}>
            <sphereGeometry args={[0.095, 18, 16]} />
            <meshStandardMaterial
              color={irFiring ? '#60A5FA' : '#1E293B'}
              emissive={irFiring ? '#3B82F6' : '#000000'}
              emissiveIntensity={irFiring ? 3.2 : 0}
              roughness={0.1}
            />
          </mesh>
          {irFiring && (
            <group ref={irWavesRef} position={[0, 0, 0.14]}>
              {[0, 1, 2].map((idx) => (
                <mesh key={idx}>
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

        {/* Front External Status LED Light-Pipe + Tactile Calibration Pushbutton */}
        <group position={[0.35, 0.62, 1.81]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 0.06, 16]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0, 0.04]}>
            <sphereGeometry args={[0.055, 14, 14]} />
            <meshStandardMaterial color={statusColor} emissive={statusColor} emissiveIntensity={2.6} />
          </mesh>
        </group>

        {/* Front 24GHz mmWave Radar Emission Waves Passing Through RF-Transparent Front Radome */}
        {sensors.mmwave_detected && (
          <group ref={radarWavesRef} position={[1.56, 0.62, 1.84]}>
            {[0, 1, 2].map((idx) => (
              <mesh key={idx}>
                <ringGeometry args={[0.24, 0.28, 32]} />
                <meshBasicMaterial color="#38BDF8" transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            ))}
          </group>
        )}

        {/* ================================================================ */}
        {/* INTERNAL REALISTIC BOARDS MOUNTED ON M3 BRASS STANDOFFS          */}
        {/* ================================================================ */}

        {/* HV BAY TOP-LEFT: PZEM-004T v3 Green PCB + HLK-PM01 Brick + Glass Fuse */}
        <group position={[-1.30, 0.28, -0.78]}>
          {[[-0.72, -0.46], [0.72, -0.46], [-0.72, 0.46], [0.72, 0.46]].map(([sx, sz], i) => (
            <mesh key={i} position={[sx, -0.075, sz]}>
              <cylinderGeometry args={[0.032, 0.032, 0.14, 10]} />
              <meshStandardMaterial color="#D4AF37" metalness={0.92} roughness={0.2} />
            </mesh>
          ))}
          <RoundedBox args={[1.64, 0.05, 1.12]} radius={0.015} smoothness={2} castShadow>
            <meshStandardMaterial map={pzemTex} roughness={0.34} metalness={0.14} />
          </RoundedBox>
          <RoundedBox args={[0.28, 0.28, 0.78]} radius={0.012} smoothness={2} position={[-0.64, 0.16, 0.04]} castShadow>
            <meshStandardMaterial color="#164E9E" roughness={0.38} />
          </RoundedBox>
          <mesh position={[-0.22, 0.17, 0.18]} castShadow>
            <cylinderGeometry args={[0.11, 0.11, 0.28, 16]} />
            <meshStandardMaterial color="#181C24" roughness={0.35} />
          </mesh>
          <RoundedBox args={[0.24, 0.18, 0.14]} radius={0.01} smoothness={2} position={[-0.20, 0.12, -0.18]}>
            <meshStandardMaterial color="#EAB308" roughness={0.35} />
          </RoundedBox>
        </group>

        {/* HV BAY MIDDLE: HLK-PM01 5V Isolated Power Module + 250V Glass Safety Fuse */}
        <group position={[-1.32, 0.30, 0.02]}>
          <RoundedBox args={[0.68, 0.30, 0.36]} radius={0.02} smoothness={2} position={[-0.36, 0, 0]} castShadow>
            <meshStandardMaterial color="#161A20" roughness={0.42} />
          </RoundedBox>
          {/* 250V 5x20mm Glass Safety Fuse */}
          <group position={[0.38, -0.04, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.055, 0.055, 0.36, 14]} />
              <meshPhysicalMaterial color="#E2F1FF" transparent opacity={0.45} roughness={0.08} />
            </mesh>
            {[-0.17, 0.17].map((fx, i) => (
              <mesh key={i} position={[fx, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.06, 0.06, 0.09, 14]} />
                <meshStandardMaterial color="#CBD5E1" metalness={0.92} roughness={0.18} />
              </mesh>
            ))}
          </group>
        </group>

        {/* HV BAY BOTTOM-LEFT: 2-Ch Blue Songle Relay Module on Brass Standoffs */}
        <group position={[-1.32, 0.28, 0.86]}>
          {[[-0.72, -0.48], [0.72, -0.48], [-0.72, 0.48], [0.72, 0.48]].map(([sx, sz], i) => (
            <mesh key={i} position={[sx, -0.075, sz]}>
              <cylinderGeometry args={[0.032, 0.032, 0.14, 10]} />
              <meshStandardMaterial color="#D4AF37" metalness={0.92} roughness={0.2} />
            </mesh>
          ))}
          <RoundedBox args={[1.64, 0.05, 1.18]} radius={0.015} smoothness={2} castShadow>
            <meshStandardMaterial color="#182233" roughness={0.34} />
          </RoundedBox>
          {[
            { tex: relay1Tex, closed: sensors.relay_1_closed, z: -0.26 },
            { tex: relay2Tex, closed: sensors.relay_2_closed, z: 0.28 },
          ].map((r, i) => (
            <group key={i} position={[0.04, 0.025, r.z]}>
              <RoundedBox args={[0.74, 0.44, 0.46]} radius={0.02} smoothness={2} position={[0, 0.22, 0]} castShadow>
                <meshStandardMaterial color="#1462B8" roughness={0.22} />
              </RoundedBox>
              <mesh position={[0, 0.442, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[0.66, 0.40]} />
                <meshStandardMaterial map={r.tex} roughness={0.25} />
              </mesh>
              <mesh position={[-0.48, 0.05, 0]}>
                <sphereGeometry args={[0.04, 10, 10]} />
                <meshStandardMaterial
                  color={r.closed ? '#22C55E' : '#EF4444'}
                  emissive={r.closed ? '#22C55E' : '#EF4444'}
                  emissiveIntensity={2.5}
                />
              </mesh>
              <RoundedBox args={[0.26, 0.30, 0.42]} radius={0.01} smoothness={2} position={[0.60, 0.15, 0]}>
                <meshStandardMaterial color="#15803D" roughness={0.36} />
              </RoundedBox>
            </group>
          ))}
        </group>

        {/* LV BAY CENTER-RIGHT: ESP32 DEVKIT V1 ON BRASS M3 STANDOFFS */}
        <group position={[0.66, 0.28, 0.14]}>
          {[[-0.48, -0.88], [0.48, -0.88], [-0.48, 0.88], [0.48, 0.88]].map(([sx, sz], i) => (
            <mesh key={i} position={[sx, -0.075, sz]}>
              <cylinderGeometry args={[0.032, 0.032, 0.14, 10]} />
              <meshStandardMaterial color="#D4AF37" metalness={0.92} roughness={0.2} />
            </mesh>
          ))}
          <RoundedBox args={[1.18, 0.05, 2.02]} radius={0.012} smoothness={2} castShadow>
            <meshStandardMaterial map={espPcbTex} roughness={0.34} metalness={0.14} />
          </RoundedBox>
          <RoundedBox args={[0.58, 0.11, 0.66]} radius={0.012} smoothness={2} position={[0, 0.08, -0.44]} castShadow>
            <meshStandardMaterial map={shieldTex} metalness={0.85} roughness={0.24} />
          </RoundedBox>
          <mesh position={[0, 0.03, -0.88]}>
            <boxGeometry args={[0.48, 0.008, 0.16]} />
            <meshStandardMaterial color="#E5B74B" metalness={0.95} roughness={0.14} />
          </mesh>
          <mesh position={[-0.14, 0.045, 0.12]}>
            <boxGeometry args={[0.05, 0.025, 0.035]} />
            <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={2.6} />
          </mesh>
          <mesh position={[0.14, 0.045, 0.12]}>
            <boxGeometry args={[0.05, 0.025, 0.035]} />
            <meshStandardMaterial
              color={txBlink ? '#38BDF8' : '#1E3A5F'}
              emissive={txBlink ? '#38BDF8' : '#000000'}
              emissiveIntensity={txBlink ? 2.8 : 0}
            />
          </mesh>
          {/* Twin Gold Pin Header Rails */}
          {[-0.50, 0.50].map((px, ci) => (
            <group key={ci} position={[px, 0.04, 0]}>
              {Array.from({ length: 12 }).map((_, pi) => (
                <mesh key={pi} position={[0, 0.08, -0.78 + pi * 0.142]}>
                  <boxGeometry args={[0.028, 0.16, 0.028]} />
                  <meshStandardMaterial color="#F5C542" metalness={0.95} roughness={0.12} />
                </mesh>
              ))}
            </group>
          ))}
        </group>

        {/* LV BAY UPPER-RIGHT: ELEVATED OLED 0.96" MOUNTED RIGHT UNDER LID WINDOW! */}
        <group position={[1.48, 0.92, -0.46]}>
          {/* 4 Tall Brass Standoffs lifting OLED flush beneath the viewing window */}
          {[
            [-0.56, -0.34],
            [0.56, -0.34],
            [-0.56, 0.34],
            [0.56, 0.34],
          ].map(([sx, sz], i) => (
            <mesh key={i} position={[sx, -0.40, sz]}>
              <cylinderGeometry args={[0.03, 0.03, 0.78, 10]} />
              <meshStandardMaterial color="#D4AF37" metalness={0.9} roughness={0.2} />
            </mesh>
          ))}
          <RoundedBox args={[1.32, 0.045, 0.92]} radius={0.015} smoothness={2} castShadow>
            <meshStandardMaterial color="#1646A8" roughness={0.3} />
          </RoundedBox>
          <mesh position={[0, 0.032, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.18, 0.62]} />
            <meshStandardMaterial map={oledTex} emissive="#FFFFFF" emissiveMap={oledTex} emissiveIntensity={1.15} roughness={0.1} />
          </mesh>
        </group>

        {/* LV BAY FRONT-RIGHT: HLK-LD2410B 24GHz mmWave RADAR FACING FRONT RADOME */}
        <group position={[1.64, 0.56, 1.05]} rotation={[0.42, 0, 0]}>
          <RoundedBox args={[0.92, 0.05, 0.72]} radius={0.012} smoothness={2} castShadow>
            <meshStandardMaterial color="#0E2046" roughness={0.3} />
          </RoundedBox>
          {[0, 1, 2, 3].map((col) => (
            <group key={col} position={[-0.27 + col * 0.18, 0.03, 0]}>
              <mesh position={[0, 0, -0.14]}><boxGeometry args={[0.10, 0.01, 0.18]} /><meshStandardMaterial color="#EAB308" metalness={0.96} roughness={0.12} /></mesh>
              <mesh position={[0, 0, 0.14]}><boxGeometry args={[0.10, 0.01, 0.18]} /><meshStandardMaterial color="#EAB308" metalness={0.96} roughness={0.12} /></mesh>
            </group>
          ))}
        </group>

        {/* Internal Neatly Routed Color-Coded Wire Harnesses */}
        {harnessCurves.map((h, i) => (
          <mesh key={i} geometry={h.geo}>
            <meshStandardMaterial color={h.col} roughness={0.45} />
          </mesh>
        ))}

        {/* 2 Heavy-Duty Rear Hinges at Z = -1.80 */}
        {[-1.35, 1.35].map((hx, i) => (
          <RoundedBox key={i} args={[0.42, 0.18, 0.16]} radius={0.04} smoothness={2} position={[hx, 1.22, -1.82]} castShadow>
            <meshStandardMaterial color="#374151" roughness={0.42} metalness={0.4} />
          </RoundedBox>
        ))}

        {/* Dashed Exploded CAD Vertical Assembly Guide Lines at 4 Corner Screws */}
        {isExploded &&
          [
            [-2.14, -1.54],
            [2.14, -1.54],
            [-2.14, 1.54],
            [2.14, 1.54],
          ].map(([gx, gz], i) => (
            <Line
              key={i}
              points={[
                [gx, 1.22, gz],
                [gx, 3.35, gz],
              ]}
              color="#60A5FA"
              lineWidth={1.3}
              dashed
              dashSize={0.10}
              gapSize={0.07}
            />
          ))}

        {/* ================================================================ */}
        {/* ANIMATED TOP LID (HINGES OPEN 106° OR EXPLODES VERTICALLY!)      */}
        {/* Built with REAL GEOMETRIC WINDOW CUTOUT above the live OLED!     */}
        {/* ================================================================ */}
        <group ref={lidExplodeRef} position={[0, 0, 0]}>
          <group
            ref={lidPivotRef}
            position={[0, 1.24, -1.80]}
            onClick={(e) => {
              e.stopPropagation();
              onToggleLid();
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              document.body.style.cursor = 'auto';
            }}
          >
            {/* Shift lid content forward by +1.80 from rear hinge pivot */}
            <group position={[0, 0.11, 1.80]}>
              {/* Lid Left Solid Plate (covers X: -2.42 .. +0.76) */}
              <RoundedBox args={[3.18, 0.22, 3.64]} radius={0.035} smoothness={3} position={[-0.83, 0, 0]} castShadow receiveShadow>
                <meshStandardMaterial color={shellColor} roughness={0.42} metalness={0.08} />
              </RoundedBox>
              {/* Lid Right Strip Beyond Window (X: +2.16 .. +2.42) */}
              <RoundedBox args={[0.26, 0.22, 3.64]} radius={0.03} smoothness={2} position={[2.29, 0, 0]} castShadow>
                <meshStandardMaterial color={shellColor} roughness={0.42} metalness={0.08} />
              </RoundedBox>
              {/* Lid Back Strip Above Window (X: +0.76 .. +2.16, Z: -1.82 .. -0.88) */}
              <RoundedBox args={[1.42, 0.22, 0.94]} radius={0.03} smoothness={2} position={[1.46, 0, -1.35]} castShadow>
                <meshStandardMaterial color={shellColor} roughness={0.42} metalness={0.08} />
              </RoundedBox>
              {/* Lid Front Strip Below Window (X: +0.76 .. +2.16, Z: -0.04 .. +1.82) */}
              <RoundedBox args={[1.42, 0.22, 1.86]} radius={0.03} smoothness={2} position={[1.46, 0, 0.89]} castShadow>
                <meshStandardMaterial color={shellColor} roughness={0.42} metalness={0.08} />
              </RoundedBox>

              {/* Top Industrial Faceplate Decal with 100% Transparent Cutout over OLED Window */}
              <mesh position={[0, 0.112, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[4.68, 3.50]} />
                <meshStandardMaterial map={lidTex} roughness={0.44} transparent alphaTest={0.05} />
              </mesh>

              {/* 2 Industrial Stainless Quick-Release Clasp Latches on Front Rim of Lid */}
              {[-1.35, 1.35].map((lx, i) => (
                <group key={i} position={[lx, -0.04, 1.84]}>
                  <RoundedBox args={[0.32, 0.28, 0.10]} radius={0.02} smoothness={2} castShadow>
                    <meshStandardMaterial color="#94A3B8" metalness={0.88} roughness={0.22} />
                  </RoundedBox>
                  <mesh position={[0, -0.10, 0.04]}>
                    <boxGeometry args={[0.20, 0.06, 0.05]} />
                    <meshStandardMaterial color="#334155" roughness={0.45} />
                  </mesh>
                </group>
              ))}

              {/* REAL TRANSPARENT ACRYLIC VIEWING WINDOW OVER LIVE OLED (X: 0.78..2.14, Z: -0.86..-0.06) */}
              <group position={[1.46, 0.08, -0.46]}>
                {/* Matte Dark Bezel Frame around OLED Window */}
                <mesh position={[0, 0.036, -0.42]}><boxGeometry args={[1.44, 0.025, 0.06]} /><meshStandardMaterial color="#1E242C" roughness={0.4} /></mesh>
                <mesh position={[0, 0.036, 0.42]}><boxGeometry args={[1.44, 0.025, 0.06]} /><meshStandardMaterial color="#1E242C" roughness={0.4} /></mesh>
                <mesh position={[-0.69, 0.036, 0]}><boxGeometry args={[0.06, 0.025, 0.90]} /><meshStandardMaterial color="#1E242C" roughness={0.4} /></mesh>
                <mesh position={[0.69, 0.036, 0]}><boxGeometry args={[0.06, 0.025, 0.90]} /><meshStandardMaterial color="#1E242C" roughness={0.4} /></mesh>
                {/* Crystal-Clear Anti-Glare Acrylic Pane */}
                <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[1.34, 0.80]} />
                  <meshPhysicalMaterial
                    color="#E8F4FF"
                    transparent
                    opacity={0.18}
                    roughness={0.06}
                    metalness={0.1}
                    clearcoat={1.0}
                  />
                </mesh>
              </group>

              {/* 4 Stainless Steel Socket-Head Corner Screws */}
              {[
                [-2.14, -1.54],
                [2.14, -1.54],
                [-2.14, 1.54],
                [2.14, 1.54],
              ].map(([sx, sz], i) => (
                <group key={i} position={[sx, 0.115, sz]}>
                  <mesh castShadow>
                    <cylinderGeometry args={[0.085, 0.085, 0.05, 16]} />
                    <meshStandardMaterial color="#D4DCE5" metalness={0.94} roughness={0.16} />
                  </mesh>
                  <mesh position={[0, 0.027, 0]}>
                    <cylinderGeometry args={[0.042, 0.042, 0.01, 6]} />
                    <meshStandardMaterial color="#374151" metalness={0.6} roughness={0.4} />
                  </mesh>
                </group>
              ))}
            </group>
          </group>
        </group>

        {/* Clean Engineering Callouts when Open / Exploded (Toggleable!) */}
        {showCallouts && lidMode !== 'closed' && (
          <>
            <Html position={[-1.32, 0.78, -0.78]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, borderColor: '#EF4444' }}>HV BAY · PZEM-004T v3</div>
            </Html>
            <Html position={[-1.32, 0.92, 0.78]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, borderColor: '#F59E0B' }}>RELAY SONGLE 2-CH (OPTO)</div>
            </Html>
            <Html position={[-0.26, 1.25, 0]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, backgroundColor: '#991B1B', color: '#FFFFFF' }}>
                SEKAT ISOLASI HV/LV
              </div>
            </Html>
            <Html position={[0.66, 0.78, 0.14]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, borderColor: '#3B82F6' }}>ESP32 DEVKIT V1 (M3 STANDOFF)</div>
            </Html>
            <Html position={[1.64, 0.98, 1.12]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, borderColor: '#38BDF8' }}>RADAR 24GHz mmWave</div>
            </Html>
            <Html position={[-0.78, 0.92, 2.95]} center distanceFactor={9.5}>
              <div style={{ ...calloutStyle, borderColor: '#10B981' }}>KLEM CT 100A · {electrical.i_rms.toFixed(2)}A</div>
            </Html>
          </>
        )}
      </group>
    </group>
  );
};
