# NiloGuard versi PIR: panduan rangkaian full

Versi sementara node NiloGuard, dipakai selama **PZEM-004T v3.0** dan **HLK-LD2410C** belum tersedia.

| Bagian | Versi ini | Versi lengkap |
| :--- | :--- | :--- |
| Deteksi orang | PIR HC-SR501 (hanya gerakan) | Radar LD2410C (bergerak dan duduk diam) |
| Data daya | **Simulasi**, bukan pengukuran | PZEM-004T |
| TSOP38238 | `GPIO15` | `GPIO13` |
| Contoh lampu ruangan | LED biasa di `GPIO18` | Tidak ada |
| Relay, LED IR, OLED, tombol | Sama | Sama |

- Firmware: [`niloguard_esp32_pir.ino`](niloguard_esp32_pir.ino)
- Versi lengkap: [`../esp32_production/niloguard_esp32.ino`](../esp32_production/niloguard_esp32.ino)
- Komponen dan pinout versi lengkap: [`../BOM_dan_Spesifikasi.md`](../BOM_dan_Spesifikasi.md)

> **Angka daya di versi ini buatan.** Jangan dipakai sebagai hasil uji atau data pengukuran di proposal. OLED selalu menampilkan label `(SIMULASI)`.

> **Panduan ini hanya untuk sisi 5V dan 3,3V.** Biarkan terminal COM, NO, dan NC relay kosong. Jangan menyambungkan listrik 220V ke rangkaian di breadboard.

## 1. Komponen

| Komponen | Jumlah | Catatan |
| :--- | :-: | :--- |
| ESP32 DevKit V1 (ESP32-WROOM-32, 30 pin) | 1 | |
| OLED 0,96 inci SSD1306 I2C | 1 | Alamat `0x3C` |
| PIR HC-SR501 | 1 | Pengganti sementara LD2410C |
| Modul relay 5V, aktif-LOW | 1 | 2 kanal. Kalau 1 kanal, kabel 15 dilewati |
| LED biasa dan resistor 1 kΩ | 1 + 1 | Contoh lampu ruangan. Resistor 220 atau 330 Ω juga boleh |
| Push button | 1 | |
| TSOP38238 | 1 | Penerima IR |
| Breadboard, kabel jumper | secukupnya | |
| Menyusul: LED IR 940 nm, transistor 2N2222A, resistor 1 kΩ dan 33 Ω (1/2 W) | 1 set | Untuk mematikan AC asli, lihat langkah 8 |

## 2. Rangkaian full

![Rangkaian full NiloGuard versi PIR](gambar/rangkaian-full.svg)

- **Angka di kabel** sama dengan nomor di tabel.
- **Titik bulat** berarti tersambung ke jalur itu. Kabel yang melompati jalur tanpa titik berarti tidak tersambung.
- **Sisi kiri untuk modul 5V, sisi kanan untuk modul 3,3V.** Di breadboard, pakai sepasang jalur pinggir kiri untuk 5V dan GND, dan sepasang jalur pinggir kanan untuk 3,3V dan GND.
- Posisi pin mengikuti ESP32 DevKit V1 30 pin dengan USB di bawah. Urutan pin modul bisa berbeda, jadi ikuti label di modul.

| No | Dari | Ke | Warna |
| :-: | :--- | :--- | :--- |
| 1 | ESP32 VIN | Jalur 5V | Merah |
| 2 | ESP32 GND kiri | Jalur GND kiri | Hitam |
| 3 | ESP32 3V3 | Jalur 3,3V | Oranye |
| 4 | ESP32 GND kanan | Jalur GND kanan | Hitam |
| 5 | OLED SCL | D22 | Biru |
| 6 | OLED VCC | Jalur 3,3V | Oranye |
| 7 | OLED GND | Jalur GND kanan | Hitam |
| 8 | OLED SDA | D21 | Hijau |
| 9 | PIR VCC | Jalur 5V | Merah |
| 10 | PIR OUT | D27 | Biru |
| 11 | PIR GND | Jalur GND kiri | Hitam |
| 12 | Relay VCC | Jalur 5V | Merah |
| 13 | Relay GND | Jalur GND kiri | Hitam |
| 14 | Relay IN1 | D32 | Biru |
| 15 | Relay IN2 (kalau 2 kanal) | D33 | Hijau |
| 16 | LED kaki panjang, lewat resistor 1 kΩ | D18 | Biru |
| 17 | LED kaki pendek | Jalur GND kanan | Hitam |
| 18 | Tombol kaki A | D4 | Biru |
| 19 | Tombol kaki B | Jalur GND kanan | Hitam |
| 20 | TSOP OUT | D15 | Biru |
| 21 | TSOP GND | Jalur GND kanan | Hitam |
| 22 | TSOP VS | Jalur 3,3V | Oranye |

