# NiloGuard versi PIR: panduan rangkaian full

Versi sementara node NiloGuard, dipakai selama **PZEM-004T v3.0** dan **HLK-LD2410C** belum tersedia.

| Bagian | Versi ini | Versi lengkap |
| :--- | :--- | :--- |
| Deteksi orang | PIR HC-SR501 (hanya gerakan) | Radar LD2410C (bergerak dan duduk diam) |
| Data daya | **Simulasi**, bukan pengukuran | PZEM-004T |
| Relay, IR, OLED, tombol | Sama | Sama |

- Firmware: [`niloguard_esp32_pir.ino`](niloguard_esp32_pir.ino)
- Versi lengkap: [`../esp32_production/niloguard_esp32.ino`](../esp32_production/niloguard_esp32.ino)
- Komponen dan pinout versi lengkap: [`../BOM_dan_Spesifikasi.md`](../BOM_dan_Spesifikasi.md)

> **Angka daya di versi ini buatan.** Jangan dipakai sebagai hasil uji atau data pengukuran di proposal. OLED selalu menampilkan label `(SIMULASI)`.

> **Panduan ini hanya untuk sisi 5V dan 3,3V.** Biarkan terminal COM, NO, dan NC relay kosong. Jangan menyambungkan listrik 220V ke rangkaian di breadboard.

## 1. Rangkaian

![Rangkaian full NiloGuard versi PIR](rangkaian_pir.svg)

Gambar ini skema, bukan posisi fisik pin. Ikuti label yang tercetak di board. Semua GND harus tersambung menjadi satu.

## 2. Komponen

| Komponen | Jumlah | Catatan |
| :--- | :-: | :--- |
| ESP32 DevKit V1 (ESP32-WROOM-32) | 1 | |
| OLED 0,96 inci SSD1306 I2C | 1 | Alamat `0x3C` |
| PIR HC-SR501 | 1 | Pengganti sementara LD2410C |
| Modul relay 5V, aktif-LOW | 1 | 2 kanal. Modul 1 kanal cukup untuk tes, pakai IN1 saja |
| Push button | 1 | |
| LED IR 940 nm | 1 | Jangan pakai 850 nm |
| Transistor 2N2222A | 1 | Penguat arus LED IR |
| Resistor 1 kΩ (1/4 W) | 1 | Basis transistor |
| Resistor 33 Ω (1/2 W) | 1 | Pembatas arus LED IR |
| TSOP38238 | 1 | Penerima IR untuk belajar kode remote. Alternatif: VS1838B (cek urutan kakinya) |
| Kapasitor 470 µF 16 V dan 100 nF | 1 + 1 | Penstabil 5V. Disarankan, terutama kalau ESP32 sering reset |
| Breadboard, kabel jumper | secukupnya | |

## 3. Tabel sambungan

### Rel daya

| Dari ESP32 | Ke | Dipakai oleh |
| :--- | :--- | :--- |
| VIN | Rel 5V | PIR, relay, LED IR (lewat 33 Ω), kapasitor |
| 3V3 | Rel 3,3V | OLED, TSOP38238 |
| GND | Rel GND | Semua modul |

Saat ESP32 dicolok ke USB, pin VIN mengeluarkan sekitar 5V. Jangan memasang catu daya lain ke rel yang sama. Jangan memberi 5V ke pin 3V3 atau ke GPIO mana pun.

### Sinyal

| Pin ESP32 | Ke | Fungsi |
| :--- | :--- | :--- |
| `GPIO21` | OLED SDA | Data I2C |
| `GPIO22` | OLED SCL | Clock I2C |
| `GPIO27` | PIR OUT | HIGH berarti ada gerakan |
| `GPIO32` | Relay IN1 | Zona lampu |
| `GPIO33` | Relay IN2 | Zona utilitas (kosongkan kalau relay 1 kanal) |
| `GPIO4` | Tombol kaki 1, kaki 2 ke GND | Kirim dan belajar IR |
| `GPIO14` | Resistor 1 kΩ, lalu basis 2N2222A | Kirim IR 38 kHz |
| `GPIO13` | TSOP38238 OUT | Terima IR |

