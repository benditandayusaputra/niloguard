import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TelemetryPacket } from '../../types/telemetry';
import type { WireGroup } from './HardwareBoards3D';

interface JumperWires3DProps {
  telemetry: TelemetryPacket;
  focusGroup: WireGroup;
}

interface WireSpec {
  id: string;
  group: Exclude<WireGroup, 'all'>;
  color: string;
  start: [number, number, number];
  end: [number, number, number];
  arcHeight: number;
  midOffset?: [number, number, number];
  animated?: boolean;
  fast?: boolean;
  thick?: boolean;
  noDupont?: boolean;
}

/** Single realistic 3D arched silicone DuPont jumper wire with matte black pin housings at both ends. */
const CurvedJumperWire: React.FC<{
  spec: WireSpec;
  dimmed: boolean;
}> = ({ spec, dimmed }) => {
  const pulseRef = useRef<THREE.Mesh>(null);

  const { curve, geometry } = useMemo(() => {
    const p0 = new THREE.Vector3(...spec.start);
    const p3 = new THREE.Vector3(...spec.end);
    const mid = new THREE.Vector3().lerpVectors(p0, p3, 0.5);
    if (spec.midOffset) {
      mid.x += spec.midOffset[0];
      mid.y += spec.midOffset[1];
      mid.z += spec.midOffset[2];
    }
    const p1 = new THREE.Vector3().lerpVectors(p0, mid, 0.55);
    const p2 = new THREE.Vector3().lerpVectors(mid, p3, 0.45);
    p1.y = Math.max(p0.y, p3.y) + spec.arcHeight;
    p2.y = Math.max(p0.y, p3.y) + spec.arcHeight;
    mid.y = Math.max(p0.y, p3.y) + spec.arcHeight * 1.15;

    const c = new THREE.CatmullRomCurve3([p0, p1, mid, p2, p3]);
    const g = new THREE.TubeGeometry(c, 32, spec.thick ? 0.048 : 0.026, 10, false);
    return { curve: c, geometry: g };
  }, [spec]);

  useFrame((state) => {
    if (!pulseRef.current || !spec.animated || dimmed) return;
    const speed = spec.fast ? 1.5 : 0.55;
    const u = (state.clock.elapsedTime * speed) % 1;
    curve.getPointAt(u, pulseRef.current.position);
  });

  return (
    <group>
      <mesh geometry={geometry} castShadow>
        <meshStandardMaterial
          color={spec.color}
          roughness={0.42}
          metalness={0.05}
          transparent={dimmed}
          opacity={dimmed ? 0.16 : 1.0}
        />
      </mesh>

      {/* Authentic Black Plastic DuPont Connector Plugs at Both Ends (Leaving Gold Pin Base Visible!) */}
      {!spec.noDupont && (
        <>
          <mesh position={spec.start} castShadow>
            <boxGeometry args={[0.072, 0.13, 0.072]} />
            <meshStandardMaterial color="#14181F" roughness={0.48} transparent={dimmed} opacity={dimmed ? 0.2 : 1} />
          </mesh>
          <mesh position={spec.end} castShadow>
            <boxGeometry args={[0.072, 0.13, 0.072]} />
            <meshStandardMaterial color="#14181F" roughness={0.48} transparent={dimmed} opacity={dimmed ? 0.2 : 1} />
          </mesh>
        </>
      )}

      {/* Subtle Signal Flow Indicator Bead on Active Data Wires */}
      {spec.animated && !dimmed && (
        <mesh ref={pulseRef}>
          <sphereGeometry args={[spec.thick ? 0.072 : 0.045, 12, 12]} />
          <meshStandardMaterial
            color="#FFFFFF"
            emissive={spec.color}
            emissiveIntensity={2.4}
          />
        </mesh>
      )}
    </group>
  );
};

