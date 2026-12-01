import * as THREE from 'three';

/** Procedural warm Scandinavian oak parquet floor texture (crisp architectural finish). */
export function createWoodFloorTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const baseBg = isDark ? '#272420' : '#D9CBB5';
  ctx.fillStyle = baseBg;
  ctx.fillRect(0, 0, 512, 512);

  const plankRows = 8;
  const plankH = 512 / plankRows;

  const lightPalette = ['#DFD2BE', '#D7C7B0', '#D1C0A6', '#DACBB6', '#CEBDA3'];
  const darkPalette = ['#2E2B26', '#292622', '#332F2A', '#26231F', '#302C27'];
  const palette = isDark ? darkPalette : lightPalette;

  for (let row = 0; row < plankRows; row++) {
    const y = row * plankH;
    const offset = (row % 2) * 128 + ((row * 37) % 64);
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset;
      const tone = palette[(row * 3 + col + 5) % palette.length];
      ctx.fillStyle = tone;
      ctx.fillRect(x, y, 256, plankH);

      // Subtle wood grain lines
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.025)' : 'rgba(110,85,55,0.06)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        const gy = y + 8 + g * 10 + ((col * 7 + row * 3) % 4);
        ctx.beginPath();
        ctx.moveTo(x + 4, gy);
        ctx.bezierCurveTo(x + 85, gy + 2, x + 170, gy - 2, x + 252, gy);
        ctx.stroke();
      }

      // Plank bevel seam
      ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.35)' : 'rgba(120,96,68,0.18)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 0.5, y + 0.5, 255, plankH - 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 2.0);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural whiteboard texture with clean smart-lab architecture notes. */
export function createWhiteboardTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isDark ? '#252B33' : '#FAF9F6';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle dot grid
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(24,24,27,0.08)';
  for (let x = 24; x < 500; x += 24) {
    for (let y = 24; y < 240; y += 24) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Clean classroom diagram sketch
  ctx.fillStyle = isDark ? '#D5DCE6' : '#27272A';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('SMART LAB — NILOGUARD AIoT', 34, 48);

  ctx.strokeStyle = isDark ? '#4C8BF5' : '#235CD7';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(34, 74, 118, 58);
  ctx.strokeRect(194, 74, 126, 58);
  ctx.strokeStyle = isDark ? '#2DB584' : '#0E7A56';
  ctx.strokeRect(362, 74, 114, 58);

  // Connecting arrows
  ctx.strokeStyle = isDark ? '#8B95A3' : '#71717A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(152, 103);
  ctx.lineTo(192, 103);
  ctx.moveTo(320, 103);
  ctx.lineTo(360, 103);
  ctx.stroke();

  ctx.fillStyle = isDark ? '#A5B4CC' : '#3F3F46';
  ctx.font = '600 13px monospace';
  ctx.fillText('1 SENSOR AC', 48, 100);
  ctx.fillText('+ mmWave', 56, 118);
  ctx.fillText('AI NILM', 226, 100);
  ctx.fillText('50Hz FFT', 224, 118);
  ctx.fillText('IR + RELAY', 378, 100);
  ctx.fillText('VERIFIED', 384, 118);

  // Subtle sine curve sketch at bottom
  ctx.strokeStyle = isDark ? '#E59638' : '#C2670A';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let x = 34; x <= 474; x += 4) {
    const t = ((x - 34) / 440) * Math.PI * 6;
    const y = 194 - Math.sin(t) * 24 - Math.sin(t * 3) * 5;
    if (x === 34) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural clean monitor display screen texture when Workstation is ON. */
export function createMonitorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F7F6F2';
  ctx.fillRect(0, 0, 512, 256);

  // Top bar
  ctx.fillStyle = '#18181B';
  ctx.fillRect(0, 0, 512, 26);

  // Sidebar & minimalist document cards
  ctx.fillStyle = '#EAE7DF';
  ctx.fillRect(0, 26, 110, 230);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(128, 42, 362, 92);
  ctx.fillStyle = '#235CD7';
  ctx.fillRect(142, 58, 140, 12);
  ctx.fillStyle = '#D4D0C7';
  ctx.fillRect(142, 80, 310, 8);
  ctx.fillRect(142, 96, 260, 8);
  ctx.fillRect(142, 112, 190, 8);

  // Mini chart card
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(128, 148, 362, 90);
  const bars = [34, 52, 46, 62, 38, 28, 22, 20];
  bars.forEach((h, i) => {
    ctx.fillStyle = i < 4 ? '#C2670A' : '#0E7A56';
    ctx.fillRect(148 + i * 40, 226 - h, 22, h);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
