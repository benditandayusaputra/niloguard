import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import type { TelemetryPacket, ThemeMode } from '../../types/telemetry';

interface InteractiveSchematicViewProps {
  telemetry: TelemetryPacket;
  theme: ThemeMode;
}

type ComponentId = 'esp32' | 'pzem' | 'ads_ct' | 'mmwave' | 'ir_tx' | 'ir_rx' | 'relay' | 'oled' | 'psu';

const COMPONENT_SPECS: Record<
  ComponentId,
  { title: string; part: string; pins: string; role: string; safety: string }
> = {
  esp32: {
    title: 'Otak Utama Perangkat (ESP32)',
    part: 'ESP32 DevKit V1 (30-Pin, Dual-Core 240 MHz)',
    pins: 'UART2 (16/17), I2C (21/22), UART1 (25/26/27), IR (14/13), Relay (32/33)',
    role: 'Membaca sensor listrik dan radar mmWave secara lokal, mengirim perintah IR 38kHz ke AC, memutus relay lampu saat ruang kosong, serta mengirim telemetri ke Digital Twin.',
    safety: 'Menghindari strapping pins (GPIO0/2/12/15) sehingga booting & operasi 24 jam tetap stabil.',
  },
  pzem: {
    title: 'Sensor Listrik Utama (Non-Invasif)',
    part: 'PZEM-004T v3.0 + Klem CT 100A',
    pins: 'GPIO16 (RX2) & GPIO17 (TX2)',
    role: 'Mengukur tegangan, arus, daya aktif (W), dan faktor daya seluruh ruangan hanya dari 1 titik kabel utama di panel MCB.',
    safety: 'Klem CT cukup dijepitkan melingkari 1 kabel Fasa (L) tanpa memotong atau mengupas kabel PLN.',
  },
  ads_ct: {
    title: 'Sensor Gelombang Harmonik 50Hz',
    part: 'SCT-013-030 + ZMPT101B + ADC 16-bit ADS1115',
    pins: 'I2C GPIO21 (SDA) & GPIO22 (SCL)',
    role: 'Menangkap bentuk gelombang 50Hz agar AI bisa membedakan beban pemanas (Dispenser) vs beban komputer/LED meskipun dayanya mirip.',
    safety: 'Transformator arus terisolasi + resistor burden terkalibrasi + proteksi tegangan ADC.',
  },
  mmwave: {
    title: 'Radar Pendeteksi Orang Duduk Diam',
    part: 'HLK-LD2410B (Radar mmWave 24 GHz FMCW)',
    pins: 'GPIO25/26 (UART1) & GPIO27 (OUT)',
    role: 'Mendeteksi gerakan kecil dan napas manusia yang duduk diam membaca/ngoding, menghilangkan masalah lampu mati mendadak seperti sensor PIR biasa.',
    safety: 'Daya pancar ultra-rendah (<10 dBm), aman untuk ruang kelas dan perkantoran.',
  },
  ir_tx: {
    title: 'Pemancar Sinyal IR ke AC',
    part: 'Transistor 2N2222A + LED IR 940nm (38 kHz)',
    pins: 'GPIO14 → Resistor 1kΩ → Base 2N2222A',
    role: 'Mematikan AC tanpa memutus paksa kabel AC. AI langsung mengecek penurunan daya 750 W setelah transmisi (verifikasi closed-loop).',
    safety: 'Driver transistor 5V menghasilkan pulsa ~100 mA (jarak 6–8 m) tanpa membebani pin ESP32.',
  },
  ir_rx: {
    title: 'Penerima Remote AC (Mode Belajar)',
    part: 'TSOP38238 (Receiver 38 kHz)',
    pins: 'GPIO13 (Input)',
    role: 'Menyalin kode remote AC merek apa saja (Daikin, Sharp, Panasonic, LG) saat instalasi awal.',
    safety: 'Kapasitor filter 100 nF mencegah gangguan interferensi cahaya ruangan.',
  },
  relay: {
    title: 'Pemutus Jalur Lampu & Stopkontak',
    part: 'Modul Relay Optocoupler 2-Ch 10A 250VAC',
    pins: 'GPIO32 (Lampu) & GPIO33 (Stopkontak)',
    role: 'Hanya memutus jalur non-esensial saat kosong. Jalur Kulkas tidak melewati relay sehingga 100% aman dari pemutusan.',
    safety: 'Isolasi optik penuh (jumper JD-VCC terpisah) memisahkan AC 220V dari rangkaian 3,3V ESP32.',
  },
  oled: {
    title: 'Layar Status Lokal di Panel MCB',
    part: 'OLED 0,96 inci SSD1306 (I2C 0x3C)',
    pins: 'I2C GPIO21 (SDA) & GPIO22 (SCL)',
    role: 'Menampilkan total Watt, status orang, dan hasil verifikasi AC langsung di panel dinding walau internet sedang putus.',
    safety: 'Beroperasi pada tegangan rendah 3,3V DC.',
  },
  psu: {
    title: 'Catu Daya 5V & Proteksi Surja',
    part: 'HLK-PM01 (220VAC → 5VDC) + Sekering 1A + MOV 470V',
    pins: 'Input AC L/N → Output +5V DC Stabil',
    role: 'Menyuplai daya seluruh modul langsung dari panel MCB tanpa perlu colokan adaptor eksternal.',
    safety: 'Dilengkapi sekering 1A dan varistor MOV 10D471K penangkal lonjakan tegangan PLN.',
  },
};

