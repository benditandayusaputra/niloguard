import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { OccupancyMode } from '../../types/telemetry';

interface OccupantFigureProps {
  mode: OccupancyMode;
}

/** Clean architectural scale maquette figure (birch/charcoal tone — zero uncanny valley). */
export const OccupantFigure: React.FC<OccupantFigureProps> = ({ mode }) => {
  const rootRef = useRef<THREE.Group>(null);
  const chestRef = useRef<THREE.Mesh>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    if (rootRef.current) {
      if (mode === 'moving') {
        rootRef.current.position.x = 1.28 + Math.sin(t * 0.9) * 0.42;
        rootRef.current.position.z = 0.95 + Math.cos(t * 0.6) * 0.22;
        rootRef.current.rotation.y = Math.cos(t * 0.9) * 0.45 - 0.5;
      } else if (mode === 'static_seated') {
        rootRef.current.position.set(0.45, 0, 0.40);
        rootRef.current.rotation.set(0, Math.PI, 0);
      }
    }

    // Subtle chest micro-breathing motion (visualizing what 24GHz mmWave detects while PIR misses!)
    if (chestRef.current && mode === 'static_seated') {
      const breath = 1.0 + Math.sin(t * 2.2) * 0.025;
      chestRef.current.scale.set(breath, 1.0, breath);
    }

    if (pulseRingRef.current && mode === 'static_seated') {
      const p = (t * 0.9) % 1;
      const s = 0.65 + p * 0.95;
      pulseRingRef.current.scale.set(s, s, 1);
      const mat = pulseRingRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - p) * 0.55;
    }
  });

  if (mode === 'vacant') return null;

  const woodSkin = '#D8C3A5';
  const torsoCloth = '#394657';
  const legsColor = '#2A323D';

  if (mode === 'static_seated') {
    return (
      <group ref={rootRef} position={[0.45, 0, 0.40]} rotation={[0, Math.PI, 0]}>
        {/* Seated thighs */}
        <mesh position={[-0.08, 0.51, 0.14]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <capsuleGeometry args={[0.055, 0.24, 6, 12]} />
          <meshStandardMaterial color={legsColor} roughness={0.75} />
        </mesh>
        <mesh position={[0.08, 0.51, 0.14]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <capsuleGeometry args={[0.055, 0.24, 6, 12]} />
          <meshStandardMaterial color={legsColor} roughness={0.75} />
        </mesh>
        {/* Lower legs down to floor */}
        <mesh position={[-0.08, 0.24, 0.28]} castShadow>
          <capsuleGeometry args={[0.048, 0.34, 6, 12]} />
          <meshStandardMaterial color={legsColor} roughness={0.75} />
        </mesh>
        <mesh position={[0.08, 0.24, 0.28]} castShadow>
          <capsuleGeometry args={[0.048, 0.34, 6, 12]} />
          <meshStandardMaterial color={legsColor} roughness={0.75} />
        </mesh>
        {/* Seated Torso */}
        <mesh ref={chestRef} position={[0, 0.78, 0]} castShadow>
          <capsuleGeometry args={[0.135, 0.30, 8, 16]} />
          <meshStandardMaterial color={torsoCloth} roughness={0.7} />
        </mesh>
        {/* Arms resting toward desk keyboard */}
        <mesh position={[-0.17, 0.75, 0.14]} rotation={[1.1, 0, 0.12]} castShadow>
          <capsuleGeometry args={[0.04, 0.26, 6, 10]} />
          <meshStandardMaterial color={torsoCloth} roughness={0.7} />
        </mesh>
        <mesh position={[0.17, 0.75, 0.14]} rotation={[1.1, 0, -0.12]} castShadow>
          <capsuleGeometry args={[0.04, 0.26, 6, 10]} />
          <meshStandardMaterial color={torsoCloth} roughness={0.7} />
        </mesh>
        {/* Head */}
        <mesh position={[0, 1.13, 0.02]} castShadow>
          <sphereGeometry args={[0.105, 18, 18]} />
          <meshStandardMaterial color={woodSkin} roughness={0.55} />
        </mesh>

        {/* Subtle mmWave Micro-Breathing Detection Ring around seated occupant */}
        <mesh ref={pulseRingRef} position={[0, 0.85, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.32, 0.36, 36]} />
          <meshBasicMaterial color="#1D5FD6" transparent opacity={0.4} side={THREE.DoubleSide} />
        </mesh>
      </group>
    );
  }

  // Standing / Moving Architectural Figure
  return (
    <group ref={rootRef} position={[1.28, 0, 0.95]}>
      <mesh position={[-0.08, 0.42, 0]} castShadow>
        <capsuleGeometry args={[0.055, 0.66, 6, 12]} />
        <meshStandardMaterial color={legsColor} roughness={0.75} />
      </mesh>
      <mesh position={[0.08, 0.42, 0]} castShadow>
        <capsuleGeometry args={[0.055, 0.66, 6, 12]} />
        <meshStandardMaterial color={legsColor} roughness={0.75} />
      </mesh>
      <mesh position={[0, 1.04, 0]} castShadow>
        <capsuleGeometry args={[0.14, 0.36, 8, 16]} />
        <meshStandardMaterial color={torsoCloth} roughness={0.7} />
      </mesh>
      <mesh position={[-0.19, 1.00, 0]} rotation={[0.15, 0, 0.14]} castShadow>
        <capsuleGeometry args={[0.042, 0.34, 6, 10]} />
        <meshStandardMaterial color={torsoCloth} roughness={0.7} />
      </mesh>
      <mesh position={[0.19, 1.00, 0]} rotation={[-0.15, 0, -0.14]} castShadow>
        <capsuleGeometry args={[0.042, 0.34, 6, 10]} />
        <meshStandardMaterial color={torsoCloth} roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.43, 0]} castShadow>
        <sphereGeometry args={[0.105, 18, 18]} />
        <meshStandardMaterial color={woodSkin} roughness={0.55} />
      </mesh>
    </group>
  );
};
