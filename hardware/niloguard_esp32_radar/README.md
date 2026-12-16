# NiloGuard full: satu kode untuk semua tahap

Ubah dua saklar di awal `niloguard_esp32_radar.ino` sesuai komponen yang sudah ada:

| Saklar | `0` | `1` |
| :--- | :--- | :--- |
| `PAKAI_RADAR` | Sensor PIR di D27 | Radar HLK-LD2410C |
| `PAKAI_PZEM` | Angka listrik simulasi | Meter PZEM-004T v3.0 |

> **Angka listrik di versi ini buatan.** Jangan dipakai sebagai hasil uji atau data pengukuran. OLED dan tab Alat Real selalu memberi label simulasi.

> **Gambar ini hanya untuk sisi 5V dan 3,3V.** Biarkan terminal COM, NO, dan NC relay kosong. Jangan menyambungkan listrik 220V ke rangkaian di breadboard.

## Mana IoT, mana AI

| Bagian | Jalan di | Tugasnya |
| :--- | :--- | :--- |
| IoT | ESP32 | Membaca PIR atau radar, menggerakkan relay dan LED, mengirim data lewat WiFi tiap 1 detik, menjalankan perintah dari dashboard |
| AI | Server web atau laptop (`backend/app/device_ai.py`) | Menebak alat yang menyala dari V, A, W, dan PF total saja, mengecek apakah AC benar mati, mendeteksi pemakaian tidak wajar |

Jawaban AI dikirim balik ke ESP32 dan menentukan langkah berikutnya: masuk `HEMAT` atau mengirim ulang kode OFF. Kalau server tidak menjawab, ESP32 memakai aturan ambang daya sendiri.

Selama `PAKAI_PZEM 0`, angka listrik dihitung ESP32 dari sakelar alat di dashboard. AI tidak menerima posisi sakelar itu. Model dilatih dan diuji dengan data sintetis, jadi skornya belum menggambarkan akurasi di ruangan asli.

## 1. Rangkaian

![Rangkaian NiloGuard dengan radar LD2410C](gambar/rangkaian-full-radar.svg)

Masih memakai PIR? Set `PAKAI_RADAR 0` dan ikuti [gambar versi PIR](gambar/rangkaian-full-pir.svg). Nomor kabelnya berbeda dari tabel di bawah.

Titik bulat berarti tersambung ke jalur itu. Posisi pin mengikuti ESP32 DevKit V1 30 pin dengan USB di bawah. Urutan pin modul bisa berbeda, jadi ikuti label di modul.

| No | Dari | Ke |
| :-: | :--- | :--- |
| 1 | ESP32 VIN | Jalur 5V |
| 2 | ESP32 GND kiri | Jalur GND kiri |
| 3 | ESP32 3V3 | Jalur 3,3V |
| 4 | ESP32 GND kanan | Jalur GND kanan |
| 5 | OLED SCL | D22 |
| 6 | OLED VCC | Jalur 3,3V |
| 7 | OLED GND | Jalur GND kanan |
| 8 | OLED SDA | D21 |
| 9 | Radar TX | D25 |
| 10 | Radar RX | D26 |
| 11 | Radar OUT | D27 |
| 12 | Radar GND | Jalur GND kiri |
| 13 | Radar VCC | Jalur 5V |
| 14 | Relay VCC | Jalur 5V |
| 15 | Relay GND | Jalur GND kiri |
| 16 | Relay IN1 | D32 |
| 17 | Relay IN2 (kalau 2 kanal) | D33 |
| 18 | LED lampu kaki panjang, lewat resistor 1 kΩ | D18 |
| 19 | LED lampu kaki pendek | Jalur GND kanan |
| 20 | Tombol kaki A | D4 |
| 21 | Tombol kaki B | Jalur GND kanan |
| 22 | TSOP38238 OUT | D15 |
| 23 | TSOP38238 GND | Jalur GND kanan |
| 24 | TSOP38238 VS | Jalur 3,3V |
| 25 | LED kipas/AC kaki panjang, lewat resistor 1 kΩ | D19 |
| 26 | LED kipas/AC kaki pendek | Jalur GND kanan |
| 27 | Menyusul: 2N2222A basis (B), lewat resistor 1 kΩ | D14 |
| 28 | Menyusul: 2N2222A emitor (E) | Jalur GND kiri |
| 29 | Menyusul: 2N2222A kolektor (C) | LED IR kaki pendek |
| 30 | Menyusul: LED IR kaki panjang, lewat resistor 33 Ω 1/2 W | Jalur 5V |

- **Radar:** TX radar masuk ke D25 dan RX radar ke D26. Kalau terbalik, OLED menampilkan `Radar: PUTUS`.
- **Transistor:** letak C, B, E di gambar bukan urutan kaki aslinya. PN2222A umumnya E-B-C, sedangkan P2N2222A C-B-E (sisi datar menghadap kamu, kaki ke bawah). Cek datasheet sesuai tulisan di badannya.
- **LED IR:** jangan disambung langsung ke D14, arusnya sekitar 100 mA.
- **LED lampu (D18):** mengikuti sakelar Lampu LED di dashboard. Mati juga saat sistem mematikan zona.
- **LED kipas/AC (D19):** pengganti beban yang dikendalikan IR selama LED IR dan PZEM belum ada. Mengikuti sakelar AC Split di dashboard, dan mati 2 detik setelah perintah OFF dikirim.
- **LED IR dan transistor (27 sampai 30):** tidak digambar karena komponennya menyusul.

## 2. Upload

