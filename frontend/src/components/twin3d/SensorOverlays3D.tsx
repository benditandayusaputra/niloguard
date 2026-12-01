import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { TelemetryPacket, ThemeMode } from '../../types/telemetry';

interface SensorOverlays3DProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
  showLabels: boolean;
}

const IR_ORIGIN = new THREE.Vector3(-2.57, 1.61, 1.38);
const AC_TARGET = new THREE.Vector3(0.11, 2.36, -1.94);

/** Samples a 3D polyline smoothly by parameter u in [0, 1] for flowing energy particles. */
function samplePolyline(pts: THREE.Vector3[], u: number, out: THREE.Vector3): THREE.Vector3 {
  if (pts.length < 2) return out.copy(pts[0]);
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pts[i].distanceTo(pts[i + 1]);
    segLens.push(d);
    total += d;
  }
  let target = THREE.MathUtils.clamp(u, 0, 0.9999) * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const t = segLens[i] > 1e-5 ? target / segLens[i] : 0;
      return out.lerpVectors(pts[i], pts[i + 1], t);
    }
    target -= segLens[i];
  }
  return out.copy(pts[pts.length - 1]);
}

const FlowingConduit: React.FC<{
  points: Array<[number, number, number]>;
  active: boolean;
  color: string;
  speed: number;
  particleCount?: number;
}> = ({ points, active, color, speed, particleCount = 4 }) => {
  const vecs = useMemo(() => points.map((p) => new THREE.Vector3(...p)), [points]);
  const groupRef = useRef<THREE.Group>(null);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    if (!groupRef.current || !active) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, idx) => {
      const u = (t * speed + idx / particleCount) % 1;
      samplePolyline(vecs, u, tmp);
      child.position.copy(tmp);
    });
  });

  return (
    <group>
      <Line
        points={points}
        color={color}
        lineWidth={active ? 2.6 : 1.0}
        transparent
        opacity={active ? 0.88 : 0.3}
      />
      {active && (
        <group ref={groupRef}>
          {Array.from({ length: particleCount }).map((_, idx) => (
            <mesh key={idx}>
              <sphereGeometry args={[0.032, 12, 12]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={1.6}
                roughness={0.2}
              />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
};

export const SensorOverlays3D: React.FC<SensorOverlays3DProps> = ({
  telemetry,
  theme,
  showLabels,
}) => {
  const { sensors, closed_loop, appliances, anomaly } = telemetry;
  const isDark = theme === 'slate';

  const obstacleRef = useRef<THREE.Group>(null);
  const irWavesRef = useRef<THREE.Group>(null);
  const radarWavesRef = useRef<THREE.Group>(null);
  const radarConeRef = useRef<THREE.Mesh>(null);

  const blockPoint = useMemo(() => new THREE.Vector3().lerpVectors(IR_ORIGIN, AC_TARGET, 0.68), []);
  const irEndPoint = sensors.ir_obstructed ? blockPoint : AC_TARGET;

  const irDirQuat = useMemo(() => {
    const dir = AC_TARGET.clone().sub(IR_ORIGIN).normalize();
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    return q;
  }, []);

  const irBeamVisible =
    sensors.ir_tx_active ||
    closed_loop.fsm_state === 'ACTUATING_IR' ||
    closed_loop.fsm_state === 'VERIFYING_IR_DROP' ||
    closed_loop.fsm_state === 'IR_RETRY' ||
    closed_loop.fsm_state === 'ESCALATED_BLOCKED';

  const radarStart = useMemo(() => new THREE.Vector3(-2.60, 2.32, 0.65), []);
  const radarTarget = useMemo(() => new THREE.Vector3(0.45, 0.88, 0.25), []);
  const radarQuaternion = useMemo(() => {
    const dir = radarTarget.clone().sub(radarStart).normalize();
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    return q;
  }, [radarStart, radarTarget]);

  const radarRingQuat = useMemo(() => {
    const dir = radarTarget.clone().sub(radarStart).normalize();
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    return q;
  }, [radarStart, radarTarget]);

  const radarMid = useMemo(() => new THREE.Vector3().lerpVectors(radarStart, radarTarget, 0.52), [radarStart, radarTarget]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    // Slide physical IR obstruction stand smoothly into/out of path
    if (obstacleRef.current) {
      const targetX = sensors.ir_obstructed ? blockPoint.x : blockPoint.x + 2.4;
      const targetScale = sensors.ir_obstructed ? 1 : 0.001;
      obstacleRef.current.position.x = THREE.MathUtils.lerp(obstacleRef.current.position.x, targetX, dt * 5.5);
      const nextScale = THREE.MathUtils.lerp(obstacleRef.current.scale.x, targetScale, dt * 6);
      obstacleRef.current.scale.setScalar(nextScale);
      obstacleRef.current.visible = nextScale > 0.03;
    }

    // Expanding 3D infrared wavefront rings traveling from NiloGuard -> AC (or stopping at obstacle!)
    if (irWavesRef.current && irBeamVisible) {
      irWavesRef.current.children.forEach((child, idx) => {
        const frac = (t * 1.15 + idx / 4) % 1;
        child.position.lerpVectors(IR_ORIGIN, irEndPoint, frac);
        const s = 0.55 + frac * 1.35;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        mat.opacity = Math.sin(frac * Math.PI) * 0.78;
      });
    }

    // Sweeping 24GHz mmWave radar wave rings
    if (radarWavesRef.current) {
      radarWavesRef.current.children.forEach((child, idx) => {
        const frac = (t * 0.55 + idx / 3) % 1;
        child.position.lerpVectors(radarStart, radarTarget, frac);
        const s = 0.35 + frac * 2.2;
        child.scale.set(s, s, 1);
        const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        const base = sensors.mmwave_detected ? 0.36 : 0.14;
        mat.opacity = Math.sin(frac * Math.PI) * base;
      });
    }

    if (radarConeRef.current) {
      const mat = radarConeRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (sensors.mmwave_detected ? 0.075 : 0.025) + Math.sin(t * 2) * 0.015;
    }
  });

  const isActive = (id: string) => appliances.some((a) => a.id === id && a.actual_on);
  const isVacant = sensors.occupancy_mode === 'vacant';

  const conduitColor = (id: string, essential = false) => {
    if (!isActive(id)) return isDark ? '#323A46' : '#CFCAC0';
    if (essential) return '#0E7A56';
    if (id === 'ac_split' && anomaly.detected) return '#C82E2E';
    if (isVacant) return '#C82E2E';
    return '#D97706';
  };

  const conduits: Array<{ id: string; essential?: boolean; speed: number; count: number; points: Array<[number, number, number]> }> = [
    {
      id: 'ac_split',
      speed: 0.42,
      count: 6,
      points: [
        [-2.62, 1.72, 0.92],
        [-2.62, 2.56, 0.92],
        [-2.62, 2.56, -2.16],
        [0.52, 2.56, -2.16],
        [0.52, 2.45, -2.16],
      ],
    },
    {
      id: 'fridge',
      essential: true,
      speed: 0.22,
      count: 3,
      points: [
        [-2.62, 1.24, 0.84],
        [-2.62, 0.16, 0.84],
        [-2.62, 0.16, -1.72],
        [-2.35, 0.16, -1.72],
      ],
    },
    {
      id: 'dispenser',
      speed: 0.32,
      count: 4,
      points: [
        [-2.62, 1.24, 1.00],
        [-2.62, 0.10, 1.00],
        [-2.62, 0.10, -2.14],
        [-1.44, 0.10, -2.14],
        [-1.44, 0.10, -1.85],
      ],
    },
    {
      id: 'led_lights',
      speed: 0.28,
      count: 3,
      points: [
        [-2.62, 1.72, 0.92],
        [-2.62, 2.79, 0.92],
        [-0.85, 2.79, 0.62],
      ],
    },
    {
      id: 'workstation',
      speed: 0.30,
      count: 4,
      points: [
        [-2.62, 1.24, 1.00],
        [-2.62, 0.025, 1.00],
        [0.95, 0.025, 1.00],
        [0.95, 0.025, -0.22],
      ],
    },
  ];

  const pillStyle: React.CSSProperties = {
    fontFamily: "'IBM Plex Sans', sans-serif",
    fontSize: '11px',
    fontWeight: 600,
    padding: '5px 11px',
    borderRadius: '999px',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    userSelect: 'none',
    boxShadow: '0 6px 18px rgba(0,0,0,0.16)',
  };

  return (
    <group>
      {/* Animated 3D Electricity Flow along Conduits */}
      {conduits.map((c) => (
        <FlowingConduit
          key={c.id}
          points={c.points}
          active={isActive(c.id)}
          color={conduitColor(c.id, c.essential)}
          speed={c.speed}
          particleCount={c.count}
        />
      ))}

      {/* 24GHz mmWave Radar Frustum + Sweeping Volumetric Wave Arcs */}
      <mesh ref={radarConeRef} position={radarMid} quaternion={radarQuaternion}>
        <coneGeometry args={[1.45, 3.35, 32, 1, true]} />
        <meshBasicMaterial
          color={sensors.mmwave_detected ? '#235CD7' : '#71717A'}
          transparent
          opacity={0.06}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <group ref={radarWavesRef}>
        {[0, 1, 2].map((idx) => (
          <mesh key={idx} quaternion={radarRingQuat}>
            <ringGeometry args={[0.36, 0.40, 36]} />
            <meshBasicMaterial
              color={sensors.mmwave_detected ? '#235CD7' : '#8E96A3'}
              transparent
              opacity={0.25}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      {/* 38kHz Closed-Loop IR Beam + Expanding Wavefront Rings */}
      {irBeamVisible && (
        <group>
          <Line
            points={[
              [IR_ORIGIN.x, IR_ORIGIN.y, IR_ORIGIN.z],
              [irEndPoint.x, irEndPoint.y, irEndPoint.z],
            ]}
            color={sensors.ir_obstructed ? '#C82E2E' : '#235CD7'}
            lineWidth={2.4}
            dashed
            dashSize={0.14}
            gapSize={0.08}
          />
          <group ref={irWavesRef}>
            {[0, 1, 2, 3].map((idx) => (
              <mesh key={idx} quaternion={irDirQuat}>
                <ringGeometry args={[0.06, 0.09, 24]} />
                <meshBasicMaterial
                  color={sensors.ir_obstructed ? '#E53935' : '#235CD7'}
                  transparent
                  opacity={0.7}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            ))}
          </group>
          {sensors.ir_obstructed && (
            <mesh position={blockPoint} rotation={[0, -0.75, 0]}>
              <ringGeometry args={[0.10, 0.17, 28]} />
              <meshBasicMaterial color="#C82E2E" side={THREE.DoubleSide} />
            </mesh>
          )}
        </group>
      )}

      {/* Physical Acoustic Obstruction Board (slides in front of AC receiver) */}
      <group
        ref={obstacleRef}
        position={[blockPoint.x + 2.4, 0, blockPoint.z]}
        rotation={[0, -0.75, 0]}
        scale={0.001}
        visible={false}
      >
        <RoundedBox args={[0.74, 2.38, 0.048]} radius={0.016} smoothness={3} position={[0, 1.32, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={isDark ? '#3F3434' : '#ECE4E0'} roughness={0.68} />
        </RoundedBox>
        <mesh position={[0, 2.12, 0.027]}>
          <boxGeometry args={[0.62, 0.12, 0.008]} />
          <meshStandardMaterial color="#C82E2E" roughness={0.35} />
        </mesh>
        <RoundedBox args={[0.78, 0.05, 0.28]} radius={0.01} smoothness={2} position={[0, 0.028, 0]}>
          <meshStandardMaterial color="#262C34" roughness={0.45} metalness={0.35} />
        </RoundedBox>
      </group>

      {/* Contextual Plain-Language 3D Event Badges */}
      {showLabels && (
        <>
          {sensors.pir_false_vacant && (
            <Html position={[0.45, 1.56, 0.35]} center distanceFactor={8.5}>
              <div style={{ ...pillStyle, backgroundColor: '#235CD7', color: '#FFFFFF' }}>
                Radar mmWave: Orang Duduk Terdeteksi · PIR Gagal
              </div>
            </Html>
          )}

          {closed_loop.fsm_state === 'VERIFIED_SAVED' && (
            <Html position={[-2.18, 1.56, -1.72]} center distanceFactor={9}>
              <div style={{ ...pillStyle, backgroundColor: '#0E7A56', color: '#FFFFFF' }}>
                Kulkas Aman (Tidak Ikut Dimatikan)
              </div>
            </Html>
          )}

          {(closed_loop.fsm_state === 'VERIFYING_IR_DROP' ||
            closed_loop.fsm_state === 'IR_RETRY' ||
            closed_loop.fsm_state === 'ESCALATED_BLOCKED' ||
            anomaly.detected) && (
            <Html position={[0.52, 2.74, -2.0]} center distanceFactor={8.5}>
              <div
                style={{
                  ...pillStyle,
                  backgroundColor: closed_loop.fsm_state === 'VERIFYING_IR_DROP' ? '#C2670A' : '#C82E2E',
                  color: '#FFFFFF',
                }}
              >
                {anomaly.detected
                  ? `Peringatan: Daya AC Melonjak +${Math.round(anomaly.residual_watts)}W`
                  : closed_loop.fsm_state === 'ESCALATED_BLOCKED'
                    ? 'Sinyal IR Terhalang — AC Masih Menyala!'
                    : closed_loop.fsm_state === 'IR_RETRY'
                      ? `AC Belum Mati · Kirim Ulang IR (${closed_loop.ir_retry_count}/${closed_loop.ir_max_retries})`
                      : 'AI Memeriksa Penurunan Daya AC...'}
              </div>
            </Html>
          )}
        </>
      )}
    </group>
  );
};
