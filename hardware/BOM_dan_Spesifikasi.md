# NiloGuard AIoT — Bill of Materials (BOM), Pinout & Keselamatan Elektronika

Dokumen ini siap digunakan langsung sebagai bahan **BAB III (Rancangan Sistem)** dan **BAB IV (Rencana Anggaran)** pada proposal *AIoT Innovation Competition — BINUS Robotics Cup 2026*.

---

## 1. Bill of Materials (Estimasi Harga Pasar Indonesia 2026)

| No | Komponen | Spesifikasi Teknis | Qty | Harga Satuan (Rp) | Subtotal (Rp) |
| :-: | :--- | :--- | :-: | --: | --: |
| 1 | **ESP32 DevKit V1 (30-Pin)** | Dual-Core 240 MHz, Wi-Fi/BLE, 4 MB Flash | 1 | 68.000 | 68.000 |
| 2 | **PZEM-004T v3.0 + CT 100A** | Single-point NILM energy meter (V, I, P, kWh, PF, Freq) | 1 | 135.000 | 135.000 |
| 3 | **HLK-LD2410B / LD2410C** | Radar mmWave 24 GHz FMCW (deteksi manusia bergerak & duduk diam) | 1 | 68.000 | 68.000 |
| 4 | **SCT-013-030 + ZMPT101B** | Cabang sensor gelombang 50 Hz untuk ekstraksi harmonik & V-I | 1 set | 115.000 | 115.000 |
| 5 | **ADS1115 16-Bit ADC (I2C)** | Sampling presisi tinggi untuk sinyal harmonik AC | 1 | 28.000 | 28.000 |
| 6 | **2-Ch Optocoupler Relay 5V** | 10A 250VAC, Active-LOW, isolasi galvanik `JD-VCC` | 1 | 24.000 | 24.000 |
| 7 | **OLED 0.96" SSD1306 (I2C)** | Display status lokal 128×64 di panel MCB | 1 | 32.000 | 32.000 |
| 8 | **IR Blaster Stage** | IR LED 940 nm + Transistor `2N2222A` + Resistor `1kΩ` & `33Ω` | 1 set | 12.000 | 12.000 |
| 9 | **TSOP38238 IR Receiver** | Penerima 38 kHz untuk *cloning* remote AC lintas merek | 1 | 10.000 | 10.000 |
| 10 | **HLK-PM01 + Proteksi AC** | PSU terisolasi 220VAC → 5VDC + Sekering 1A + Varistor MOV 10D471K | 1 set | 48.000 | 48.000 |
| 11 | **Box DIN-Rail, PCB, Terminal** | Enclosure ABS tahan api, terminal blok 15A, kabel NYAF | 1 set | 45.000 | 45.000 |
| | **TOTAL ESTIMASI PER NODE** | *(Bandingkan dengan Sense Komersial ~Rp4.800.000)* | | | **Rp585.000** |

---

> Panduan rakit, versi komponen dan library, serta urutan uji: Google Doc "NiloGuard: Panduan Perakitan Hardware Node ESP32". Versi 1 belum memakai cabang SCT-013/ZMPT101B/ADS1115 (ADS1115 maks. 860 SPS, tidak cukup untuk harmonik H9 = 450 Hz).

## 2. Tabel Pinout ESP32 DevKit V1 (Terverifikasi Bebas Konflik Strapping Pin)

| Pin ESP32 | Fungsi | Modul Terhubung | Catatan Teknis |
| :--- | :--- | :--- | :--- |
| `GPIO16` (`RX2`) | UART2 RX | `PZEM-004T` TX | Lewat level shifter BSS138 (PZEM 5V, ESP32 3.3V) |
| `GPIO17` (`TX2`) | UART2 TX | `PZEM-004T` RX | Baudrate 9600 bps (Modbus-RTU) |
| `GPIO21` (`SDA`) | I2C Data | `OLED` (`0x3C`); `ADS1115` baru di tahap 2 | Pull-up sudah ada di modul OLED |
| `GPIO22` (`SCL`) | I2C Clock | `OLED` (`0x3C`) | |
| `GPIO25` (`RX1`) | UART1 RX | `HLK-LD2410B` TX | Baudrate 256000 bps (jarak & energi target) |
| `GPIO26` (`TX1`) | UART1 TX | `HLK-LD2410B` RX | Konfigurasi sensitivitas gate jarak |
| `GPIO27` | Digital Input | `HLK-LD2410B` OUT | Sinyal *hardware presence* latensi nol |
| `GPIO14` | PWM 38 kHz | Base `2N2222A` (via `1kΩ`) | Drive IR LED 940 nm (~100 mA pulsa, jarak 6–8 m) |
| `GPIO13` | Digital Input | `TSOP38238` OUT | Mode belajar remote AC ruangan |
| `GPIO32` | Digital Output | Relay `IN1` (Zona Lampu) | Active-LOW, beban di kontak NC (ESP32 mati = lampu tetap menyala) |
| `GPIO33` | Digital Output | Relay `IN2` (Zona Utility) | Active-LOW, beban di kontak NC |
| `GPIO4` | Input Pull-Up | Pushbutton | Tekan singkat: uji kirim IR OFF. Tahan 2 detik: belajar kode IR dari remote AC |

---

## 3. Standar Keselamatan Listrik AC 220V
1. **Isolasi Kontak Relay:** Isolasi antara kontak 220VAC dan sisi ESP32 diberikan oleh relay itu sendiri (koil vs kontak) dan PSU HLK yang terisolasi. Jumper `JD-VCC` tetap terpasang; lepas hanya jika relay tidak mau lepas dengan sinyal 3,3V (VCC ke 3V3, JD-VCC ke 5V).
2. **Proteksi Arus Lebih & Surja:** Pasang **Sekering 1A (Slow-Blow)** secara seri pada masukan Fasa (`L`) menuju `HLK-PM01` serta **Varistor MOV 10D471K** paralel antara `L` dan `N` untuk meredam lonjakan tegangan PLN.
3. **Jalur Esensial Bypass:** Kulkas/router laboratorium dihubungkan langsung dari MCB utama (*bypass* relay) sehingga tidak mungkin terputus secara tidak sengaja oleh otomasi.
4. **Pemasangan Non-Invasif CT Clamp:** Klem `PZEM-004T` dan `SCT-013` dijepitkan hanya pada **satu konduktor Fasa (`L`)** (jangan menjepit kabel Fasa + Netral bersamaan karena medan magnet akan saling meniadakan).