1. Pasang library: ld2410 (ncmreynolds) 0.2.2 (kalau memakai radar), IRremoteESP8266 2.9.0, ArduinoJson 7, Adafruit SSD1306.
2. Salin `config_wifi.example.h` menjadi `config_wifi.h`, lalu isi nama WiFi, password, nama laptop, dan `DEVICE_KEY`. File ini tidak ikut ke GitHub.
3. Buka `niloguard_esp32_radar.ino`, pilih **ESP32 Dev Module**, lalu upload. Serial Monitor 115200.

### Ke mana data dikirim

1. Ke web di internet (`CLOUD_URL`) lewat HTTPS. OLED menampilkan `Web ok`.
2. Kalau dua kali gagal, pindah ke backend di laptop. OLED menampilkan `Laptop ok`.
3. Web dicoba lagi tiap 10 detik, lalu dipakai lagi begitu internet pulih.

`Server --` berarti keduanya tidak menjawab. Sensor, relay, dan LED tetap bekerja dengan aturan lokal. `[SYNC] web gagal, kode 401` di Serial Monitor berarti `DEVICE_KEY` tidak sama dengan yang di server.

## 3. Uji

| Uji | Berhasil kalau |
| :--- | :--- |
| Radar | Serial menampilkan `[RADAR] LD2410C menjawab`. OLED berganti antara `gerak`, `diam`, dan `kosong` beserta jaraknya. Khusus `PAKAI_RADAR 1` |
| Batas jarak | Serial menampilkan `[RADAR] batas jarak 50 cm`. Mundur lebih dari 1 m, OLED berubah menjadi `kosong`. Khusus radar |
| Duduk diam | Duduk tenang di depan radar lebih dari 30 detik dalam jarak 50 cm, lampu tetap menyala. Khusus radar |
| Belajar IR | Tahan tombol 2 detik lalu lepas, tekan OFF di remote AC, muncul `Kode OFF tersimpan` |
| Ruangan kosong | 10 detik setelah terbaca kosong: LED lampu mati, lalu beberapa detik kemudian LED kipas/AC mati dan status menjadi `HEMAT` |
| Sakelar di dashboard | Buka tab Alat Real, matikan Kulkas Lab. Daya total turun sekitar 115 W dan AI menebak kulkas mati. Sakelar Lampu LED dan AC Split ikut mengubah LED di D18 dan D19 |
| AC boros | Tekan `Uji: buat AC jadi boros` di dashboard, AI menampilkan pemakaian tidak wajar |
| Tanpa laptop | Matikan backend lalu ulangi ruangan kosong. Alat tetap sampai `HEMAT` memakai aturan lokal |
| Perintah gagal | Ketik `h` di Serial Monitor lalu ulangi. LED kipas/AC tetap menyala, kode dikirim ulang 2 kali, status menjadi `IR GAGAL` |
| Kirim IR (setelah LED IR ada) | Arahkan LED IR ke AC, tekan tombol singkat, AC asli mati |

### Mengatur jarak radar

Angka jarak hanya perkiraan. Radar membagi ruang per 0,75 m dan angkanya bisa melompat puluhan cm. Yang dipakai sistem adalah ada atau tidaknya orang, bukan angka jaraknya.

Bawaan pabrik radar menjangkau sekitar 5 sampai 6 m, jadi penonton ikut terbaca. Kode ini membatasinya ke 50 cm. Ketik angka di Serial Monitor untuk mengubahnya, setelannya tersimpan:

| Ketik | Jarak |
| :-: | :--- |
| `0` | 50 cm (bawaan) |
| `1` | 75 cm |
| `2` | 1,5 m |
| `3` | 2,25 m |
| `4` | 3 m |
| `6` | 4,5 m |
| `8` | 6 m |

### Kalibrasi kalau selalu terbaca ada gerakan

Penyebab paling sering: orang yang memegang laptop masih di dalam jangkauan, karena radar membaca sampai 60 derajat ke samping. Jauhkan alat dulu, lalu:

1. Letakkan alat di posisi demo. Rapikan kabel supaya tidak bergoyang.
2. Ketik `k` di Serial Monitor, lalu menjauh lebih dari 3 m dalam 10 detik.
3. Tunggu sekitar 20 detik sampai OLED menampilkan `Selesai`.

Ulangi setiap pindah lokasi. Ketik `f` untuk kembali ke kepekaan bawaan.

Arahkan radar ke area duduk. Jangan ke kipas, kisi AC yang berayun, atau tirai, karena ikut terbaca sebagai gerakan.

`HEMAT` di versi ini belum membuktikan AC asli mati, karena penurunan dayanya masih simulasi.

## 4. Setelah PZEM datang

AI di laptop berhenti dipakai saat `PAKAI_PZEM 1`, karena modelnya harus dilatih ulang dengan beban asli. ESP32 memakai aturan lokal sampai itu selesai.

1. Pasang lewat level shifter BSS138: TX PZEM ke D16, RX PZEM ke D17, 5V dan GND ke jalurnya. Sisi 220V dan pemasangan CT mengikuti [`../BOM_dan_Spesifikasi.md`](../BOM_dan_Spesifikasi.md), dikerjakan atau diawasi orang yang kompeten.
2. Pasang library PZEM004Tv30 1.2.1.
3. Ubah `#define PAKAI_PZEM 0` menjadi `1`, lalu upload. Cabut 220V sebelum menyambungkan USB.
4. Sesuaikan `IDLE_W` dan `AC_DROP_W` dengan beban asli. Kipas angin hanya puluhan watt, jadi `AC_DROP_W` 300 W pasti gagal. Sesuaikan juga `GRACE_MS` untuk pemakaian sebenarnya.
5. LED kipas/AC di D19 tidak dipakai lagi, karena yang diukur adalah beban asli.