export const InteractiveSchematicView: React.FC<InteractiveSchematicViewProps> = ({
  telemetry,
  theme,
}) => {
  const [selected, setSelected] = useState<ComponentId>('esp32');
  const [showRawJson, setShowRawJson] = useState(false);

  const isDark = theme === 'slate';
  const { electrical, sensors, closed_loop } = telemetry;
  const spec = COMPONENT_SPECS[selected];

  // Crisp blueprint / hardware PCB studio background
  const canvasBg = isDark ? '#12161D' : '#171C24';
  const gridCol = 'rgba(255,255,255,0.045)';
  const boxFill = '#1E2530';
  const boxStroke = '#3C4758';
  const textMain = '#F2F4F8';
  const textMuted = '#96A2B4';
  const acStroke = '#EF5350';
  const busBlue = '#5C95F8';
  const busGreen = '#2DBB89';
  const busAmber = '#F2A33A';

  const selStroke = (id: ComponentId) => (selected === id ? '#60A5FA' : boxStroke);
  const selWidth = (id: ComponentId) => (selected === id ? 2.6 : 1.3);

  const liveJsonPayload = JSON.stringify(
    {
      node: 'NILOGUARD-ESP32-01',
      pzem_uart2: { v: electrical.v_rms, i: electrical.i_rms, p_w: electrical.p_watts, pf: electrical.power_factor },
      mmwave_uart1: { ada_orang: sensors.mmwave_detected, jarak_m: sensors.mmwave_distance_m },
      aktuator: {
        ir_aktif: sensors.ir_tx_active,
        relay_lampu: sensors.relay_1_closed ? 'TERHUBUNG' : 'DIPUTUS',
        relay_colokan: sensors.relay_2_closed ? 'TERHUBUNG' : 'DIPUTUS',
      },
      fsm: closed_loop.fsm_state,
    },
    null,
    2
  );

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-bold m-0">Skematik Rangkaian IoT Interaktif (Live Telemetry)</h2>
            <p className="text-xs mt-1 m-0" style={{ color: 'var(--ink-secondary)' }}>
              Aliran sinyal di kabel dan posisi sakelar relay bergerak langsung mengikuti simulasi. Klik modul mana saja untuk detail pin &amp; keamanannya.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-medium">
            <span style={{ color: '#EF5350' }}>━━ AC 220V</span>
            <span style={{ color: '#2DBB89' }}>━━ I2C / Jalur Esensial</span>
            <span style={{ color: '#5C95F8' }}>━━ UART / mmWave</span>
            <span style={{ color: '#F2A33A' }}>━━ IR / Relay</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* ANIMATED PCB / ENGINEERING BLUEPRINT SVG */}
          <div className="panel-card p-3.5 lg:col-span-8">
            <div className="w-full rounded-xl overflow-hidden" style={{ backgroundColor: canvasBg, border: '1px solid #262E3B' }}>
              <svg viewBox="0 0 980 548" className="w-full h-auto block select-none">
                <defs>
                  <pattern id="pcbGrid" width="22" height="22" patternUnits="userSpaceOnUse">
                    <path d="M 22 0 L 0 0 0 22" fill="none" stroke={gridCol} strokeWidth="1" />
                  </pattern>
                </defs>
                <rect width="980" height="548" fill="url(#pcbGrid)" />

                {/* HV vs LV Isolation Boundary */}
                <rect x="18" y="18" width="276" height="512" rx="10" fill="rgba(239,83,80,0.04)" stroke={acStroke} strokeWidth="1.3" strokeDasharray="7 5" opacity="0.7" />
                <text x="32" y="40" fill={acStroke} fontSize="10.5" fontFamily="IBM Plex Mono" fontWeight="700">
                  ZONA LISTRIK PLN 220V / 50Hz
                </text>
                <text x="316" y="40" fill={busGreen} fontSize="10.5" fontFamily="IBM Plex Mono" fontWeight="700">
                  ISOLASI OPTIK GALVANIS · LOGIKA ESP32 3,3V / 5V
                </text>

                {/* Main AC 220V Bus */}
                <line x1="54" y1="84" x2="54" y2="490" stroke={acStroke} strokeWidth="2.8" />
                <text x="42" y="72" fill={acStroke} fontSize="10" fontFamily="IBM Plex Mono" fontWeight="700">L (220V)</text>
                <line x1="86" y1="84" x2="86" y2="490" stroke="#6E7A8D" strokeWidth="2.2" />
                <text x="81" y="72" fill={textMuted} fontSize="10" fontFamily="IBM Plex Mono" fontWeight="700">N</text>

                {/* Non-invasive CT Clamp Ring Symbol around L wire */}
                <ellipse cx="54" cy="170" rx="11" ry="6" fill="none" stroke={busAmber} strokeWidth="2.4" />

                {/* Essential Protected Fridge Bypass */}
                <path d="M 54 102 L 280 102" stroke={busGreen} strokeWidth="2.6" className="wire-flow" fill="none" />
                <text x="108" y="94" fill={busGreen} fontSize="10" fontFamily="IBM Plex Sans" fontWeight="700">
                  Jalur Kulkas Esensial (Selalu Aman)
                </text>

                {/* AC Taps */}
                <path d="M 54 170 L 114 170 M 86 190 L 114 190" stroke={acStroke} strokeWidth="1.7" fill="none" />
                <path d="M 54 278 L 114 278 M 86 296 L 114 296" stroke={acStroke} strokeWidth="1.7" fill="none" />
                <path d="M 54 388 L 114 388" stroke={acStroke} strokeWidth="1.7" fill="none" />
                <path d="M 54 474 L 114 474 M 86 490 L 114 490" stroke={acStroke} strokeWidth="1.7" fill="none" />

                {/* ANIMATED SIGNAL BUSES */}
                {/* UART2 PZEM -> ESP32 */}
                <path d="M 278 176 L 350 176 L 350 208 L 396 208" stroke={busBlue} strokeWidth="2.2" className="wire-flow" fill="none" />
                <text x="296" y="168" fill={busBlue} fontSize="9" fontFamily="IBM Plex Mono">UART2 (16/17)</text>

                {/* I2C Harmonic ADC -> ESP32 */}
                <path d="M 278 286 L 366 286 L 366 248 L 396 248" stroke={busGreen} strokeWidth="2.2" className="wire-flow" fill="none" />
                <text x="296" y="278" fill={busGreen} fontSize="9" fontFamily="IBM Plex Mono">I2C (21/22)</text>

                {/* Relay Control GPIO32/33 */}
                <path
                  d="M 396 332 L 330 332 L 330 394 L 278 394"
                  stroke={sensors.relay_1_closed && sensors.relay_2_closed ? busAmber : acStroke}
                  strokeWidth="2.2"
                  fill="none"
                />
                <text x="296" y="384" fill={busAmber} fontSize="9" fontFamily="IBM Plex Mono">GPIO32/33</text>

                {/* +5V Regulated Rail */}
                <path d="M 278 482 L 500 482 L 500 384" stroke={busAmber} strokeWidth="1.8" strokeDasharray="4 4" fill="none" />
                <text x="334" y="474" fill={busAmber} fontSize="9" fontFamily="IBM Plex Mono">+5V DC ISOLATED RAIL</text>

                {/* I2C ESP32 -> OLED */}
                <path d="M 604 196 L 652 196 L 652 114 L 700 114" stroke={busGreen} strokeWidth="2.2" className="wire-flow" fill="none" />

                {/* UART1 ESP32 <-> mmWave Radar */}
                <path
                  d="M 604 248 L 700 248"
                  stroke={sensors.mmwave_detected ? busBlue : textMuted}
                  strokeWidth={sensors.mmwave_detected ? '2.6' : '1.6'}
                  className={sensors.mmwave_detected ? 'wire-flow' : undefined}
                  fill="none"
                />
                <text x="614" y="238" fill={busBlue} fontSize="9" fontFamily="IBM Plex Mono">UART1 (25/26)</text>

                {/* PWM 38kHz ESP32 -> IR Blaster */}
                <path
                  d="M 604 306 L 652 306 L 652 362 L 700 362"
                  stroke={sensors.ir_tx_active ? acStroke : busAmber}
                  strokeWidth={sensors.ir_tx_active ? '3.0' : '2.0'}
                  className={sensors.ir_tx_active ? 'wire-flow-fast' : undefined}
                  fill="none"
                />
                <text x="614" y="297" fill={busAmber} fontSize="9" fontFamily="IBM Plex Mono">38kHz (14)</text>

                {/* TSOP IR Learn -> GPIO13 */}
                <path d="M 604 344 L 634 344 L 634 468 L 700 468" stroke={textMuted} strokeWidth="1.5" fill="none" />

                {/* ================= MODULES ================= */}
                {/* 1. PZEM-004T */}
                <g onClick={() => setSelected('pzem')} style={{ cursor: 'pointer' }}>
                  <rect x="114" y="138" width="164" height="76" rx="8" fill={boxFill} stroke={selStroke('pzem')} strokeWidth={selWidth('pzem')} />
                  <text x="126" y="160" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">1. Sensor Listrik</text>
                  <text x="126" y="177" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">PZEM-004T v3 · CT 100A</text>
                  <text x="126" y="200" fill={busAmber} fontSize="10.5" fontFamily="IBM Plex Mono" fontWeight="700">
                    {electrical.p_watts.toFixed(0)} W · PF {electrical.power_factor.toFixed(2)}
                  </text>
                </g>

                {/* 2. Harmonic ADC */}
                <g onClick={() => setSelected('ads_ct')} style={{ cursor: 'pointer' }}>
                  <rect x="114" y="248" width="164" height="76" rx="8" fill={boxFill} stroke={selStroke('ads_ct')} strokeWidth={selWidth('ads_ct')} />
                  <text x="126" y="270" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">Sensor Harmonik</text>
                  <text x="126" y="287" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">SCT-013 + ADS1115</text>
                  <text x="126" y="310" fill={busGreen} fontSize="10.5" fontFamily="IBM Plex Mono" fontWeight="700">
                    THD {electrical.thd_percent.toFixed(1)}% · H3 {electrical.h3_amps.toFixed(2)}A
                  </text>
                </g>

                {/* 3. 2-Ch Relay with LIVE MOVING CONTACT BLADES! */}
                <g onClick={() => setSelected('relay')} style={{ cursor: 'pointer' }}>
                  <rect x="114" y="354" width="164" height="80" rx="8" fill={boxFill} stroke={selStroke('relay')} strokeWidth={selWidth('relay')} />
                  <text x="126" y="375" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">Relay Lampu &amp; Colokan</text>
                  {/* Animated Switch Blade 1 */}
                  <circle cx="132" cy="396" r="3" fill={busAmber} />
                  <circle cx="164" cy="396" r="3" fill={busAmber} />
                  <line
                    x1="132"
                    y1="396"
                    x2={sensors.relay_1_closed ? '164' : '159'}
                    y2={sensors.relay_1_closed ? '396' : '386'}
                    stroke={sensors.relay_1_closed ? busGreen : acStroke}
                    strokeWidth="2.4"
                  />
                  <text x="174" y="399" fill={sensors.relay_1_closed ? busGreen : acStroke} fontSize="9.5" fontFamily="IBM Plex Mono" fontWeight="700">
                    Z1: {sensors.relay_1_closed ? 'ON' : 'PUTUS'}
                  </text>
                  {/* Animated Switch Blade 2 */}
                  <circle cx="132" cy="418" r="3" fill={busAmber} />
                  <circle cx="164" cy="418" r="3" fill={busAmber} />
                  <line
                    x1="132"
                    y1="418"
                    x2={sensors.relay_2_closed ? '164' : '159'}
                    y2={sensors.relay_2_closed ? '418' : '408'}
                    stroke={sensors.relay_2_closed ? busGreen : acStroke}
                    strokeWidth="2.4"
                  />
                  <text x="174" y="421" fill={sensors.relay_2_closed ? busGreen : acStroke} fontSize="9.5" fontFamily="IBM Plex Mono" fontWeight="700">
                    Z2: {sensors.relay_2_closed ? 'ON' : 'PUTUS'}
                  </text>
                </g>

                {/* 4. Isolated PSU */}
                <g onClick={() => setSelected('psu')} style={{ cursor: 'pointer' }}>
                  <rect x="114" y="452" width="164" height="60" rx="8" fill={boxFill} stroke={selStroke('psu')} strokeWidth={selWidth('psu')} />
                  <text x="126" y="474" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">Catu Daya 5V + Fuse</text>
                  <text x="126" y="494" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">HLK-PM01 · 1A + MOV</text>
                </g>

                {/* CENTER MCU: ESP32 DEVKIT V1 WITH GOLD PIN HEADERS */}
                <g onClick={() => setSelected('esp32')} style={{ cursor: 'pointer' }}>
                  <rect x="396" y="146" width="208" height="238" rx="10" fill="#181F2B" stroke={selStroke('esp32')} strokeWidth={selWidth('esp32')} />
                  {/* Metallic RF Shield Can */}
                  <rect x="444" y="158" width="112" height="44" rx="4" fill="#2A3444" stroke="#4B586E" strokeWidth="1" />
                  <text x="458" y="185" fill="#DCE4F0" fontSize="11.5" fontFamily="IBM Plex Mono" fontWeight="700">ESP-WROOM-32</text>
                  {/* Gold Pin Header Pads Left & Right */}
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <g key={idx}>
                      <circle cx="406" cy="212" r="3" transform={`translate(0, ${idx * 22})`} fill="#E5B75B" />
                      <circle cx="594" cy="212" r="3" transform={`translate(0, ${idx * 22})`} fill="#E5B75B" />
                    </g>
                  ))}
                  <text x="418" y="215" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">16/17 ◀ PZEM UART2</text>
                  <text x="418" y="237" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">21/22 ◀ I2C ADC/OLED</text>
                  <text x="418" y="259" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">25-27 ▶ LD2410 Radar</text>
                  <text x="418" y="281" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">14    ▶ IR 38kHz PWM</text>
                  <text x="418" y="303" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">13    ◀ TSOP IR Learn</text>
                  <text x="418" y="325" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">32/33 ▶ Opto Relay</text>
                  <rect x="418" y="344" width="164" height="24" rx="5" fill="rgba(92,149,248,0.16)" />
                  <text x="430" y="360" fill={busBlue} fontSize="9.5" fontFamily="IBM Plex Mono" fontWeight="700">
                    FSM: {closed_loop.fsm_state}
                  </text>
                </g>

                {/* RIGHT PERIPHERALS */}
                {/* OLED Display */}
                <g onClick={() => setSelected('oled')} style={{ cursor: 'pointer' }}>
                  <rect x="700" y="72" width="252" height="86" rx="8" fill={boxFill} stroke={selStroke('oled')} strokeWidth={selWidth('oled')} />
                  <text x="714" y="94" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">Layar OLED Lokal (0x3C)</text>
                  <rect x="714" y="104" width="224" height="42" rx="4" fill="#0B1017" stroke="#283548" />
                  <text x="724" y="121" fill="#60A5FA" fontSize="10" fontFamily="IBM Plex Mono" fontWeight="600">
                    P:{electrical.p_watts.toFixed(0)}W · PF:{electrical.power_factor.toFixed(2)}
                  </text>
                  <text x="724" y="138" fill="#2DBB89" fontSize="10" fontFamily="IBM Plex Mono">
                    RADAR: {sensors.mmwave_detected ? 'ADA ORANG' : 'KOSONG'}
                  </text>
                </g>

                {/* HLK-LD2410B mmWave Radar */}
                <g onClick={() => setSelected('mmwave')} style={{ cursor: 'pointer' }}>
                  <rect x="700" y="190" width="252" height="102" rx="8" fill={boxFill} stroke={selStroke('mmwave')} strokeWidth={selWidth('mmwave')} />
                  <text x="714" y="212" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">3. Radar mmWave 24GHz</text>
                  <text x="714" y="230" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">HLK-LD2410B · FMCW</text>
                  {/* Radar Wave Arcs Icon */}
                  <path d="M 918 228 A 14 14 0 0 1 918 250" fill="none" stroke={sensors.mmwave_detected ? busBlue : textMuted} strokeWidth="2" />
                  <path d="M 926 220 A 24 24 0 0 1 926 258" fill="none" stroke={sensors.mmwave_detected ? busBlue : textMuted} strokeWidth="2" opacity="0.65" />
                  <text x="714" y="256" fill={sensors.mmwave_detected ? busBlue : textMuted} fontSize="11" fontFamily="IBM Plex Sans" fontWeight="700">
                    {sensors.mmwave_detected ? `Target terdeteksi (${sensors.mmwave_distance_m.toFixed(1)} m)` : 'Ruangan Kosong'}
                  </text>
                  <text x="714" y="276" fill={sensors.pir_false_vacant ? acStroke : busGreen} fontSize="10" fontFamily="IBM Plex Sans">
                    {sensors.pir_false_vacant ? 'Orang duduk diam terbaca (PIR gagal)' : 'Deteksi napas & mikro-gerak'}
                  </text>
                </g>

                {/* 38kHz IR Blaster Stage */}
                <g onClick={() => setSelected('ir_tx')} style={{ cursor: 'pointer' }}>
                  <rect x="700" y="318" width="252" height="92" rx="8" fill={boxFill} stroke={selStroke('ir_tx')} strokeWidth={selWidth('ir_tx')} />
                  <text x="714" y="340" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">4. Pemancar IR AC (38kHz)</text>
                  <text x="714" y="358" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">2N2222A · Rb=1kΩ · IR LED 940nm</text>
                  <text x="714" y="388" fill={sensors.ir_obstructed ? acStroke : sensors.ir_tx_active ? busAmber : busGreen} fontSize="10.5" fontFamily="IBM Plex Sans" fontWeight="700">
                    {sensors.ir_tx_active
                      ? 'MENGIRIM SINYAL AC OFF...'
                      : sensors.ir_obstructed
                        ? 'Jalur IR terhalang (AI akan retry)'
                        : 'Jalur ke AC terbuka · Siaga'}
                  </text>
                </g>

                {/* TSOP38238 Receiver */}
                <g onClick={() => setSelected('ir_rx')} style={{ cursor: 'pointer' }}>
                  <rect x="700" y="434" width="252" height="72" rx="8" fill={boxFill} stroke={selStroke('ir_rx')} strokeWidth={selWidth('ir_rx')} />
                  <text x="714" y="456" fill={textMain} fontSize="11.5" fontFamily="IBM Plex Sans" fontWeight="700">Penerima Remote (TSOP38238)</text>
                  <text x="714" y="476" fill={textMuted} fontSize="9.5" fontFamily="IBM Plex Mono">Mode belajar kode remote semua merek AC</text>
                </g>
              </svg>
            </div>
          </div>

          {/* RIGHT SIDEBAR: INSPECTOR + COST COMPARISON + COLLAPSIBLE JSON */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="panel-card p-5">
              <div className="text-[10.5px] font-bold uppercase tracking-wide mb-1" style={{ color: 'var(--accent-cobalt)' }}>
                Detail Modul Terpilih
              </div>
              <h3 className="text-base font-bold m-0">{spec.title}</h3>
              <div className="font-mono-tech text-xs mt-1 mb-3.5" style={{ color: 'var(--ink-muted)' }}>
                {spec.part}
              </div>

              <div className="space-y-3.5 text-xs">
                <p className="m-0 leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>{spec.role}</p>

                <div className="p-3 rounded-xl" style={{ backgroundColor: 'var(--bg-canvas)' }}>
                  <div className="text-[10.5px] font-semibold mb-0.5" style={{ color: 'var(--ink-muted)' }}>Koneksi Pin ESP32</div>
                  <div className="font-mono-tech text-[11px] font-medium">{spec.pins}</div>
                </div>

                <div
                  className="p-3 rounded-xl flex items-start gap-2.5"
                  style={{ backgroundColor: 'var(--accent-emerald-soft)', color: 'var(--accent-emerald)' }}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong>Keamanan:</strong> {spec.safety}
                  </div>
                </div>
              </div>
            </div>

            {/* Visual Hardware Cost Advantage Bar */}
            <div className="panel-card p-4">
              <div className="text-xs font-bold mb-3">Perbandingan Biaya Perangkat per Ruangan</div>
              <div className="space-y-2.5 text-[11px]">
                {[
                  { name: 'NiloGuard AIoT (Kita)', price: 'Rp 585 rb', pct: 12, col: 'var(--accent-emerald)' },
                  { name: 'Emporia Vue (16 CT)', price: 'Rp 3,2 jt', pct: 66, col: 'var(--accent-amber)' },
                  { name: 'Sense / Wiser NILM', price: 'Rp 4,8 jt', pct: 100, col: 'var(--accent-vermilion)' },
                ].map((item) => (
                  <div key={item.name}>
                    <div className="flex justify-between mb-1">
                      <span className="font-medium">{item.name}</span>
                      <span className="font-mono-tech font-bold" style={{ color: item.col }}>{item.price}</span>
                    </div>
                    <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-inset)' }}>
                      <div className="h-full rounded-full" style={{ width: `${item.pct}%`, backgroundColor: item.col }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Collapsible Raw JSON */}
            <div className="panel-card p-4">
              <button
                type="button"
                onClick={() => setShowRawJson((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold cursor-pointer bg-transparent border-0 p-0"
                style={{ color: 'var(--ink-primary)' }}
              >
                <span>Paket Data JSON ESP32 Langsung</span>
                {showRawJson ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {showRawJson && (
                <pre
                  className="mt-3 mb-0 p-3 rounded-lg font-mono-tech text-[10.5px] leading-relaxed overflow-auto"
                  style={{ backgroundColor: '#12161D', color: '#DCE4EE', maxHeight: '200px' }}
                >
                  {liveJsonPayload}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