Label `D22` di board sama dengan `GPIO22` di kode, begitu juga pin D lainnya. Warna kabel boleh berbeda, yang penting ujungnya benar.

## 3. Upload firmware

1. Pasang library lewat Library Manager:

   | Library | Versi yang dipakai |
   | :--- | :--- |
   | IRremoteESP8266 | 2.9.0 |
   | ArduinoJson | 7.4.3 |
   | Adafruit SSD1306 | 2.5.18 |
   | Adafruit GFX Library dan Adafruit BusIO | ikut terpasang dengan SSD1306 |

2. Buka `niloguard_esp32_pir.ino`, pilih board **ESP32 Dev Module** dan port yang sesuai.
3. Salin `config_wifi.example.h` menjadi `config_wifi.h`, lalu isi nama WiFi, password, dan nama laptop. Tanpa WiFi, kontrol lokal tetap berjalan.
4. Klik **Upload**, lalu buka Serial Monitor di 115200 baud.

Kode ini sudah berhasil dikompilasi dengan board package esp32 4.0.0. Acuan firmware NiloGuard adalah seri 3.3.x. Kalau fungsi IR bermasalah di 4.0.0, coba turunkan ke 3.3.x lebih dulu.

> **Repo ini publik.** Nama dan password WiFi hanya boleh ada di `config_wifi.h`, yang tidak ikut ke GitHub.

## 4. Rakit langkah demi langkah

Upload firmware dulu (bagian 3), lalu pasang satu modul per langkah. **Cabut USB setiap kali memasang kabel**, colok lagi untuk mengecek hasilnya, dan lanjut hanya kalau langkah itu berhasil. Bagian yang pudar di gambar adalah langkah lain.

### Langkah 1: jalur daya (kabel 1 sampai 4)

![Langkah 1: jalur daya (kabel 1 sampai 4)](gambar/langkah-1-daya.svg)

- Jalur 5V dan 3,3V tidak boleh bersentuhan.
- Di sebagian breadboard, jalur pinggirnya terputus di tengah. Kalau modul di satu ujung tidak menyala, sambungkan kedua bagiannya dengan jumper.
- Daya cukup dari USB. Jangan memasang catu daya lain ke jalur yang sama.

**Berhasil kalau:** Serial Monitor menampilkan `[NILOGUARD] versi sementara` dan ESP32 tidak reset berulang.

### Langkah 2: OLED (kabel 5 sampai 8)

![Langkah 2: OLED (kabel 5 sampai 8)](gambar/langkah-2-oled.svg)

- VCC ke **3,3V**, bukan 5V.

**Berhasil kalau:** layar menampilkan `NILOGUARD`.

### Langkah 3: PIR (kabel 9 sampai 11)

![Langkah 3: PIR (kabel 9 sampai 11)](gambar/langkah-3-pir.svg)

- VCC ke **5V**. Label pin kadang tertutup kubah, yang bisa dilepas pelan-pelan.

**Berhasil kalau:** setelah 30 detik, layar berganti antara `PIR: ada gerakan` dan `PIR: tidak ada gerak`.

### Langkah 4: relay (kabel 12 sampai 15)

![Langkah 4: relay (kabel 12 sampai 15)](gambar/langkah-4-relay.svg)

- Biarkan NO, COM, dan NC kosong. Jangan sambungkan listrik 220V.
- Kalau ada jumper H/L, pilih L.

**Berhasil kalau:** setelah 30 detik tanpa gerakan relay berbunyi dan layar menampilkan `Zona OFF`, lalu kembali `Zona ON` saat ada gerakan.

### Langkah 5: LED (kabel 16 dan 17)

![Langkah 5: LED (kabel 16 dan 17)](gambar/langkah-5-led.svg)

- Jangan pakai resistor 33 Ω di sini, arusnya terlalu besar untuk pin ESP32.

**Berhasil kalau:** tekan tombol EN di ESP32, LED berkedip 3 kali lalu tetap menyala. LED mati saat layar menampilkan `Zona OFF` dan menyala lagi saat ada gerakan.

### Langkah 6: tombol (kabel 18 dan 19)

![Langkah 6: tombol (kabel 18 dan 19)](gambar/langkah-6-tombol.svg)

- Kaki A dan B boleh dibalik. Pada tombol 4 kaki, pakai dua kaki yang berseberangan diagonal.

**Berhasil kalau:** tekan singkat, Serial Monitor menampilkan `[IR] belum ada kode tersimpan`.

### Langkah 7: TSOP38238 (kabel 20 sampai 22)