### Pemancar IR

| Dari | Ke |
| :--- | :--- |
| Rel 5V | Resistor 33 Ω |
| Resistor 33 Ω | Anoda LED IR (kaki panjang) |
| Katoda LED IR (kaki pendek) | Kolektor 2N2222A |
| Emitor 2N2222A | GND |
| `GPIO14` | Resistor 1 kΩ, lalu basis 2N2222A |

LED IR membutuhkan sekitar 100 mA, terlalu besar untuk pin ESP32. Karena itu GPIO14 hanya mengendalikan transistor, dan arus LED diambil dari 5V. Jangan menyambungkan LED IR langsung ke GPIO.

**Urutan kaki transistor berbeda antar tipe.** Dilihat dari sisi datar dengan kaki ke bawah, PN2222A umumnya E-B-C, sedangkan P2N2222A C-B-E. Cek datasheet sesuai tulisan di badan transistor.

### Catatan modul

- **OLED dan PIR:** urutan pin berbeda antar penjual. Baca label di PCB sebelum menyambung.
- **TSOP38238:** kaki 1, 2, 3 dihitung dari kiri saat kubahnya menghadap Anda.
- **Tombol:** pakai dua kaki yang berseberangan diagonal. Tidak perlu resistor, karena pull-up internal ESP32 sudah aktif.
- **Relay:** kalau ada jumper H/L, pilih L. Modulnya sudah punya transistor dan dioda, jadi tidak perlu tambahan.
- **Kapasitor 470 µF:** kaki negatif (bergaris) ke GND. Jangan terbalik.

## 4. Upload firmware

1. Pasang library lewat Library Manager:

   | Library | Versi yang dipakai |
   | :--- | :--- |
   | IRremoteESP8266 | 2.9.0 |
   | ArduinoJson | 7.4.3 |
   | Adafruit SSD1306 | 2.5.18 |
   | Adafruit GFX Library dan Adafruit BusIO | ikut terpasang dengan SSD1306 |

2. Buka `niloguard_esp32_pir.ino`, pilih board **ESP32 Dev Module** dan port yang sesuai.
3. Isi `WIFI_SSID`, `WIFI_PASS`, dan `BACKEND_URL`. Tanpa WiFi, kontrol lokal tetap berjalan.
4. Klik **Upload**, lalu buka Serial Monitor di 115200 baud.

Kode ini sudah berhasil dikompilasi dengan board package esp32 4.0.0. Acuan firmware NiloGuard adalah seri 3.3.x. Kalau fungsi IR bermasalah di 4.0.0, coba turunkan ke 3.3.x lebih dulu.

> **Repo ini publik.** Jangan commit file yang sudah berisi nama dan password WiFi asli.

## 5. Urutan rakit dan uji

Cabut USB setiap kali memasang kabel. Lanjut ke tahap berikutnya hanya kalau tahap sebelumnya lulus.

| Tahap | Pasang | Lulus jika |
| :-: | :--- | :--- |
| 1 | ESP32 saja | Serial Monitor menampilkan `[NILOGUARD] versi sementara` dan tidak reset berulang |
| 2 | OLED | Layar menampilkan `NILOGUARD  PANTAU` |
| 3 | PIR | Setelah pemanasan 30 detik, tulisan berganti antara `PIR: ada gerakan` dan `PIR: tidak ada gerak` |
| 4 | Relay, tanpa beban | Setelah 30 detik tanpa gerakan, relay berbunyi dan layar menampilkan `Zona OFF`. Saat ada gerakan, relay lepas dan kembali `Zona ON` |
| 5 | Tombol dan TSOP38238 | Tahan tombol 2 detik lalu lepas, arahkan remote AC dari jarak 10 sampai 30 cm, tekan OFF. Layar menampilkan `Kode OFF tersimpan` |
| 6 | LED IR dan transistor | Tekan tombol singkat, AC asli mati |

