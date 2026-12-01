import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { AppliancePrediction, ThemeMode } from '../../types/telemetry';
import { createMonitorTexture } from './textures';

interface Appliances3DProps {
  appliances: AppliancePrediction[];
  theme: ThemeMode;
  acFaultInjected: boolean;
  onToggle: (id: string) => void;
}

export const Appliances3D: React.FC<Appliances3DProps> = ({
  appliances,
  theme,
  acFaultInjected,
  onToggle,
}) => {
  const isDark = theme === 'slate';
  const monitorTex = useMemo(() => createMonitorTexture(), []);
  const getApp = (id: string) => appliances.find((a) => a.id === id);

  const ac = getApp('ac_split');
  const fridge = getApp('fridge');
  const lights = getApp('led_lights');
  const fan = getApp('exhaust_fan');
  const dispenser = getApp('dispenser');
  const workstation = getApp('workstation');
  const customApp = appliances.find((a) => a.id.startsWith('custom_'));

  const acOn = ac?.actual_on ?? false;
  const fridgeOn = fridge?.actual_on ?? true;
  const lightsOn = lights?.actual_on ?? false;
  const fanOn = fan?.actual_on ?? false;
  const dispenserOn = dispenser?.actual_on ?? false;
  const workstationOn = workstation?.actual_on ?? false;

  const louverRef = useRef<THREE.Mesh>(null);
  const fanBladesRef = useRef<THREE.Group>(null);
  const fanSpeedRef = useRef<number>(0);
  const airflowGroupRef = useRef<THREE.Group>(null);
  const lightIntensityRef = useRef<THREE.PointLight>(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    if (louverRef.current) {
      const targetRot = acOn ? 0.65 : 0.05;
      louverRef.current.rotation.x = THREE.MathUtils.lerp(louverRef.current.rotation.x, targetRot, dt * 5);
    }

    if (airflowGroupRef.current && acOn) {
      const t = state.clock.elapsedTime;
      airflowGroupRef.current.children.forEach((child, idx) => {
        const phase = (t * 1.25 + idx * 0.35) % 1;
        child.position.y = -0.18 - phase * 0.56;
        child.position.z = 0.14 + phase * 0.58;
        const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
        mat.opacity = Math.sin(phase * Math.PI) * 0.38;
      });
    }

    const targetSpeed = fanOn ? 14.0 : 0.0;
    fanSpeedRef.current = THREE.MathUtils.lerp(fanSpeedRef.current, targetSpeed, dt * 3.5);
    if (fanBladesRef.current) {
      fanBladesRef.current.rotation.z -= fanSpeedRef.current * dt;
    }

    if (lightIntensityRef.current) {
      const targetIntensity = lightsOn ? (isDark ? 3.2 : 1.5) : 0.0;
      lightIntensityRef.current.intensity = THREE.MathUtils.lerp(
        lightIntensityRef.current.intensity,
        targetIntensity,
        dt * 6
      );
    }
  });

  const bodyWhite = isDark ? '#D8DDE4' : '#FAF9F6';
  const metalGray = isDark ? '#586270' : '#949CA6';
  const darkMetal = '#262B33';
  const woodOak = isDark ? '#7B5E42' : '#C6A178';

  const cursorPointer = {
    onPointerOver: () => {
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      document.body.style.cursor = 'auto';
    },
  };

  return (
    <group>
      {/* 1. AC SPLIT 1 PK (Sleek Rounded Casing) */}
      <group
        position={[0.52, 2.38, -2.06]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle('ac_split');
        }}
        {...cursorPointer}
      >
        <RoundedBox args={[1.14, 0.31, 0.24]} radius={0.04} smoothness={4} castShadow receiveShadow>
          <meshStandardMaterial color={bodyWhite} roughness={0.28} metalness={0.04} />
        </RoundedBox>
        <mesh position={[0, -0.105, 0.095]}>
          <boxGeometry args={[0.96, 0.055, 0.055]} />
          <meshStandardMaterial color="#181C22" roughness={0.7} />
        </mesh>
        <mesh ref={louverRef} position={[0, -0.125, 0.118]} rotation={[0.05, 0, 0]}>
          <boxGeometry args={[0.94, 0.015, 0.055]} />
          <meshStandardMaterial color={bodyWhite} roughness={0.28} />
        </mesh>
        <mesh position={[-0.41, -0.02, 0.122]}>
          <boxGeometry args={[0.055, 0.022, 0.008]} />
          <meshStandardMaterial color="#111419" roughness={0.2} />
        </mesh>
        <mesh position={[0.42, -0.02, 0.122]}>
          <sphereGeometry args={[0.013, 14, 14]} />
          <meshStandardMaterial
            color={acOn ? (acFaultInjected ? '#E53935' : '#0E9A6A') : '#7B838D'}
            emissive={acOn ? (acFaultInjected ? '#E53935' : '#0E9A6A') : '#000000'}
            emissiveIntensity={acOn ? 1.8 : 0}
          />
        </mesh>
        {acOn && (
          <group ref={airflowGroupRef}>
            {[-0.32, -0.1, 0.12, 0.34].map((xOff, i) => (
              <mesh key={i} position={[xOff, -0.3, 0.28]} rotation={[0.72, 0, 0]}>
                <boxGeometry args={[0.14, 0.008, 0.32]} />
                <meshStandardMaterial
                  color={acFaultInjected ? '#E55353' : '#58A3F5'}
                  transparent
                  opacity={0.3}
                  roughness={0.3}
                />
              </mesh>
            ))}
          </group>
        )}
      </group>

      {/* 2. 4x RECESSED CEILING LED PANELS */}
      <group
        position={[0.1, 2.79, -0.1]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle('led_lights');
        }}
        {...cursorPointer}
      >
        <mesh position={[0, 0.018, -0.82]}>
          <boxGeometry args={[3.35, 0.018, 0.022]} />
          <meshStandardMaterial color={metalGray} metalness={0.45} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.018, 0.72]}>
          <boxGeometry args={[3.35, 0.018, 0.022]} />
          <meshStandardMaterial color={metalGray} metalness={0.45} roughness={0.4} />
        </mesh>

        {(
          [
            [-0.95, -0.82],
            [0.95, -0.82],
            [-0.95, 0.72],
            [0.95, 0.72],
          ] as Array<[number, number]>
        ).map(([px, pz], idx) => (
          <group key={idx} position={[px, 0, pz]}>
            <RoundedBox args={[0.78, 0.028, 0.34]} radius={0.008} smoothness={2}>
              <meshStandardMaterial color={metalGray} metalness={0.4} roughness={0.4} />
            </RoundedBox>
            <mesh position={[0, -0.015, 0]}>
              <boxGeometry args={[0.72, 0.008, 0.28]} />
              <meshStandardMaterial
                color={lightsOn ? '#FFF8EA' : '#8A919A'}
                emissive={lightsOn ? '#FFF0CE' : '#000000'}
                emissiveIntensity={lightsOn ? 1.4 : 0}
                roughness={0.2}
              />
            </mesh>
          </group>
        ))}

        <pointLight
          ref={lightIntensityRef}
          position={[0, -0.25, 0]}
          color="#FFF3D8"
          intensity={1.4}
          distance={7.5}
          decay={1.8}
        />
      </group>

      {/* 3. KULKAS LAB (Essential Protected — Rounded Matte Stainless) */}
      <group
        position={[-2.20, 0, -1.72]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle('fridge');
        }}
        {...cursorPointer}
      >
        <RoundedBox args={[0.62, 1.34, 0.60]} radius={0.032} smoothness={4} position={[0, 0.67, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={isDark ? '#B9C0C8' : '#E9ECEF'} roughness={0.34} metalness={0.22} />
        </RoundedBox>
        <mesh position={[0, 0.92, 0.301]}>
          <boxGeometry args={[0.58, 0.01, 0.005]} />
          <meshStandardMaterial color="#7C8590" roughness={0.5} />
        </mesh>
        <RoundedBox args={[0.022, 0.16, 0.03]} radius={0.006} smoothness={2} position={[0.23, 1.08, 0.318]} castShadow>
          <meshStandardMaterial color="#59616B" metalness={0.65} roughness={0.25} />
        </RoundedBox>
        <RoundedBox args={[0.022, 0.25, 0.03]} radius={0.006} smoothness={2} position={[0.23, 0.70, 0.318]} castShadow>
          <meshStandardMaterial color="#59616B" metalness={0.65} roughness={0.25} />
        </RoundedBox>
        {/* Emerald Essential Protected Status Pill */}
        <mesh position={[-0.17, 1.24, 0.302]}>
          <boxGeometry args={[0.15, 0.02, 0.008]} />
          <meshStandardMaterial
            color={fridgeOn ? '#0E9A6A' : '#6B7280'}
            emissive={fridgeOn ? '#0E9A6A' : '#000000'}
            emissiveIntensity={fridgeOn ? 1.5 : 0}
          />
        </mesh>
      </group>

      {/* 4. DISPENSER AIR */}
      <group
        position={[-1.44, 0, -1.78]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle('dispenser');
        }}
        {...cursorPointer}
      >
        <RoundedBox args={[0.36, 0.96, 0.36]} radius={0.025} smoothness={3} position={[0, 0.48, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={bodyWhite} roughness={0.34} />
        </RoundedBox>
        <mesh position={[0, 0.68, 0.14]}>
          <boxGeometry args={[0.24, 0.22, 0.10]} />
          <meshStandardMaterial color={darkMetal} roughness={0.5} />
        </mesh>
        <mesh position={[-0.055, 0.74, 0.18]}>
          <boxGeometry args={[0.025, 0.044, 0.038]} />
          <meshStandardMaterial color="#C82E2E" roughness={0.3} />
        </mesh>
        <mesh position={[0.055, 0.74, 0.18]}>
          <boxGeometry args={[0.025, 0.044, 0.038]} />
          <meshStandardMaterial color="#235CD7" roughness={0.3} />
        </mesh>
        <mesh position={[-0.08, 0.88, 0.182]}>
          <sphereGeometry args={[0.012, 12, 12]} />
          <meshStandardMaterial
            color={dispenserOn ? '#C2670A' : '#6B7280'}
            emissive={dispenserOn ? '#E07A00' : '#000000'}
            emissiveIntensity={dispenserOn ? 1.9 : 0}
          />
        </mesh>
        <mesh position={[0, 1.15, 0]} castShadow>
          <cylinderGeometry args={[0.135, 0.135, 0.36, 24]} />
          <meshStandardMaterial color="#A3D5F4" transparent opacity={0.56} roughness={0.1} metalness={0.06} />
        </mesh>
        <mesh position={[0, 1.10, 0]}>
          <cylinderGeometry args={[0.123, 0.123, 0.25, 20]} />
          <meshStandardMaterial color="#67B3E4" transparent opacity={0.44} roughness={0.1} />
        </mesh>
      </group>

      {/* 5. SCANDINAVIAN OAK WORKSTATION DESK, CHAIR & MONITOR */}
      <group position={[0.45, 0, -0.22]}>
        <RoundedBox args={[1.58, 0.046, 0.78]} radius={0.012} smoothness={3} position={[0, 0.74, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={woodOak} roughness={0.62} />
        </RoundedBox>
        {(
          [
            [-0.72, -0.32],
            [0.72, -0.32],
            [-0.72, 0.32],
            [0.72, 0.32],
          ] as Array<[number, number]>
        ).map(([lx, lz], i) => (
          <mesh key={i} position={[lx, 0.36, lz]} castShadow>
            <boxGeometry args={[0.038, 0.72, 0.038]} />
            <meshStandardMaterial color={darkMetal} roughness={0.48} metalness={0.35} />
          </mesh>
        ))}

        {/* Ergonomic Studio Chair */}
        <group position={[0, 0, 0.62]}>
          <RoundedBox args={[0.46, 0.05, 0.44]} radius={0.02} smoothness={3} position={[0, 0.45, 0]} castShadow>
            <meshStandardMaterial color="#343B45" roughness={0.8} />
          </RoundedBox>
          <RoundedBox args={[0.44, 0.46, 0.045]} radius={0.02} smoothness={3} position={[0, 0.72, 0.20]} castShadow>
            <meshStandardMaterial color="#343B45" roughness={0.8} />
          </RoundedBox>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.024, 0.024, 0.42, 14]} />
            <meshStandardMaterial color={metalGray} metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.24, 0.24, 0.024, 20]} />
            <meshStandardMaterial color={darkMetal} metalness={0.4} roughness={0.45} />
          </mesh>
        </group>

        {/* Clickable Workstation PC & Ultrawide Display */}
        <group
          onClick={(e) => {
            e.stopPropagation();
            onToggle('workstation');
          }}
          {...cursorPointer}
        >
          <RoundedBox args={[0.22, 0.016, 0.16]} radius={0.005} smoothness={2} position={[0, 0.778, -0.18]}>
            <meshStandardMaterial color={darkMetal} metalness={0.45} roughness={0.4} />
          </RoundedBox>
          <mesh position={[0, 0.90, -0.22]}>
            <boxGeometry args={[0.032, 0.22, 0.028]} />
            <meshStandardMaterial color={darkMetal} metalness={0.45} roughness={0.4} />
          </mesh>
          <RoundedBox args={[0.74, 0.37, 0.028]} radius={0.012} smoothness={3} position={[0, 1.04, -0.20]} castShadow>
            <meshStandardMaterial color="#1D2128" roughness={0.38} />
          </RoundedBox>
          {/* Real Monitor Display UI Texture when ON */}
          <mesh position={[0, 1.04, -0.184]}>
            <planeGeometry args={[0.69, 0.33]} />
            {workstationOn ? (
              <meshStandardMaterial map={monitorTex} emissive="#FFFFFF" emissiveMap={monitorTex} emissiveIntensity={0.42} roughness={0.2} />
            ) : (
              <meshStandardMaterial color="#14181E" roughness={0.18} metalness={0.1} />
            )}
          </mesh>
          <RoundedBox args={[0.38, 0.016, 0.13]} radius={0.005} smoothness={2} position={[0, 0.772, 0.08]}>
            <meshStandardMaterial color="#2C323B" roughness={0.55} />
          </RoundedBox>
          <RoundedBox args={[0.21, 0.46, 0.44]} radius={0.016} smoothness={3} position={[0.52, 0.24, -0.05]} castShadow>
            <meshStandardMaterial color="#242931" roughness={0.45} metalness={0.22} />
          </RoundedBox>
          <mesh position={[0.52, 0.42, 0.172]}>
            <boxGeometry args={[0.08, 0.014, 0.008]} />
            <meshStandardMaterial
              color={workstationOn ? '#235CD7' : '#525A65'}
              emissive={workstationOn ? '#235CD7' : '#000000'}
              emissiveIntensity={workstationOn ? 1.8 : 0}
            />
          </mesh>
        </group>

        {/* Newly Fast-Calibrated Custom Appliance (appears live on desk!) */}
        {customApp && (
          <group
            position={[-0.56, 0.765, -0.04]}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(customApp.id);
            }}
            {...cursorPointer}
          >
            <mesh position={[0, 0.12, 0]} castShadow>
              <cylinderGeometry args={[0.095, 0.11, 0.24, 24]} />
              <meshStandardMaterial color={isDark ? '#D0D6DE' : '#EFEFEF'} metalness={0.4} roughness={0.26} />
            </mesh>
            <mesh position={[0.105, 0.12, 0]}>
              <boxGeometry args={[0.04, 0.15, 0.025]} />
              <meshStandardMaterial color={darkMetal} roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.04, 0.106]}>
              <sphereGeometry args={[0.014, 12, 12]} />
              <meshStandardMaterial
                color={customApp.actual_on ? '#C2670A' : '#6B7280'}
                emissive={customApp.actual_on ? '#C2670A' : '#000000'}
                emissiveIntensity={customApp.actual_on ? 1.8 : 0}
              />
            </mesh>
          </group>
        )}
      </group>

      {/* 6. KIPAS SIRKULASI */}
      <group
        position={[1.95, 0, -0.82]}
        rotation={[0, -0.68, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onToggle('exhaust_fan');
        }}
        {...cursorPointer}
      >
        <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.20, 0.22, 0.048, 28]} />
          <meshStandardMaterial color={darkMetal} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.60, 0]} castShadow>
          <cylinderGeometry args={[0.02, 0.026, 1.15, 16]} />
          <meshStandardMaterial color={metalGray} metalness={0.6} roughness={0.28} />
        </mesh>
        <mesh position={[0, 1.22, -0.05]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.072, 0.082, 0.14, 18]} />
          <meshStandardMaterial color={darkMetal} roughness={0.4} />
        </mesh>
        <mesh position={[0, 1.22, 0.04]} castShadow>
          <torusGeometry args={[0.23, 0.012, 12, 36]} />
          <meshStandardMaterial color={metalGray} metalness={0.55} roughness={0.3} />
        </mesh>
        <group ref={fanBladesRef} position={[0, 1.22, 0.04]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.04, 0.04, 0.032, 16]} />
            <meshStandardMaterial color={darkMetal} roughness={0.35} />
          </mesh>
          {[0, 1, 2, 3, 4].map((idx) => (
            <group key={idx} rotation={[0, 0, (idx * Math.PI * 2) / 5]}>
              <mesh position={[0, 0.11, 0]} rotation={[0.28, 0.22, 0]}>
                <boxGeometry args={[0.066, 0.165, 0.008]} />
                <meshStandardMaterial color={fanOn ? '#3A4554' : '#6A7583'} roughness={0.36} metalness={0.2} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
};
