# NiloGuard AIoT — Context-Aware Closed-Loop NILM & 24GHz mmWave Smart Building Digital Twin

**BINUS Robotics Cup 2026 · AIoT Innovation Competition (Subtema 4: Smart Grid & Infrastruktur Kota Cerdas · SDG 7, 9, 11)**

Platform simulasi digital *end-to-end*, mesin AI NILM (*Non-Intrusive Load Monitoring*) berbasis fisika 50Hz nyata, 3D Digital Twin ruangan pintar, **3D Photorealistic Hardware Workbench ESP32**, skematik CAD, firmware ESP32 produksi, dan proyek simulasi Wokwi.

---

## Cara Menjalankan (1 Perintah)

Prasyarat: `python3` + [`uv`](https://docs.astral.sh/uv/), `node` + `pnpm`.

```bash
chmod +x start.sh
./start.sh
```

Atau jalankan manual di 2 terminal:
```bash
# Terminal 1 — Backend Python Physics + ML NILM (port 8000)
cd backend && uv sync && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend 3D Studio (port 5173)
cd frontend && pnpm install && pnpm dev --host 127.0.0.1 --port 5173
```

Buka browser ke **`http://127.0.0.1:5173`**.

---

## 5 Tab Utama di NiloGuard Studio

1. **Simulasi 3D:** Maket ruang kelas pintar interaktif (partikel aliran listrik 3D, gelombang radar mmWave 24GHz, pulsa IR 38kHz + papan penghalang fisik), *Power Arc Gauge*, *sparkline* daya real-time, komposisi beban AI, dan HUD 4-tahap *closed-loop*.
2. **Workbench ESP32 (3D Hardware Lab):** Meja ESD 3D fotorealistis berisi ESP32 DevKit V1 (30 pin emas + silkscreen), OLED 0,96" SSD1306 live, PZEM-004T v3 + klem CT 100A, Radar HLK-LD2410B ber-antena mikrostrip emas, Mini Breadboard + driver IR `2N2222A`, Relay 2-Ch Songle biru, kotak sakelar beban AC 3D interaktif, Logic Analyzer 4-Channel, dan Serial Monitor 115200 baud.
3. **Cara Kerja AI:** Osiloskop AC 50Hz real-time, kurva *V-I Trajectory*, spektrum harmonik FFT (H1–H9), disagregasi live `ExtraTrees` + deteksi anomali $\Delta S$, dan **Fast-Calibration 5 detik** untuk mendaftarkan alat baru.
4. **Skematik CAD:** Diagram PCB interaktif dengan isolasi galvanik AC 220V vs DC 3,3V/5V, animasi aliran sinyal & sakelar relay bergerak, serta perbandingan biaya vs produk komersial.
5. **Hasil Uji:** Simulasi 24 jam ruang kelas (*hemat 34,8%*, *0× false shutoff* vs 8× PIR), evaluasi *held-out test set* (*Macro F1 99,9%*, *MAE 1,97 W*), uji keandalan Open-Loop vs Closed-Loop IR, dan ekspor CSV untuk Proposal BAB III.

---

## Menjalankan Uji Otomatis

```bash
# Backend unit, ML accuracy, closed-loop FSM, & WebSocket tests
cd backend && uv run pytest -v

# Frontend TypeScript & production build check
cd frontend && pnpm exec tsc --noEmit && pnpm build
```

---

## Paket Hardware Fisik & Wokwi
- Skematik CAD vektor (BAB III): `hardware/niloguard_schematic.svg`
- Bill of Materials (~Rp585.000/node) & Pinout: `hardware/BOM_dan_Spesifikasi.md`
- Firmware ESP32 fisik produksi: `hardware/esp32_production/niloguard_esp32.ino`
- Versi sementara dengan PIR dan meter simulasi (firmware, rangkaian, panduan rakit): [`hardware/niloguard_esp32_pir/`](hardware/niloguard_esp32_pir/README.md)
- Versi full dengan radar dan IR, PZEM menyusul: [`hardware/niloguard_esp32_radar/`](hardware/niloguard_esp32_radar/README.md)
- Simulasi Wokwi siap tempel (`wokwi.com/projects/new/esp32`): `wokwi/diagram.json`, `wokwi/sketch.ino`, `wokwi/libraries.txt`

## Web publik

Live di https://niloguard.benditandayusaputra.io. Push ke `main` otomatis di-deploy ke VPS.

| Fitur | Keterangan |
| :--- | :--- |
| Alat Real | Kondisi ESP32, bisa dibuka di HP. Mengendalikan alat perlu PIN |
| Pemakaian | Grafik energi per alat, dengan filter rentang waktu dan alat |
| Notifikasi | Ikon lonceng. Di iPhone, tambahkan web ke Layar Utama dulu |

Variabel di server (tidak disimpan di repo). Tanpa variabel ini, misalnya saat dijalankan di laptop, kunci dan PIN tidak diminta.

| Variabel | Fungsi |
| :--- | :--- |
| `DEVICE_KEY` | Harus sama dengan `DEVICE_KEY` di `config_wifi.h` |
| `CONTROL_PIN` | PIN untuk menyalakan atau mematikan alat dari web |
| `PUBLIC_URL` | Alamat web, sekaligus menyembunyikan IP rumah |
| `DATA_DIR` | Folder database riwayat dan langganan notifikasi. Wajib volume tetap |

Angka listrik masih dari meter virtual di ESP32, dan pembagian per alat adalah perkiraan AI dari daya total.