Sebelum mencolok USB, pastikan rel 5V, rel 3,3V, dan GND tidak saling bersentuhan. Di tahap 6, kedipan LED IR biasanya terlihat lewat kamera depan ponsel.

### Uji alur lengkap

Status yang diharapkan saat ruangan kosong:

```text
PANTAU -> TENGGANG (30 detik) -> LEPAS ZONA -> CEK IR -> HEMAT
```

Perintah di Serial Monitor:

| Ketik | Fungsi |
| :-: | :--- |
| `a` | Menyalakan atau mematikan AC simulasi |
| `h` | Menghalangi atau membuka jalur IR simulasi. Saat terhalang, alur berakhir di `IR GAGAL` setelah dua kali kirim ulang |

Kalau bagian IR belum dipasang, alur berakhir di `IR GAGAL` karena kode OFF belum ada. Ketik `a` sebelum waktu tenggang habis supaya AC simulasi mati dan alur berakhir di `HEMAT`.

`HEMAT` di versi ini hanya membuktikan alur programnya benar. Matinya AC asli belum terverifikasi, karena daya tidak diukur.

## 6. Menghubungkan ke dashboard

1. Sambungkan laptop dan ESP32 ke WiFi 2,4 GHz yang sama.
2. Jalankan backend supaya bisa diakses dari jaringan:

   ```bash
   cd backend && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```

3. Cari IP laptop. Di macOS: `ipconfig getifaddr en0`. Di Windows: `ipconfig`.
4. Isi `BACKEND_URL` dengan `http://IP-LAPTOP:8000/api/wokwi/sync`.

Backend saat ini hanya membaca `occupancy_mode` dan `ir_obstructed`. Firmware juga mengirim `presence_sensor: "pir"` dan `meter_source: "simulasi"` sebagai penanda asal data.

## 7. Masalah umum

| Gejala | Periksa |
| :--- | :--- |
| OLED kosong | SDA dan SCL tertukar, VCC dan GND terbalik, atau alamatnya `0x3D` |
| PIR selalu mendeteksi gerakan | Tunggu pemanasan, putar potensio waktu ke minimum, jauhkan dari kipas, AC, dan sinar matahari |
| Lampu mati padahal masih ada orang | Batasan PIR: orang duduk diam tidak terdeteksi. Naikkan `GRACE_MS` |
| Relay tidak mau lepas | Sinyal 3,3V kurang tinggi. Kalau ada jumper JD-VCC: lepas, lalu VCC ke 3V3 dan JD-VCC ke 5V |
| Belajar IR gagal | Dekatkan remote, jauhkan TSOP dari sinar matahari, cek urutan kakinya |
| Kode tersimpan, AC tidak merespons | Cek kaki transistor dan arah LED, lalu dekatkan LED ke penerima AC |
| ESP32 reset saat relay bekerja | Pasang kapasitor 470 µF dekat VIN, ganti kabel atau port USB |
| Upload berhenti di `Connecting...` | Tahan tombol BOOT sampai proses tulis dimulai |
| `[SYNC] gagal` | Cek IP laptop, `--host 0.0.0.0`, firewall, dan WiFi 2,4 GHz |

## 8. Upgrade ke versi lengkap

1. Lepas PIR, lalu pasang LD2410C: OUT ke `GPIO27`, TX ke `GPIO25`, RX ke `GPIO26`, VCC ke 5V.
2. Pasang PZEM-004T lewat level shifter BSS138: TX ke `GPIO16`, RX ke `GPIO17`.
3. Upload `niloguard_esp32.ino`. Kode IR yang sudah dipelajari tetap tersimpan selama flash tidak dihapus.

Sisi 220V PZEM dan beban relay dikerjakan atau diawasi orang yang kompeten, dengan MCB mati. Jangan menyambungkan USB laptop saat 220V aktif.