![Langkah 7: TSOP38238 (kabel 20 sampai 22)](gambar/langkah-7-tsop.svg)

- Menurut datasheet TSOP38238, dari kiri dengan kubah menghadap kamu: OUT, GND, VS. Komponen pengganti bisa berbeda.
- Kalau remote tidak terbaca, tukar kabel 20 dan 22. Sketch [`../cek_tsop`](../cek_tsop/cek_tsop.ino) membantu memeriksa kabelnya.
- Saat belajar kode, pastikan layar remote AC menunjukkan ON supaya tekanan berikutnya mengirim kode OFF.

**Berhasil kalau:** tahan tombol 2 detik lalu lepas, arahkan remote AC dari jarak 10 sampai 30 cm, tekan tombol power. Layar menampilkan `Kode OFF tersimpan` dan LED berkedip 3 kali.

### Langkah 8: LED IR dan transistor (menyusul)

![Langkah 8: LED IR dan transistor (menyusul)](gambar/langkah-8-led-ir.svg)

Tanpa bagian ini, alur program tetap berjalan, tapi **AC asli tidak akan mati**.

- Kaki panjang LED IR ke resistor 33 Ω lalu jalur 5V, kaki pendek ke kolektor (C).
- Basis (B) ke resistor 1 kΩ lalu D14, emitor (E) ke GND.
- **Letak C, B, E di gambar bukan urutan kaki aslinya.** Dilihat dari sisi datar dengan kaki ke bawah, PN2222A umumnya E-B-C, sedangkan P2N2222A C-B-E. Cek datasheet sesuai tulisan di badannya.
- Jangan menyambungkan LED IR langsung ke D14, karena arusnya sekitar 100 mA.

**Berhasil kalau:** arahkan LED IR ke AC dan tekan tombol singkat, AC asli mati.

## 5. Uji alur lengkap

Status yang diharapkan saat ruangan kosong:

```text
PANTAU -> TENGGANG (30 detik) -> LEPAS ZONA -> CEK IR -> HEMAT
```

Perintah di Serial Monitor:

| Ketik | Fungsi |
| :-: | :--- |
| `a` | Menyalakan atau mematikan AC simulasi |
| `h` | Menghalangi atau membuka jalur IR simulasi. Saat terhalang, alur berakhir di `IR GAGAL` setelah dua kali kirim ulang |

LED biasa mati sejak `LEPAS ZONA` dan menyala lagi saat ada gerakan. Alurnya bisa diuji walau LED IR belum ada. Kalau kode OFF belum tersimpan, alur berakhir di `IR GAGAL`.

`HEMAT` di versi ini hanya membuktikan alur programnya benar. Matinya AC asli belum terverifikasi, karena daya tidak diukur.

## 6. Menghubungkan ke dashboard

1. Sambungkan laptop dan ESP32 ke WiFi 2,4 GHz yang sama.
2. Jalankan backend supaya bisa diakses dari jaringan:

   ```bash
   cd backend && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```

3. Cari IP laptop. Di macOS: `ipconfig getifaddr en0`. Di Windows: `ipconfig`.
4. Isi `LAPTOP_HOST` dengan nama laptop (macOS: `scutil --get LocalHostName`). ESP32 mencari IP laptop sendiri lewat nama ini. `BACKEND_URL` (`http://IP-LAPTOP:8000/api/device/sync`) hanya cadangan kalau namanya tidak ditemukan.

5. Buka `http://127.0.0.1:5173`, tab **Alat Real**. Alamat `BACKEND_URL` yang benar juga ditampilkan di sana selama ESP32 belum tersambung.

Tab **Alat Real** hanya menampilkan data dari ESP32, sedangkan **Simulasi 3D** dan tab lain hanya memakai simulasi web. Keduanya tidak saling memengaruhi. Data listrik di tab Alat Real diberi label "Angka simulasi" karena PZEM belum terpasang.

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

1. Pindahkan OUT TSOP dari `GPIO15` ke `GPIO13`, karena firmware versi lengkap memakai pin itu. Lepas LED di `GPIO18`.
2. Lepas PIR, lalu pasang LD2410C: OUT ke `GPIO27`, TX ke `GPIO25`, RX ke `GPIO26`, VCC ke 5V.
3. Pasang PZEM-004T lewat level shifter BSS138: TX ke `GPIO16`, RX ke `GPIO17`.
4. Upload `niloguard_esp32.ino`. Kode IR yang sudah dipelajari tetap tersimpan selama flash tidak dihapus.

Sisi 220V PZEM dan beban relay dikerjakan atau diawasi orang yang kompeten, dengan MCB mati. Jangan menyambungkan USB laptop saat 220V aktif.