export const JumperWires3D: React.FC<JumperWires3DProps> = ({ telemetry, focusGroup }) => {
  const { electrical, sensors, closed_loop, anomaly } = telemetry;

  const irFiring =
    sensors.ir_tx_active ||
    closed_loop.fsm_state === 'ACTUATING_IR' ||
    closed_loop.fsm_state === 'IR_RETRY';

  const wires = useMemo<WireSpec[]>(
    () => [
      // 1. THICK 220V AC LIVE & NEUTRAL CABLES (Test Load Box -> Through CT Clamp -> PZEM AC Terminal)
      {
        id: 'ac_live',
        group: 'pzem',
        color: anomaly.detected ? '#EF4444' : '#DC2626',
        start: [-4.16, 0.22, 0.56],
        end: [-4.16, 0.26, -0.30],
        arcHeight: 0.04,
        thick: true,
        noDupont: true,
        animated: electrical.p_watts > 10,
      },
      {
        id: 'ac_live_2',
        group: 'pzem',
        color: anomaly.detected ? '#EF4444' : '#DC2626',
        start: [-4.16, 0.26, -0.30],
        end: [-4.34, 0.30, -1.20],
        arcHeight: 0.14,
        thick: true,
        noDupont: true,
        animated: electrical.p_watts > 10,
      },
      {
        id: 'ac_neutral',
        group: 'pzem',
        color: '#2563EB',
        start: [-3.72, 0.22, 0.56],
        end: [-4.34, 0.30, -1.44],
        arcHeight: 0.16,
        thick: true,
        noDupont: true,
      },

      // 2. PZEM-004T UART2 -> ESP32 EXACT PINS (TX->G16 [+0.82,1.00], RX->G17 [+0.82,0.81], 5V->VIN [-0.82,1.95], GND->GND [-0.82,1.76])
      {
        id: 'pzem_tx',
        group: 'pzem',
        color: '#3B82F6',
        start: [-2.30, 0.24, -1.71],
        end: [0.82, 0.34, 1.00],
        arcHeight: 0.68,
        midOffset: [-0.35, 0.08, -0.35],
        animated: true,
      },
      {
        id: 'pzem_rx',
        group: 'pzem',
        color: '#60A5FA',
        start: [-2.30, 0.24, -1.53],
        end: [0.82, 0.34, 0.81],
        arcHeight: 0.62,
        midOffset: [-0.28, 0.04, -0.25],
        animated: true,
      },
      {
        id: 'pzem_5v',
        group: 'pzem',
        color: '#DC2626',
        start: [-2.30, 0.24, -1.89],
        end: [-0.82, 0.34, 1.95],
        arcHeight: 0.58,
        midOffset: [-0.55, 0, 0.22],
      },
      {
        id: 'pzem_gnd',
        group: 'pzem',
        color: '#1E293B',
        start: [-2.30, 0.24, -1.35],
        end: [-0.82, 0.34, 1.76],
        arcHeight: 0.52,
        midOffset: [-0.45, 0, 0.16],
      },

      // 3. OLED 0.96" I2C -> ESP32 EXACT PINS (SCL->G22 [+0.82,-0.52], SDA->G21 [+0.82,+0.05], VCC->3V3 [+0.82,+1.95], GND->GND [+0.82,+1.76])
      {
        id: 'oled_scl',
        group: 'oled',
        color: '#06B6D4',
        start: [0.08, 0.24, -1.34],
        end: [0.82, 0.34, -0.52],
        arcHeight: 0.36,
        animated: true,
      },
      {
        id: 'oled_sda',
        group: 'oled',
        color: '#10B981',
        start: [0.24, 0.24, -1.34],
        end: [0.82, 0.34, 0.05],
        arcHeight: 0.42,
        animated: true,
      },
      {
        id: 'oled_vcc',
        group: 'oled',
        color: '#EF4444',
        start: [-0.08, 0.24, -1.34],
        end: [0.82, 0.34, 1.95],
        arcHeight: 0.72,
        midOffset: [1.15, 0, 0.12],
      },
      {
        id: 'oled_gnd',
        group: 'oled',
        color: '#1E293B',
        start: [-0.24, 0.24, -1.34],
        end: [0.82, 0.34, 1.76],
        arcHeight: 0.66,
        midOffset: [1.05, 0, 0.06],
      },

      // 4. HLK-LD2410B 24GHz mmWave Radar -> ESP32 EXACT PINS (G25 [-0.82,0.62], G26 [-0.82,0.81], G27 [-0.82,1.00])
      {
        id: 'mmw_tx',
        group: 'mmwave',
        color: '#38BDF8',
        start: [2.34, 0.24, -2.06],
        end: [-0.82, 0.34, 0.62],
        arcHeight: 0.76,
        midOffset: [0.22, 0.12, -0.22],
        animated: sensors.mmwave_detected,
      },
      {
        id: 'mmw_rx',
        group: 'mmwave',
        color: '#818CF8',
        start: [2.34, 0.24, -1.86],
        end: [-0.82, 0.34, 0.81],
        arcHeight: 0.70,
        midOffset: [0.16, 0.08, -0.14],
        animated: sensors.mmwave_detected,
      },
      {
        id: 'mmw_out',
        group: 'mmwave',
        color: sensors.mmwave_detected ? '#22C55E' : '#475569',
        start: [2.34, 0.24, -1.66],
        end: [-0.82, 0.34, 1.00],
        arcHeight: 0.64,
        midOffset: [0.10, 0.04, -0.06],
        animated: sensors.mmwave_detected,
      },

      // 5. ESP32 GPIO14 [-0.82, 1.19] -> Mini Breadboard IR Blaster 1kΩ Resistor Base Drive
      {
        id: 'ir_pwm',
        group: 'ir',
        color: irFiring ? '#EF4444' : '#F59E0B',
        start: [-0.82, 0.34, 1.19],
        end: [2.60, 0.34, -0.06],
        arcHeight: 0.56,
        midOffset: [0.0, 0.08, 0.25],
        animated: irFiring,
        fast: true,
      },

      // 6. ESP32 GPIO32 [-0.82, 0.24] & GPIO33 [-0.82, 0.43] -> 2-Ch Songle Optocoupler Relay IN1 / IN2
      {
        id: 'relay_in1',
        group: 'relay',
        color: sensors.relay_1_closed ? '#F59E0B' : '#EF4444',
        start: [-0.82, 0.34, 0.24],
        end: [2.30, 0.24, 1.76],
        arcHeight: 0.52,
        midOffset: [-0.12, 0.06, 0.55],
        animated: true,
      },
      {
        id: 'relay_in2',
        group: 'relay',
        color: sensors.relay_2_closed ? '#EAB308' : '#EF4444',
        start: [-0.82, 0.34, 0.43],
        end: [2.30, 0.24, 2.24],
        arcHeight: 0.48,
        midOffset: [-0.18, 0.04, 0.72],
        animated: true,
      },
    ],
    [anomaly.detected, electrical.p_watts, sensors.mmwave_detected, sensors.relay_1_closed, sensors.relay_2_closed, irFiring]
  );

  return (
    <group>
      {wires.map((spec) => (
        <CurvedJumperWire
          key={spec.id}
          spec={spec}
          dimmed={focusGroup !== 'all' && focusGroup !== spec.group}
        />
      ))}
    </group>
  );
};
