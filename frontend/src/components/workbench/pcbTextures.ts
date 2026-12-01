import * as THREE from 'three';

/** Realistic Teal Anti-Static ESD Soldering Mat with cm grid, ruler, and maker markings. */
export function createEsdMatTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  // Authentic ESD silicone teal-blue surface
  ctx.fillStyle = '#1C4B57';
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle matte rubber noise grain
  for (let i = 0; i < 6500; i++) {
    const x = (i * 197) % 1024;
    const y = (i * 353) % 640;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.03)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer perimeter border line
  ctx.strokeStyle = 'rgba(215, 245, 248, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 976, 592);

  // 1cm grid lines
  ctx.strokeStyle = 'rgba(215, 245, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 48; x < 1000; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 24);
    ctx.lineTo(x, 616);
    ctx.stroke();
  }
  for (let y = 48; y < 616; y += 24) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(1000, y);
    ctx.stroke();
  }

  // Ruler scale along bottom edge
  ctx.fillStyle = 'rgba(225, 248, 250, 0.52)';
  ctx.strokeStyle = 'rgba(225, 248, 250, 0.42)';
  ctx.font = '600 11px monospace';
  for (let i = 0; i <= 38; i++) {
    const x = 48 + i * 24;
    const h = i % 5 === 0 ? 16 : 9;
    ctx.beginPath();
    ctx.moveTo(x, 616);
    ctx.lineTo(x, 616 - h);
    ctx.stroke();
    if (i % 5 === 0) {
      ctx.fillText(`${i}`, x - 5, 594);
    }
  }

  // Subtle corner ESD lab branding
  ctx.fillStyle = 'rgba(225, 248, 250, 0.36)';
  ctx.font = '700 13px monospace';
  ctx.fillText('ESD SAFE · ANTI-STATIC WORKBENCH MAT · NILOGUARD LAB', 46, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Laser-etched brushed stainless ESP-WROOM-32 RF shield texture. */
export function createEsp32ShieldTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#C4CBD4';
  ctx.fillRect(0, 0, 256, 256);

  // Brushed metal horizontal micro-streaks
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, 256, 1);
  }

  // Laser-etched typography
  ctx.fillStyle = '#3A4350';
  ctx.font = '700 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ESP-WROOM-32', 128, 86);

  ctx.font = '600 14px monospace';
  ctx.fillText('Wi-Fi + BLE MCU', 128, 114);
  ctx.fillText('240MHz DUAL-CORE', 128, 136);

  // Tiny FCC / CE style box
  ctx.strokeStyle = '#4B5563';
  ctx.lineWidth = 2;
  ctx.strokeRect(54, 158, 148, 44);
  ctx.font = '700 13px monospace';
  ctx.fillText('NILOGUARD AIoT', 128, 185);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** High-resolution 512x1024 matte black ESP32 DevKit V1 PCB silkscreen with exact pin alignment. */
