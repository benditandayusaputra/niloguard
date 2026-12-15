# NiloGuard Gateway

Gateway baru untuk node fisik (ESP32 + PZEM-004T + LD2410). Folder ini terpisah dari `backend/`, yang berisi digital twin dan simulasi gelombang 2 kHz. Gateway ini bekerja dengan data 1 Hz dari PZEM lewat MQTT, sesuai kontrak v1 (disetujui 15 Des 2026).

## Alur

| Tahap | Modul | Isi |
| :--- | :--- | :--- |
| Sense | `contract.py`, `bus.py` | Parse telemetri, buang duplikat (QoS 1), hitung pesan hilang dari `seq` |
| Think | `events.py`, `models.py` | Kejadian saat \|ΔP\| ≥ 20 W lalu stabil 3 s. Extra Trees menebak alat, Isolation Forest menilai dayanya |
| Act | `control.py` (`DecisionEngine`) | Ruang kosong 10 menit: relay 1 dan 2 putus, IR `ac_off`. Kulkas tidak disentuh |
| Verify | `control.py` (`Verifier`) | Ack dalam 5 s, daya turun ≥ 70% dalam 120 s, maksimal 2 kali coba ulang, lalu peringatan |
| Simpan | `store.py` | SQLite: telemetri, kejadian, perintah, ack, verifikasi, peringatan, penghematan |

`fake_node.py` meniru ESP32 sesuai kontrak, termasuk Last Will dan mode cadangan 30 menit, supaya gateway bisa diuji sebelum board jadi.

## Menjalankan

```bash
cd gateway
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q
```

Simulasi dipercepat (tanpa broker, 25 menit selesai dalam beberapa detik):

```bash
.venv/bin/python -m niloguard_gw sim --scenario kelas-normal
```

Skenario: `kelas-normal`, `duduk-diam`, `ir-terhalang`, `ac-bermasalah`, `gateway-mati`.

Dengan Mosquitto sungguhan (dua terminal):

```bash
mosquitto_passwd -c mosquitto/passwd gateway && mosquitto_passwd mosquitto/passwd node-lab01
mosquitto -c mosquitto/mosquitto.conf -v
.venv/bin/python -m niloguard_gw run --user gateway --password ... --wait 60
.venv/bin/python -m niloguard_gw node --user node-lab01 --password ...
```

Node palsu menerima perintah di terminal: `kosong`, `ada`, `diam`, `on ac`, `off lampu`, dan seterusnya.

## Dasbor

Streamlit hanya menjadi wadah. Seluruh tampilan ada di `dashboard/index.html`, dimuat sekali sebagai satu komponen, lalu mengambil data langsung dari gateway lewat WebSocket di port 8770. Karena itu halaman tidak berkedip walaupun data berubah tiap detik. Switch relay dan tombol AC mengirim perintah ke gateway, dan perintah itu tetap melewati verifikasi daya. Kalau ada perintah lain yang sedang diverifikasi, perintah manual masuk antrean dan dasbor menampilkan "dalam antrean".

Coba tanpa broker dan tanpa board (dua terminal, dari folder `gateway/`):

```bash
.venv/bin/python -m niloguard_gw demo --scenario ir-terhalang --speed 4 --wait 60
.venv/bin/streamlit run dashboard/app.py
```

Dengan node sungguhan, ganti perintah pertama dengan `run` (feed dasbor ikut menyala). Buka `http://<ip-laptop>:8501` dari HP di hotspot yang sama. Laptop harus mengizinkan koneksi masuk di port 8501 dan 8770.

Kendali manual bisa dipakai siapa saja yang membuka halaman. Untuk membatasinya, jalankan gateway dan Streamlit dengan `NG_DASH_TOKEN` yang sama.

## Yang masih memakai angka simulasi

- Profil alat di `room_sim.py` (AC 742 W, kulkas 115 W, lampu 36 W, dispenser 350 W). Ganti dengan rekaman asli: 30 kali nyala dan 30 kali mati per alat.
- F1 dan ambang anomali dari data simulasi tidak boleh dikutip sebagai hasil uji.
- Isolation Forest jenuh di luar rentang data latih: titik yang jauh mendapat skor sama dengan titik tepi. Karena itu peringatan anomali butuh 2 dari 3 kali nyala terakhir di atas persentil ke-99, dan hanya muncul sekali sampai alat kembali normal.
