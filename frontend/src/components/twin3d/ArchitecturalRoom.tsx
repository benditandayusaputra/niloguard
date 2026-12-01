import React, { useMemo } from 'react';
import { RoundedBox } from '@react-three/drei';
import type { ThemeMode } from '../../types/telemetry';
import { createWhiteboardTexture, createWoodFloorTexture } from './textures';

interface ArchitecturalRoomProps {
  theme: ThemeMode;
  relay1Closed: boolean;
  relay2Closed: boolean;
  fsmState: string;
  anomalyDetected: boolean;
  lightsOn: boolean;
}

export const ArchitecturalRoom: React.FC<ArchitecturalRoomProps> = ({
  theme,
  relay1Closed,
  relay2Closed,
  fsmState,
  anomalyDetected,
  lightsOn,
}) => {
  const isDark = theme === 'slate';

  const woodTex = useMemo(() => createWoodFloorTexture(isDark), [isDark]);
  const boardTex = useMemo(() => createWhiteboardTexture(isDark), [isDark]);

  const wallColor = isDark ? '#21262F' : '#F4F1EA';
  const wallCapColor = isDark ? '#171B22' : '#DCD7CC';
  const plinthColor = isDark ? '#14171D' : '#C8C2B6';
  const trimColor = isDark ? '#2D3440' : '#E3DED3';
  const slatWood = isDark ? '#634B35' : '#BC966E';
  const rugColor = isDark ? '#272E38' : '#E2DDD1';
  const deskWood = isDark ? '#70563C' : '#C49F77';

  const statusLedColor = anomalyDetected
    ? '#E53935'
    : fsmState === 'ESCALATED_BLOCKED' || fsmState === 'IR_RETRY'
      ? '#E53935'
      : fsmState === 'VERIFYING_IR_DROP' || fsmState === 'GRACE_COUNTDOWN'
        ? '#D97706'
        : '#0E9A6A';

  return (
    <group>
      {/* Multi-layered Architectural Plinth Base */}
      <RoundedBox args={[5.84, 0.14, 4.84]} radius={0.03} smoothness={4} position={[0, -0.11, 0]} receiveShadow castShadow>
        <meshStandardMaterial color={plinthColor} roughness={0.85} metalness={0.08} />
      </RoundedBox>
      <mesh position={[0, -0.025, 0]} receiveShadow>
        <boxGeometry args={[5.62, 0.035, 4.62]} />
        <meshStandardMaterial color={wallCapColor} roughness={0.75} metalness={0.05} />
      </mesh>

      {/* Satin Scandinavian Oak Floor */}
      <mesh position={[0, -0.003, 0]} receiveShadow>
        <boxGeometry args={[5.42, 0.01, 4.42]} />
        <meshStandardMaterial map={woodTex} roughness={0.58} metalness={0.06} />
      </mesh>

      {/* Woven Acoustic Area Rug with subtle border trim */}
      <group position={[0.48, 0.005, 0.16]}>
        <RoundedBox args={[2.55, 0.01, 2.05]} radius={0.004} smoothness={2} receiveShadow>
          <meshStandardMaterial color={isDark ? '#323A46' : '#D5CFC1'} roughness={0.95} />
        </RoundedBox>
        <RoundedBox args={[2.43, 0.012, 1.93]} radius={0.004} smoothness={2} position={[0, 0.001, 0]} receiveShadow>
          <meshStandardMaterial color={rugColor} roughness={0.95} />
        </RoundedBox>
      </group>

      {/* Back Cutaway Wall (flush mitered architectural corner) */}
      <mesh position={[-0.07, 1.44, -2.27]} receiveShadow castShadow>
        <boxGeometry args={[5.54, 2.88, 0.14]} />
        <meshStandardMaterial color={wallColor} roughness={0.86} />
      </mesh>
      <mesh position={[-0.07, 2.89, -2.27]}>
        <boxGeometry args={[5.56, 0.026, 0.16]} />
        <meshStandardMaterial color={wallCapColor} roughness={0.65} />
      </mesh>

      {/* Architectural Vertical Wooden Acoustic Slat Feature Wall (Right Side of Back Wall) */}
      <group position={[2.16, 1.44, -2.185]}>
        <mesh position={[0, 0, -0.012]}>
          <boxGeometry args={[0.96, 2.66, 0.01]} />
          <meshStandardMaterial color={isDark ? '#171A20' : '#2C2E33'} roughness={0.9} />
        </mesh>
        {Array.from({ length: 11 }).map((_, idx) => (
          <mesh key={idx} position={[-0.42 + idx * 0.084, 0, 0.008]} castShadow receiveShadow>
            <boxGeometry args={[0.044, 2.64, 0.026]} />
            <meshStandardMaterial color={slatWood} roughness={0.55} metalness={0.05} />
          </mesh>
        ))}
      </group>

      {/* Warm Linear Architectural Cove Light Strip along Top of Back Wall */}
      <mesh position={[0, 2.74, -2.185]}>
        <boxGeometry args={[5.2, 0.022, 0.03]} />
        <meshStandardMaterial
          color={lightsOn ? '#FFF4DC' : '#7A818A'}
          emissive={lightsOn ? '#FFE6B8' : '#000000'}
          emissiveIntensity={lightsOn ? 1.8 : 0}
          roughness={0.2}
        />
      </mesh>

      {/* Left Cutaway Wall */}
      <mesh position={[-2.77, 1.44, 0.005]} receiveShadow castShadow>
        <boxGeometry args={[0.14, 2.88, 4.41]} />
        <meshStandardMaterial color={wallColor} roughness={0.86} />
      </mesh>
      <mesh position={[-2.77, 2.89, 0.005]}>
        <boxGeometry args={[0.16, 0.026, 4.42]} />
        <meshStandardMaterial color={wallCapColor} roughness={0.65} />
      </mesh>

      {/* Recessed Baseboard Trims */}
      <mesh position={[0, 0.05, -2.192]}>
        <boxGeometry args={[5.4, 0.10, 0.018]} />
        <meshStandardMaterial color={trimColor} roughness={0.72} />
      </mesh>
      <mesh position={[-2.692, 0.05, 0]}>
        <boxGeometry args={[0.018, 0.10, 4.4]} />
        <meshStandardMaterial color={trimColor} roughness={0.72} />
      </mesh>

      {/* Recessed Architectural Daylight Window on Left Wall */}
      <group position={[-2.69, 1.72, -0.58]}>
        <RoundedBox args={[0.055, 1.32, 1.48]} radius={0.012} smoothness={3} castShadow>
          <meshStandardMaterial color={isDark ? '#323A46' : '#B9B5AA'} roughness={0.35} metalness={0.45} />
        </RoundedBox>
        <mesh position={[0.014, 0, 0]}>
          <boxGeometry args={[0.022, 1.20, 1.36]} />
          <meshStandardMaterial
            color={isDark ? '#1D2F47' : '#EBF4FD'}
            emissive={isDark ? '#1D2F47' : '#FFF7E6'}
            emissiveIntensity={isDark ? 0.35 : 0.85}
            roughness={0.08}
            metalness={0.15}
          />
        </mesh>
        <mesh position={[0.028, 0, 0]}>
          <boxGeometry args={[0.018, 1.22, 0.032]} />
          <meshStandardMaterial color={isDark ? '#3F4959' : '#9AA1AA'} roughness={0.35} metalness={0.5} />
        </mesh>
        {[-0.44, -0.28, -0.12, 0.04, 0.2, 0.36].map((yOff, i) => (
          <mesh key={i} position={[0.025, yOff, 0]} rotation={[0, 0, 0.15]}>
            <boxGeometry args={[0.014, 0.018, 1.32]} />
            <meshStandardMaterial color={isDark ? '#546070' : '#FAF8F3'} roughness={0.5} />
          </mesh>
        ))}
      </group>

      {/* Soft Window Daylight Cast onto Wood Floor */}
      {!isDark && (
        <mesh position={[-1.42, 0.004, -0.58]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.75, 1.30]} />
          <meshBasicMaterial color="#FFF6E2" transparent opacity={0.26} depthWrite={false} />
        </mesh>
      )}

      {/* Framed Smart Classroom Whiteboard */}
      <group position={[0.42, 1.48, -2.185]}>
        <RoundedBox args={[2.16, 1.08, 0.034]} radius={0.012} smoothness={3} castShadow>
          <meshStandardMaterial color={isDark ? '#3A4250' : '#B5B0A6'} roughness={0.35} metalness={0.4} />
        </RoundedBox>
        <mesh position={[0, 0, 0.019]}>
          <planeGeometry args={[2.06, 0.98]} />
          <meshStandardMaterial map={boardTex} roughness={0.28} metalness={0.05} />
        </mesh>
        <RoundedBox args={[1.38, 0.024, 0.065]} radius={0.006} smoothness={2} position={[0, -0.55, 0.045]}>
          <meshStandardMaterial color={isDark ? '#465060' : '#9AA1AA'} roughness={0.35} metalness={0.45} />
        </RoundedBox>
      </group>

      {/* Secondary Student Lab Desk (Front-Right, adds authentic Smart Classroom scale) */}
      <group position={[0.45, 0, 1.36]}>
        <RoundedBox args={[1.42, 0.038, 0.60]} radius={0.01} smoothness={3} position={[0, 0.72, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={deskWood} roughness={0.58} />
        </RoundedBox>
        {(
          [
            [-0.64, -0.24],
            [0.64, -0.24],
            [-0.64, 0.24],
            [0.64, 0.24],
          ] as Array<[number, number]>
        ).map(([lx, lz], i) => (
          <mesh key={i} position={[lx, 0.35, lz]} castShadow>
            <boxGeometry args={[0.032, 0.70, 0.032]} />
            <meshStandardMaterial color="#272C34" roughness={0.42} metalness={0.45} />
          </mesh>
        ))}
        {/* Sleek Closed Aluminum Laptop & Notebook on Student Desk */}
        <RoundedBox args={[0.34, 0.014, 0.23]} radius={0.004} smoothness={2} position={[-0.24, 0.748, 0]} castShadow>
          <meshStandardMaterial color="#B8C0CA" metalness={0.75} roughness={0.22} />
        </RoundedBox>
        <RoundedBox args={[0.20, 0.016, 0.26]} radius={0.003} smoothness={2} position={[0.26, 0.748, 0.02]} rotation={[0, -0.18, 0]} castShadow>
          <meshStandardMaterial color="#2C4364" roughness={0.75} />
        </RoundedBox>
      </group>

      {/* Lab Equipment Credenza / Storage Cabinet against Acoustic Wood Wall */}
      <group position={[2.14, 0, -1.78]}>
        <RoundedBox args={[0.88, 0.74, 0.44]} radius={0.018} smoothness={3} position={[0, 0.37, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={isDark ? '#2B323D' : '#EAE6DD'} roughness={0.62} />
        </RoundedBox>
        <RoundedBox args={[0.92, 0.032, 0.48]} radius={0.01} smoothness={2} position={[0, 0.755, 0]} castShadow>
          <meshStandardMaterial color={deskWood} roughness={0.55} />
        </RoundedBox>
        {/* Cabinet doors seam & handles */}
        <mesh position={[0, 0.37, 0.222]}>
          <boxGeometry args={[0.008, 0.66, 0.004]} />
          <meshStandardMaterial color="#8A919B" />
        </mesh>
        <RoundedBox args={[0.018, 0.14, 0.02]} radius={0.005} smoothness={2} position={[-0.06, 0.45, 0.23]}>
          <meshStandardMaterial color="#3B424D" metalness={0.6} roughness={0.3} />
        </RoundedBox>
        <RoundedBox args={[0.018, 0.14, 0.02]} radius={0.005} smoothness={2} position={[0.06, 0.45, 0.23]}>
          <meshStandardMaterial color="#3B424D" metalness={0.6} roughness={0.3} />
        </RoundedBox>

        {/* Potted Sculptural Plant on top of Credenza */}
        <group position={[0.22, 0.77, 0]}>
          <mesh position={[0, 0.10, 0]} castShadow>
            <cylinderGeometry args={[0.11, 0.085, 0.20, 24]} />
            <meshStandardMaterial color={isDark ? '#49505C' : '#F3EFE7'} roughness={0.65} />
          </mesh>
          {[
            { rot: [0.35, 0.2, 0.2], h: 0.30, pos: [0.06, 0.36, 0.06] as [number, number, number] },
            { rot: [-0.3, 1.7, 0.25], h: 0.36, pos: [-0.07, 0.42, 0.03] as [number, number, number] },
            { rot: [0.22, 3.1, -0.2], h: 0.32, pos: [-0.03, 0.38, -0.08] as [number, number, number] },
            { rot: [-0.2, 4.5, -0.15], h: 0.38, pos: [0.07, 0.44, -0.04] as [number, number, number] },
          ].map((leaf, i) => (
            <group key={i}>
              <mesh position={[0, 0.20 + leaf.h / 2, 0]} rotation={leaf.rot as [number, number, number]}>
                <cylinderGeometry args={[0.006, 0.008, leaf.h, 8]} />
                <meshStandardMaterial color="#375C40" roughness={0.75} />
              </mesh>
              <mesh position={leaf.pos} rotation={leaf.rot as [number, number, number]} scale={[1.25, 0.32, 0.85]} castShadow>
                <sphereGeometry args={[0.085, 14, 12]} />
                <meshStandardMaterial color={i % 2 === 0 ? '#4B7D56' : '#3C6B46'} roughness={0.55} />
              </mesh>
            </group>
          ))}
        </group>

        {/* Neat Stack of Engineering Books on Credenza */}
        <RoundedBox args={[0.24, 0.04, 0.18]} radius={0.005} smoothness={2} position={[-0.20, 0.79, 0.02]} castShadow>
          <meshStandardMaterial color="#234876" roughness={0.7} />
        </RoundedBox>
        <RoundedBox args={[0.22, 0.035, 0.17]} radius={0.005} smoothness={2} position={[-0.19, 0.828, 0.01]} rotation={[0, 0.12, 0]} castShadow>
          <meshStandardMaterial color="#B5652E" roughness={0.7} />
        </RoundedBox>
      </group>

      {/* ================================================================ */}
      {/* MCB PANEL + NILOGUARD FLAGSHIP EDGE HARDWARE (Left Wall)         */}
      {/* ================================================================ */}
      <group position={[-2.65, 1.48, 0.92]}>
        <RoundedBox args={[0.11, 0.50, 0.38]} radius={0.016} smoothness={4} castShadow receiveShadow>
          <meshStandardMaterial color={isDark ? '#323A46' : '#D5D9DF'} roughness={0.32} metalness={0.48} />
        </RoundedBox>
        <mesh position={[0.056, 0.02, 0]}>
          <boxGeometry args={[0.01, 0.25, 0.29]} />
          <meshStandardMaterial color="#181C22" roughness={0.55} />
        </mesh>

        {/* 3 Realistic DIN Circuit Breakers */}
        {[
          { z: -0.088, closed: true, col: '#0E7A56' },
          { z: 0, closed: relay1Closed, col: relay1Closed ? '#C2670A' : '#C82E2E' },
          { z: 0.088, closed: relay2Closed, col: relay2Closed ? '#C2670A' : '#C82E2E' },
        ].map((b, idx) => (
          <group key={idx} position={[0.065, 0.02, b.z]}>
            <RoundedBox args={[0.022, 0.145, 0.056]} radius={0.004} smoothness={2}>
              <meshStandardMaterial color="#ECEFF2" roughness={0.38} />
            </RoundedBox>
            <mesh position={[0.017, b.closed ? 0.02 : -0.02, 0]} rotation={[0, 0, b.closed ? -0.46 : 0.46]}>
              <boxGeometry args={[0.03, 0.018, 0.042]} />
              <meshStandardMaterial color={b.col} roughness={0.3} metalness={0.15} />
            </mesh>
          </group>
        ))}
      </group>

      {/* NILOGUARD ESP32 UNIT (Machined Anodized Charcoal Enclosure) */}
      <group position={[-2.655, 1.50, 1.38]}>
        <RoundedBox args={[0.092, 0.30, 0.23]} radius={0.02} smoothness={4} castShadow>
          <meshStandardMaterial color="#1C2129" roughness={0.32} metalness={0.52} />
        </RoundedBox>
        {/* Recessed OLED Glass Bezel */}
        <mesh position={[0.047, 0.035, 0]}>
          <boxGeometry args={[0.006, 0.075, 0.128]} />
          <meshStandardMaterial color="#0A121D" emissive="#235CD7" emissiveIntensity={0.85} roughness={0.12} metalness={0.2} />
        </mesh>
        {/* Status Indicator Ring */}
        <mesh position={[0.049, -0.06, -0.045]}>
          <sphereGeometry args={[0.013, 16, 16]} />
          <meshStandardMaterial color={statusLedColor} emissive={statusLedColor} emissiveIntensity={2.0} />
        </mesh>
        {/* 38kHz Infrared Emitter Lens */}
        <mesh position={[0.056, 0.11, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <cylinderGeometry args={[0.016, 0.021, 0.032, 18]} />
          <meshStandardMaterial color="#121720" roughness={0.15} metalness={0.65} />
        </mesh>
      </group>

      {/* HLK-LD2410B 24GHz mmWave Radar Pod */}
      <group position={[-2.64, 2.34, 0.65]} rotation={[0, 0.35, -0.45]}>
        <RoundedBox args={[0.056, 0.115, 0.115]} radius={0.014} smoothness={4} castShadow>
          <meshStandardMaterial color="#232932" roughness={0.32} metalness={0.48} />
        </RoundedBox>
        <mesh position={[0.031, 0, 0]}>
          <boxGeometry args={[0.008, 0.078, 0.078]} />
          <meshStandardMaterial color="#235CD7" emissive="#3B82F6" emissiveIntensity={0.85} roughness={0.18} />
        </mesh>
      </group>
    </group>
  );
};
