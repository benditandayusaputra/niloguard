import React, { useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OccupancyMode, TelemetryPacket, ThemeMode } from '../../types/telemetry';
import { HardwareBoards3D, type WireGroup } from './HardwareBoards3D';
import { JumperWires3D } from './JumperWires3D';
import { EnclosureNode3D, type EnclosureLidMode } from './EnclosureNode3D';

export type WorkbenchMode = 'enclosure' | 'bench';

export type BenchCameraPreset =
  | 'overview'
  | 'esp_oled'
  | 'pzem_loads'
  | 'radar_ir'
  | 'relay_mod'
  | 'enc_iso'
  | 'enc_top'
  | 'enc_front'
  | 'enc_inside';

interface WorkbenchScene3DProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
  benchMode: WorkbenchMode;
  lidMode: EnclosureLidMode;
  showCallouts: boolean;
  focusGroup: WireGroup;
  cameraPreset: BenchCameraPreset;
  onSelectGroup: (g: WireGroup) => void;
  onToggleAppliance: (id: string) => void;
  onSetOccupancy: (mode: OccupancyMode) => void;
  onToggleIrBlock: () => void;
  onToggleLid: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
}

const BENCH_CAMERAS: Record<BenchCameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  // Open bench presets
  overview: { pos: [0.0, 7.6, 5.4], target: [0.0, 0.1, 0.2] },
  esp_oled: { pos: [0.55, 3.25, 2.35], target: [0.0, 0.14, -0.55] },
  pzem_loads: { pos: [-3.15, 4.15, 3.65], target: [-3.35, 0.2, 0.05] },
  radar_ir: { pos: [3.25, 3.65, 2.45], target: [3.4, 0.24, -0.82] },
  relay_mod: { pos: [3.15, 2.95, 4.35], target: [3.42, 0.24, 2.08] },
  // Industrial IP54 Enclosure presets
  enc_iso: { pos: [3.85, 4.45, 5.25], target: [0.0, 0.72, 0.35] },
  enc_top: { pos: [0.0, 6.55, 2.15], target: [0.0, 0.62, 0.25] },
  enc_front: { pos: [0.55, 1.85, 6.0], target: [0.0, 0.62, 0.45] },
  enc_inside: { pos: [2.25, 3.85, 3.35], target: [0.02, 0.58, 0.05] },
};

const BenchCameraRig: React.FC<{ preset: BenchCameraPreset }> = ({ preset }) => {
  const { camera } = useThree();
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const animatingRef = useRef(false);
  const initialCfg = BENCH_CAMERAS[preset];
  const targetPos = useRef(new THREE.Vector3(...initialCfg.pos));
  const targetLook = useRef(new THREE.Vector3(...initialCfg.target));

  useEffect(() => {
    const cfg = BENCH_CAMERAS[preset];
    targetPos.current.set(...cfg.pos);
    targetLook.current.set(...cfg.target);
    animatingRef.current = true;
  }, [preset]);

  useFrame((_, delta) => {
    if (!animatingRef.current || !controlsRef.current) return;
    const step = Math.min(1, delta * 5.2);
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
      minDistance={1.8}
      maxDistance={14.0}
      maxPolarAngle={Math.PI / 2 - 0.06}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
};

export const WorkbenchScene3D: React.FC<WorkbenchScene3DProps> = ({
  telemetry,
  theme,
  benchMode,
  lidMode,
  showCallouts,
  focusGroup,
  cameraPreset,
  onSelectGroup,
  onToggleAppliance,
  onSetOccupancy,
  onToggleIrBlock,
  onToggleLid,
  onCanvasReady,
}) => {
  const isDark = theme === 'slate';

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: BENCH_CAMERAS[cameraPreset].pos, fov: 35, near: 0.1, far: 60 }}
      gl={{
        antialias: true,
        preserveDrawingBuffer: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      onCreated={({ gl }) => {
        onCanvasReady?.(gl.domElement);
      }}
    >
      <color attach="background" args={[isDark ? '#12161C' : '#D9D4C9']} />

      {/* Studio Softbox Reflections (Makes ABS Enclosure, Acrylic Window, Gold Pins & Brass Standoffs Pop!) */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.6}
          color="#FFFDF8"
          scale={[12, 6, 1]}
          position={[0, 8, 2]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.5}
          color="#E2EEFF"
          scale={[6, 4, 1]}
          position={[-7, 4, -2]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.4}
          color="#FFF3DA"
          scale={[6, 4, 1]}
          position={[7, 4, 3]}
          target={[0, 0, 0]}
        />
      </Environment>

      <hemisphereLight args={['#FFFDF9', '#1E2A32', 0.85]} />
      <directionalLight
        position={[4.5, 10.5, 5.2]}
        intensity={1.65}
        color="#FFF9EE"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={24}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-5, 6, -4]} intensity={0.55} color="#CFE2FA" />

      {benchMode === 'enclosure' ? (
        <EnclosureNode3D
          telemetry={telemetry}
          lidMode={lidMode}
          showCallouts={showCallouts}
          onToggleLid={onToggleLid}
        />
      ) : (
        <>
          <HardwareBoards3D
            telemetry={telemetry}
            focusGroup={focusGroup}
            onSelectGroup={onSelectGroup}
            onToggleAppliance={onToggleAppliance}
            onSetOccupancy={onSetOccupancy}
            onToggleIrBlock={onToggleIrBlock}
          />
          <JumperWires3D telemetry={telemetry} focusGroup={focusGroup} />
        </>
      )}

      <ContactShadows position={[0, 0.042, 0]} opacity={0.32} scale={13} blur={1.6} far={2.5} />

      <BenchCameraRig preset={cameraPreset} />
    </Canvas>
  );
};