export function createEsp32PcbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#151920';
  ctx.fillRect(0, 0, 512, 1024);

  // Subtle glossy solder-masked copper traces
  ctx.strokeStyle = '#202733';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 15; i++) {
    const py = 91.6 + i * 60.05;
    ctx.beginPath();
    ctx.moveTo(46, py);
    ctx.lineTo(132, py);
    ctx.lineTo(165, py + 16);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(466, py);
    ctx.lineTo(380, py);
    ctx.lineTo(347, py + 16);
    ctx.stroke();
  }

  // Exact ESP32 DevKit V1 30-pin silkscreen (aligned pixel-perfect with 3D gold pins!)
  const leftPins: Array<{ name: string; tag?: string }> = [
    { name: 'EN' },
    { name: 'VP' },
    { name: 'VN' },
    { name: 'G34' },
    { name: 'G35' },
    { name: 'G32', tag: '#F59E0B' }, // Relay Z1
    { name: 'G33', tag: '#EAB308' }, // Relay Z2
    { name: 'G25', tag: '#38BDF8' }, // mmWave RX1
    { name: 'G26', tag: '#818CF8' }, // mmWave TX1
    { name: 'G27', tag: '#22C55E' }, // mmWave OUT
    { name: 'G14', tag: '#EF4444' }, // IR 38kHz
    { name: 'G12' },
    { name: 'G13' },
    { name: 'GND', tag: '#94A3B8' },
    { name: 'VIN', tag: '#EF4444' },
  ];

  const rightPins: Array<{ name: string; tag?: string }> = [
    { name: 'G23' },
    { name: 'G22', tag: '#06B6D4' }, // OLED SCL
    { name: 'TX0' },
    { name: 'RX0' },
    { name: 'G21', tag: '#10B981' }, // OLED SDA
    { name: 'G19' },
    { name: 'G18' },
    { name: 'G5' },
    { name: 'G17', tag: '#60A5FA' }, // PZEM RX
    { name: 'G16', tag: '#3B82F6' }, // PZEM TX
    { name: 'G4' },
    { name: 'G2' },
    { name: 'G15' },
    { name: 'GND', tag: '#94A3B8' },
    { name: '3V3', tag: '#EF4444' },
  ];

  ctx.textBaseline = 'middle';
  ctx.font = '700 24px monospace';

  leftPins.forEach((p, i) => {
    const py = 91.6 + i * 60.05;
    // Gold circular solder pad ring on PCB
    ctx.beginPath();
    ctx.arc(37.3, py, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#E5B74B';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(37.3, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#0F1319';
    ctx.fill();

    // Crisp bright-white silkscreen text in clean open margin (x = 64..126)
    ctx.fillStyle = p.tag ? '#FFFFFF' : '#B8C4D4';
    ctx.textAlign = 'left';
    ctx.fillText(p.name, 62, py);
    if (p.tag) {
      ctx.fillStyle = p.tag;
      ctx.fillRect(58, py + 15, 50, 4);
    }
  });

  rightPins.forEach((p, i) => {
    const py = 91.6 + i * 60.05;
    ctx.beginPath();
    ctx.arc(474.7, py, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#E5B74B';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(474.7, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#0F1319';
    ctx.fill();

    ctx.fillStyle = p.tag ? '#FFFFFF' : '#B8C4D4';
    ctx.textAlign = 'right';
    ctx.fillText(p.name, 450, py);
    if (p.tag) {
      ctx.fillStyle = p.tag;
      ctx.fillRect(404, py + 15, 50, 4);
    }
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 22px sans-serif';
  ctx.fillText('ESP32 DEVKIT V1', 256, 986);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Authentic Songle SRD-05VDC-SL-C blue relay cube top silkscreen. */
export function createSongleRelayTexture(channelLabel: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1462B8';
  ctx.fillRect(0, 0, 256, 192);

  ctx.fillStyle = '#F0F6FF';
  ctx.font = '700 22px sans-serif';
  ctx.fillText('SONGLE', 22, 42);

  ctx.font = '600 13px monospace';
  ctx.fillText('10A 250VAC  10A 125VAC', 22, 72);
  ctx.fillText('10A 30VDC   10A 28VDC', 22, 92);

  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 108, 216, 30);
  ctx.font = '700 16px monospace';
  ctx.fillText('SRD-05VDC-SL-C', 48, 129);

  ctx.fillStyle = '#93C5FD';
  ctx.font = '700 14px sans-serif';
  ctx.fillText(channelLabel, 22, 168);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Green PZEM-004T v3 PCB silkscreen texture. */
export function createPzemPcbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#156038';
  ctx.fillRect(0, 0, 512, 320);

  // Subtle green-masked copper pours
  ctx.strokeStyle = '#1C7847';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, 472, 280);
  ctx.beginPath();
  ctx.moveTo(260, 20);
  ctx.lineTo(260, 300);
  ctx.stroke();

  // Isolation milled slot graphic
  ctx.fillStyle = '#091812';
  ctx.fillRect(254, 48, 12, 224);

  // White silkscreen lettering
  ctx.fillStyle = '#E8F7EE';
  ctx.font = '700 22px monospace';
  ctx.fillText('PZEM-004T v3.0', 36, 56);
  ctx.font = '600 14px monospace';
  ctx.fillText('AC 80~260V  100A MAX', 36, 82);
  ctx.fillText('50/60Hz  MODBUS-RTU', 36, 102);

  ctx.fillStyle = '#FDE047';
  ctx.font = '700 14px monospace';
  ctx.fillText('HIGH VOLTAGE', 52, 284);
  ctx.fillStyle = '#A7F3D0';
  ctx.fillText('TTL 3.3V/5V', 332, 284);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Realistic 170-point off-white ABS mini solderless breadboard hole matrix texture. */
export function createBreadboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F2EFE8';
  ctx.fillRect(0, 0, 512, 384);

  // Center DIP IC trough groove
  ctx.fillStyle = '#DDD9CF';
  ctx.fillRect(0, 178, 512, 28);
  ctx.strokeStyle = '#C7C2B6';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 178, 512, 28);

  // 17 columns x 5 rows (top & bottom) dark square tie-point sockets
  const startX = 28;
  const stepX = 28.5;
  const topRows = [34, 62, 90, 118, 146];
  const botRows = [228, 256, 284, 312, 340];

  for (let c = 0; c < 17; c++) {
    const x = startX + c * stepX;
    [...topRows, ...botRows].forEach((y) => {
      ctx.fillStyle = '#2B2F36';
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.strokeStyle = '#D1CCC0';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 6, y - 6, 12, 12);
    });
  }

  // Row lettering A-J
  ctx.fillStyle = '#7C786E';
  ctx.font = '700 12px monospace';
  ctx.fillText('1', 24, 20);
  ctx.fillText('5', 138, 20);
  ctx.fillText('10', 278, 20);
  ctx.fillText('15', 420, 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Updates a live SSD1306 0.96" Dual-Color (Yellow top 16px + Cyan lower 48px) canvas texture. */
export function drawLiveOledCanvas(
  canvas: HTMLCanvasElement,
  data: {
    fsm: string;
    pWatts: number;
    pf: number;
    vRms: number;
    iRms: number;
    mmWave: boolean;
    distM: number;
    relay1: boolean;
    relay2: boolean;
    irBlocked: boolean;
    anomaly: boolean;
  }
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#05080D';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle pixel scanline grid
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < 128; y += 2) {
    ctx.fillRect(0, y, 256, 1);
  }

  // Yellow top 32px zone (SSD1306 iconic dual-color)
  ctx.fillStyle = '#FACC15';
  ctx.font = '700 16px monospace';
  ctx.fillText(`NILOGUARD [${data.fsm.slice(0, 8)}]`, 10, 22);
  ctx.fillRect(8, 30, 240, 2);

  // Bright cyan lower zone
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 20px monospace';
  ctx.fillText(`P:${data.pWatts.toFixed(0).padStart(4, ' ')}W  PF:${data.pf.toFixed(2)}`, 10, 56);

  ctx.font = '600 15px monospace';
  ctx.fillText(`V:${data.vRms.toFixed(1)}V   I:${data.iRms.toFixed(2)}A`, 10, 79);

  ctx.fillStyle = data.mmWave ? '#4ADE80' : '#94A3B8';
  ctx.fillText(`mmW:${data.mmWave ? `ADA (${data.distM.toFixed(1)}m)` : 'KOSONG'}`, 10, 100);

  ctx.fillStyle = data.anomaly || data.irBlocked ? '#F87171' : '#38BDF8';
  ctx.font = '700 14px monospace';
  if (data.anomaly) {
    ctx.fillText('!! FAULT: AC OVERLOAD !!', 10, 120);
  } else {
    ctx.fillText(
      `Z1:${data.relay1 ? 'ON' : 'OF'} Z2:${data.relay2 ? 'ON' : 'OF'} IR:${data.irBlocked ? 'BLK!' : 'OK'}`,
      10,
      120
    );
  }
}

/** Crisp industrial faceplate silkscreen for the NiloGuard IP54 Enclosure lid (with transparent OLED window cutout). */
export function createEnclosureLidTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;

  // Matte light industrial ABS grey (Schneider / Braun aesthetic)
  ctx.fillStyle = '#E2E0D9';
  ctx.fillRect(0, 0, 1024, 768);

  // Subtle recessed border line
  ctx.strokeStyle = '#B8B4AA';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 968, 712);

  // Top-left Swiss Industrial Brand Block
  ctx.fillStyle = '#181B20';
  ctx.font = '700 42px sans-serif';
  ctx.fillText('NILOGUARD', 64, 108);
  ctx.fillStyle = '#0E7A56';
  ctx.fillRect(64, 122, 132, 6);

  ctx.fillStyle = '#4B525C';
  ctx.font = '600 16px monospace';
  ctx.fillText('MODEL NG-01 · CLOSED-LOOP AIoT NODE', 64, 154);
  ctx.fillText('SINGLE-POINT NILM + 24GHz mmWAVE', 64, 178);

  // HV Warning Stamp (Left HV Bay Side: X < 455px matches internal dielectric barrier wall at X = -0.26)
  ctx.fillStyle = 'rgba(200, 45, 45, 0.06)';
  ctx.fillRect(64, 226, 358, 168);
  ctx.strokeStyle = '#C82D2D';
  ctx.lineWidth = 3;
  ctx.strokeRect(64, 226, 358, 168);

  ctx.fillStyle = '#C82D2D';
  ctx.beginPath();
  ctx.moveTo(108, 254);
  ctx.lineTo(138, 308);
  ctx.lineTo(78, 308);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 30px sans-serif';
  ctx.fillText('!', 103, 301);

  ctx.fillStyle = '#B91C1C';
  ctx.font = '700 19px sans-serif';
  ctx.fillText('AWAS TEGANGAN TINGGI', 154, 280);
  ctx.fillStyle = '#3F4650';
  ctx.font = '600 14.5px monospace';
  ctx.fillText('AC 220V~ 50Hz · MAX 10A', 154, 308);
  ctx.fillText('KOMPARTEMEN HV TERISOLASI', 154, 332);
  ctx.fillText('PUTUS MCB SEBELUM DIBUKA', 154, 356);
  ctx.fillStyle = '#991B1B';
  ctx.font = '700 13px monospace';
  ctx.fillText('Z1 LAMPU · Z2 STOP KONTAK', 154, 380);

  // Cable Gland Index Labels along Front-Left HV Bottom Edge
  ctx.fillStyle = '#2B313B';
  ctx.font = '700 14px monospace';
  ctx.fillText('▼ AC IN', 74, 646);
  ctx.fillText('▼ AC OUT', 186, 646);
  ctx.fillText('▼ CT 100A', 302, 646);

  // Vertical Dielectric Barrier Graphic Line (Aligned exactly to internal red barrier wall at X = -0.26 -> x = 455px)
  ctx.strokeStyle = '#9EA4AE';
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(455, 204);
  ctx.lineTo(455, 666);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center-Right LV Digital Spec Badge (Fits cleanly between barrier 455px and OLED window 682px)
  ctx.fillStyle = '#1E293B';
  ctx.font = '700 14px monospace';
  ctx.fillText('KOMPARTEMEN LV', 476, 224);
  ctx.fillStyle = '#0E7A56';
  ctx.fillRect(476, 232, 86, 3);

  ctx.fillStyle = '#475569';
  ctx.font = '600 13px monospace';
  ctx.fillText('MCU : ESP32-WROOM', 476, 260);
  ctx.fillText('AI  : NILM 14-FITUR', 476, 284);
  ctx.fillText('OPTO: PC817 5kVrms', 476, 308);
  ctx.fillText('IP  : IP54 ABS FR', 476, 332);
  ctx.fillText('DIM : 180×135×68mm', 476, 356);

  // OLED Window Header (Placed directly above transparent OLED cutout at x: 682..980, y: 194..372)
  ctx.fillStyle = '#0E7A56';
  ctx.beginPath();
  ctx.arc(690, 174, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1E293B';
  ctx.font = '700 15px monospace';
  ctx.fillText('OLED LIVE TELEMETRY', 706, 179);

  // 24GHz mmWave RF-Transparent Radome Zone graphic (aligned over LD2410B in front-right)
  ctx.fillStyle = 'rgba(35, 92, 215, 0.05)';
  ctx.fillRect(592, 466, 384, 166);
  ctx.strokeStyle = '#235CD7';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(592, 466, 384, 166);
  ctx.fillStyle = '#1D4ED8';
  ctx.font = '700 19px monospace';
  ctx.fillText('24GHz mmWAVE RADOME', 616, 506);
  ctx.fillStyle = '#475569';
  ctx.font = '600 14px monospace';
  ctx.fillText('HLK-LD2410B · RF-TRANSPARENT', 616, 536);
  ctx.fillText('JANGAN TUTUPI DENGAN LOGAM', 616, 562);
  ctx.fillStyle = '#0E7A56';
  ctx.font = '700 14px monospace';
  ctx.fillText('STATUS: OPTO-ISOLATED · IP54', 616, 600);

  // Front-Right IR & Status Indicator Pointers
  ctx.fillStyle = '#2B313B';
  ctx.font = '700 13.5px monospace';
  ctx.fillText('▼ LED', 562, 660);
  ctx.fillText('▼ IR 940nm', 668, 660);

  // Bottom Technical Spec Line
  ctx.fillStyle = '#5A626C';
  ctx.font = '600 14.5px monospace';
  ctx.fillText('BINUS ROBOTICS CUP 2026 · SUBTEMA 4 SMART GRID · SN: NG26-001', 64, 706);

  // CRITICAL: Cut 100% transparent aperture over the physical acrylic OLED viewing window
  // Exact UV projection of world cutout X∈[0.78, 2.14], Z∈[-0.86, -0.06] on 4.68×3.50 lid plane
  ctx.clearRect(682, 194, 298, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
