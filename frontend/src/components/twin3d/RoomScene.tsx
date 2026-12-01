import React, { useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { CameraPreset, TelemetryPacket, ThemeMode } from '../../types/telemetry';
import { ArchitecturalRoom } from './ArchitecturalRoom';
import { Appliances3D } from './Appliances3D';
import { OccupantFigure } from './OccupantFigure';
import { SensorOverlays3D } from './SensorOverlays3D';

interface RoomSceneProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
  cameraPreset: CameraPreset;
  showLabels: boolean;
  onToggleAppliance: (id: string) => void;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  isometric: { pos: [5.65, 4.25, 5.45], target: [-0.08, 1.05, -0.22] },
  mcb_node: { pos: [0.35, 1.92, 2.35], target: [-2.55, 1.5, 1.1] },
  ac_ir_loop: { pos: [2.45, 2.55, 3.35], target: [-0.65, 1.85, -0.55] },
  mmwave_zone: { pos: [3.25, 3.25, 3.25], target: [0.1, 1.0, 0.1] },
};

const CameraRig: React.FC<{ preset: CameraPreset }> = ({ preset }) => {
  const { camera } = useThree();
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const animatingRef = useRef(false);
  const targetPos = useRef(new THREE.Vector3(...CAMERA_PRESETS.isometric.pos));
  const targetLook = useRef(new THREE.Vector3(...CAMERA_PRESETS.isometric.target));

  useEffect(() => {
    const cfg = CAMERA_PRESETS[preset];
    targetPos.current.set(...cfg.pos);
    targetLook.current.set(...cfg.target);
    animatingRef.current = true;
  }, [preset]);

  useFrame((_, delta) => {
    if (!animatingRef.current || !controlsRef.current) return;
    const step = Math.min(1, delta * 5.0);
    camera.position.lerp(targetPos.current, step);
    controlsRef.current.target.lerp(targetLook.current, step);
    controlsRef.current.update();
    if (
      camera.position.distanceTo(targetPos.current) < 0.03 &&
      controlsRef.current.target.distanceTo(targetLook.current) < 0.03
    ) {
      animatingRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.075}
      minDistance={2.4}
      maxDistance={12.0}
      maxPolarAngle={Math.PI / 2 - 0.06}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
};

export const RoomScene: React.FC<RoomSceneProps> = ({
  telemetry,
  theme,
  cameraPreset,
  showLabels,
  onToggleAppliance,
}) => {
  const isDark = theme === 'slate';
  const sceneBg = isDark ? '#15181E' : '#E7E3D9';
  const lightsOn = telemetry.appliances.some((a) => a.id === 'led_lights' && a.actual_on);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: CAMERA_PRESETS.isometric.pos, fov: 33, near: 0.1, far: 60 }}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
    >
      <color attach="background" args={[sceneBg]} />

      {/* Offline Procedural Studio Environment Map -> Realistic PBR Specular Reflections on Aluminum, Glass & Oak! */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={isDark ? 1.1 : 2.2}
          color={isDark ? '#C8D8F0' : '#FFFBF2'}
          scale={[10, 6, 1]}
          position={[4, 8, 6]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={isDark ? 0.6 : 1.4}
          color="#FFF3D9"
          scale={[6, 4, 1]}
          position={[-8, 3, -1]}
          target={[0, 1, 0]}
        />
        <Lightformer
          form="ring"
          intensity={isDark ? 0.8 : 0.9}
          color="#D5E4FA"
          scale={8}
          position={[0, 10, -6]}
          target={[0, 0, 0]}
        />
      </Environment>

      <hemisphereLight
        args={[isDark ? '#9EB4D8' : '#FFFDF9', isDark ? '#1A1F28' : '#CFC8BA', isDark ? 0.55 : 0.92]}
      />
      <directionalLight
        position={[6.5, 9.8, 5.8]}
        intensity={isDark ? 1.15 : 1.55}
        color={isDark ? '#DCE6F5' : '#FFF8EA'}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={25}
        shadow-camera-left={-5.5}
        shadow-camera-right={5.5}
        shadow-camera-top={5.5}
        shadow-camera-bottom={-5.5}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-6.5, 4.2, -1.2]} intensity={isDark ? 0.3 : 0.62} color="#FFF0D1" />

      <ArchitecturalRoom
        theme={theme}
        relay1Closed={telemetry.sensors.relay_1_closed}
        relay2Closed={telemetry.sensors.relay_2_closed}
        fsmState={telemetry.closed_loop.fsm_state}
        anomalyDetected={telemetry.anomaly.detected}
        lightsOn={lightsOn}
      />

      <Appliances3D
        appliances={telemetry.appliances}
        theme={theme}
        acFaultInjected={telemetry.sensors.ac_fault_injected}
        onToggle={onToggleAppliance}
      />

      <OccupantFigure mode={telemetry.sensors.occupancy_mode} />

      <SensorOverlays3D telemetry={telemetry} theme={theme} showLabels={showLabels} />

      <ContactShadows
        position={[0, -0.181, 0]}
        opacity={isDark ? 0.5 : 0.28}
        scale={12}
        blur={2.3}
        far={4}
      />

      <CameraRig preset={cameraPreset} />
    </Canvas>
  );
};
