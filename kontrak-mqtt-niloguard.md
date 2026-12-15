# Kontrak MQTT NiloGuard AIoT — v1

Status: **disetujui 15 Desember 2026**. Sensor mengikuti proposal final: PZEM-004T v3.0 + CT 100 A dan radar HLK-LD2410.

Dokumen ini dipegang bersama oleh sisi board (firmware ESP32) dan sisi gateway (Python). Selama keduanya mengikuti kontrak ini, masing-masing bisa dikerjakan terpisah, dan gateway bisa diuji dengan node palsu sebelum board selesai.

Setiap keputusan diikuti **Alasan**. Bagian 8 merangkum apa saja yang menambah atau mengubah isi proposal.

---

## 1. Aturan umum

| Aturan | Nilai |
|---|---|
| Format payload | JSON UTF-8, angka dikirim sebagai angka (bukan string) |
| Versi skema | Setiap pesan membawa `"v": 1` |
| ID ruangan `<ruang>` | huruf kecil, tanpa spasi, contoh `lab01`. Sekaligus jadi ID node. |
| Waktu | `ts` dalam epoch milidetik. Bernilai `0` kalau jam ESP32 belum sinkron NTP. |
| Nilai gagal baca | `null`, bukan 0 |

**Alasan**
- JSON mudah dibaca saat debug (`mosquitto_sub -v`) dan langsung didukung ArduinoJson dan Python. Ukurannya sekitar 250 byte per detik, jadi tidak masalah untuk Wi-Fi.
- Field `v` membuat gateway bisa menolak atau menyesuaikan pesan kalau format berubah di tengah jalan. Ini penting karena firmware dan gateway dikerjakan orang yang berbeda.
- `null` untuk gagal baca membedakan "sensor error" dari "daya memang 0 W". Kalau dikirim 0, detektor kejadian akan mengira ada penurunan daya besar dan bisa menganggap aksi berhasil padahal sensornya rusak.

---

## 2. Daftar topik

| Topik | Pengirim → Penerima | QoS | Retain | Kapan |
|---|---|---|---|---|
| `niloguard/<ruang>/telemetri` | node → gateway | 1 | tidak | tiap 1 detik |
| `niloguard/<ruang>/perintah` | gateway → node | 1 | **tidak** | saat ada aksi |
| `niloguard/<ruang>/status` | node dan gateway | 1 | tidak | per perintah / peristiwa |
| `niloguard/<ruang>/node` | node (dan broker lewat Last Will) | 1 | **ya** | saat connect / putus |
| `niloguard/gateway/hb` | gateway → semua node | 0 | tidak | tiap 5 detik |
| `niloguard/<ruang>/ping` dan `.../pong` | gateway ↔ node | 0 | tidak | hanya saat uji latensi |

**Alasan**
- Tiga topik pertama persis sama dengan proposal (bagian 3.2), jadi tidak ada yang bertentangan dengan yang dibaca juri.
- `node` dan `gateway/hb` adalah nama untuk mekanisme yang sudah disebut proposal (Last Will dan detak gateway), tapi belum diberi nama topik.
- `perintah` **tidak boleh retain.** Kalau retain, node yang reboot akan langsung menerima perintah lama, misalnya "matikan AC", padahal ruangan mungkin sudah terisi lagi.
- `node` **harus retain**, supaya dasbor yang baru dibuka langsung tahu node sedang online atau offline tanpa menunggu.
- Telemetri QoS 1 karena Tabel 6 proposal menguji keandalan "operasi kontinu 24 jam dengan QoS 1". Duplikat yang mungkin muncul akibat QoS 1 disaring dengan `seq` (bagian 3).
- Heartbeat QoS 0 karena satu detak yang hilang tidak berarti apa-apa. Node baru bereaksi setelah 6 detak berturut-turut hilang.

---

## 3. Telemetri — `niloguard/<ruang>/telemetri`

```json
{
  "v": 1,
  "seq": 10452,
  "ts": 1765800000123,
  "pzem":  { "ok": true, "v": 221.4, "i": 3.412, "p": 702.5, "e": 15230, "pf": 0.93, "f": 50.0 },
  "radar": { "ok": true, "state": 2, "mov_cm": 0, "mov_en": 0, "sta_cm": 145, "sta_en": 62 },
  "relay": [true, true],
  "mode": "normal"
}
```

| Field | Arti | Satuan / nilai |
|---|---|---|
| `seq` | penghitung pesan, naik 1 tiap kirim, kembali ke 0 saat reboot | bilangan bulat |
| `pzem.v` / `i` / `p` | tegangan, arus, daya aktif | V (1 desimal), A (3 desimal), W (1 desimal) |
| `pzem.e` | energi kumulatif dari PZEM | Wh |
| `pzem.pf` / `f` | faktor daya, frekuensi | 0–1 (2 desimal), Hz |
| `radar.state` | status target LD2410 | 0 kosong, 1 bergerak, 2 diam, 3 bergerak dan diam |
| `radar.mov_cm` / `sta_cm` | jarak target bergerak / diam | cm |
| `radar.mov_en` / `sta_en` | energi sinyal gerak / diam | 0–100 |
| `relay` | `[ch1, ch2]`, `true` = beban **menyala** | logika beban, bukan logika koil |
| `mode` | `normal` atau `fallback` | |

**Alasan**
- **Daya reaktif Q tidak dikirim.** Gateway menghitungnya sendiri dengan Q = √((V·I)² − P²), sesuai proposal hlm. 5. Rumus cukup ada di satu tempat, jadi tidak ada risiko firmware dan gateway menghitung dengan cara berbeda.
- **`seq`** dipakai untuk dua hal: membuang pesan duplikat akibat QoS 1, dan menghitung **rasio pesan terkirim** pada uji keandalan (Tabel 6, target ≥ 99%) dengan cara menghitung celah pada urutan nomor.
- **Status radar dikirim mentah (0–3)**, bukan cuma ada atau tidak ada orang. Gateway yang menghitung waktu tunggu 10 menit, dan data mentah ini juga yang dipakai untuk membandingkan radar dengan PIR.
- **Jarak dan energi radar ikut dikirim** karena Tabel 6 menguji deteksi palsu dari kipas angin dan memakai hasilnya "untuk menyetel gerbang jarak". Tanpa data ini, tim tidak punya bahan untuk menyetelnya.
- **Status relay ikut dikirim** supaya gateway tahu kondisi sebenarnya setelah node reboot, tanpa harus mengira-ngira.
- **`relay: true` berarti beban menyala**, bukan koil aktif. Modul relay umumnya aktif-LOW, dan rangkaiannya bisa memakai NC atau NO. Gateway tidak perlu tahu detail itu.

---

## 4. Perintah — `niloguard/<ruang>/perintah`

Satu pesan berisi satu aksi. Gateway mengirim IR dan relay sebagai perintah terpisah.

```json
{ "v": 1, "id": "c0123", "try": 1, "cmd": "ir",       "code": "ac_off" }
{ "v": 1, "id": "c0124", "try": 1, "cmd": "relay",    "ch": 1, "on": false }
{ "v": 1, "id": "c0125", "try": 1, "cmd": "ir_learn", "code": "ac_off", "timeout_s": 15 }
```

| `cmd` | Arti |
|---|---|
| `ir` | kirim kode IR yang tersimpan dengan nama `code` |
| `relay` | set kanal `ch` (1 = zona lampu, GPIO 27; 2 = stop kontak non-esensial, GPIO 14) ke `on` |
| `ir_learn` | tunggu tombol remote ditekan, simpan kodenya dengan nama `code` di memori ESP32 (NVS) |

**Alasan**
- **Perintah relay berupa keadaan mutlak (`on: false`), bukan toggle.** Kalau pesan terkirim dua kali karena QoS 1 atau karena dikirim ulang, hasilnya tetap sama. Dengan toggle, pengiriman ganda akan menyalakan kembali beban yang baru dimatikan.
- **Kode IR AC juga keadaan mutlak.** Remote AC umumnya mengirim seluruh status (mode, suhu, mati/nyala) dalam satu sinyal, jadi mengirim "ac_off" dua kali tetap menghasilkan AC mati.
- **Satu pesan satu aksi** supaya hasilnya bisa dibedakan. Relay langsung berefek dalam 1–3 detik, sedangkan AC inverter butuh sampai 120 detik untuk berhenti. Kalau verifikasi gagal, gateway cukup mengulang perintah IR saja.
- **`id` dan `try`** dipakai untuk mencocokkan ack dan hasil verifikasi dengan perintahnya. `try` naik saat perintah diulang (maksimal 3 kali: kiriman pertama ditambah 2 kali ulang, sesuai proposal).
- **`ir_learn`** adalah wujud dari "kode direkam sekali saat instalasi" di proposal (hlm. 6). Lewat perintah ini, perekaman bisa dipicu dari dasbor tanpa perlu flash ulang firmware.

---

## 5. Status — `niloguard/<ruang>/status`

Topik ini berisi seluruh riwayat sebuah perintah: ack dari node, lalu hasil verifikasi dari gateway. Peristiwa mode cadangan dari node juga dikirim ke sini. Jenis pesan dibedakan dengan `type`.

```json
{ "v": 1, "type": "ack",      "id": "c0123", "try": 1, "ok": true, "err": null }
{ "v": 1, "type": "verif",    "id": "c0123", "try": 1, "expect_w": 750.0, "drop_w": 712.3, "ratio": 0.95, "result": "ok" }
{ "v": 1, "type": "fallback", "event": "enter", "reason": "no_hb" }
```

| `type` | Pengirim | Isi |
|---|---|---|
| `ack` | node | perintah sudah **dijalankan** (sinyal IR terkirim, relay berpindah), atau `ok: false` dengan `err` seperti `unknown_code` atau `bad_cmd` |
| `verif` | gateway | hasil cek daya: `result` bernilai `ok`, `retry`, atau `fail` |
| `fallback` | node | `event` bernilai `enter`, `action`, atau `exit`. `reason` bernilai `no_hb` atau `mqtt_down` |

**Alasan**
- **Ack berbeda dengan verifikasi.** Ack hanya membuktikan ESP32 sudah menembakkan IR, bukan bahwa AC benar-benar mati. Inilah kelemahan IR blaster open-loop yang mau ditunjukkan proposal. Dengan dua pesan terpisah, dasbor bisa menampilkan kasus "IR terkirim tetapi AC tidak mati", yang merupakan skenario demo "IR terhalang".
- **Semua dalam satu topik** supaya dasbor dan log cukup subscribe satu topik untuk melihat seluruh perjalanan perintah. Ini juga menjaga jumlah topik data tetap tiga, sama seperti di proposal.
- **Waktu ack:** node harus mengirim ack paling lambat 2 detik. Kalau dalam 5 detik ack belum datang, gateway menganggap percobaan itu gagal dan memakai satu jatah ulang. Dengan begini hanya ada satu mekanisme ulang, bukan dua mekanisme yang saling tumpang tindih.

---

## 6. Online/offline, heartbeat, dan mode cadangan

**Node** — `niloguard/<ruang>/node`, retain:
```json
{ "v": 1, "state": "online", "fw": "1.0.0", "ip": "192.168.43.21", "rssi": -55 }
```
Saat connect, node mendaftarkan **Last Will** ke topik yang sama dengan isi `{"v":1,"state":"offline"}` (QoS 1, retain). Kalau node hilang, broker yang akan mengirimkan pesan itu.

**Gateway** — `niloguard/gateway/hb`, tiap 5 detik:
```json
{ "n": 1234, "ts": 1765800000000 }
```

**Aturan mode cadangan di node:**
1. Node masuk mode cadangan kalau **heartbeat tidak datang selama 30 detik**, **atau** koneksi MQTT putus lebih dari 30 detik.
2. Dalam mode cadangan, kalau radar menyatakan kosong selama **30 menit**, node mengirim IR `ac_off` dan memutus kedua relay. Ini dilakukan **satu kali** per periode kosong.
3. Kalau orang terdeteksi kembali, relay zona lampu (ch1) dinyalakan lagi, sedangkan AC dibiarkan mati (sesuai Tabel 5).
4. Node keluar dari mode cadangan begitu heartbeat datang lagi, lalu mengirim `status` dengan `type: fallback` dan `event: exit`.

**Alasan**
- **Heartbeat tetap dibutuhkan walaupun sudah ada koneksi MQTT.** Broker bisa saja tetap hidup sementara program Python gateway crash. Dalam kondisi itu node masih terhubung ke broker, tetapi tidak ada yang mengambil keputusan.
- **Pemicu kedua (MQTT putus)** menangani kasus broker itu sendiri mati. Kasus ini persis skenario uji di Tabel 6: "Broker dimatikan saat ruangan kosong".
- **30 detik = 6 detak terlewat.** Cukup lama supaya satu gangguan Wi-Fi sesaat tidak memicu mode cadangan, dan masih jauh lebih pendek dari waktu tunggu 30 menit.
- **Node tidak bisa menjalankan NILM**, jadi di mode cadangan ia mematikan semua yang ada di jalurnya tanpa tahu alat mana yang sedang menyala. Ini aman karena IR dan relay bersifat mutlak, dan beban esensial tidak tersambung ke relay.

---

## 7. Broker, jaringan, dan sesi

| Aturan | Nilai |
|---|---|
| Broker | Mosquitto 2.x di laptop gateway, port 1883 |
| Login | `allow_anonymous false`, dengan user terpisah: `node-<ruang>` dan `gateway` |
| TLS | tidak dipakai |
| Wi-Fi | **hotspot sendiri** (HP atau router saku), **2,4 GHz** |
| Alamat broker | nama mDNS laptop (`<nama>.local`), dengan IP cadangan ditanam di firmware |
| Client ID | `ng-node-<ruang>`, `ng-gateway`, `ng-dash` — harus unik |
| Sesi | `clean session = true`, keepalive 15 detik |

**Alasan**
- **Login tanpa TLS.** Mosquitto 2.x secara bawaan menolak koneksi anonim dari luar localhost, jadi login tetap harus diatur. Username/password juga mencegah perangkat lain di jaringan yang sama mengirim perintah. TLS di ESP32 butuh memori dan pengaturan sertifikat, sementara jaringannya sudah tertutup. Ini dicatat sebagai keterbatasan.
- **Hotspot sendiri.** Wi-Fi tempat lomba belum tentu bisa dipakai. ESP32 tidak bisa melewati halaman login (captive portal), dan tidak bisa terhubung ke jaringan yang hanya 5 GHz. Di iPhone, nyalakan "Maximize Compatibility" supaya hotspot memakai 2,4 GHz.
- **mDNS dengan IP cadangan.** IP laptop di hotspot HP bisa berubah setiap kali tersambung ulang, sedangkan nama `.local` tetap. macOS sudah mendukung mDNS bawaan.
- **Client ID unik.** Dua klien dengan ID sama akan saling menendang dari broker terus-menerus. Bug ini sering terjadi dan sulit dilacak.
- **Clean session.** Perintah yang dikirim saat node offline tidak ditahan broker untuk dikirim belakangan. Perintah lama yang baru datang setelah ruangan terisi lagi jauh lebih berbahaya daripada perintah yang hilang. Perintah yang hilang akan tetap ketahuan, karena ack tidak datang lalu gateway mengulang atau mengirim peringatan.
- **Keepalive 15 detik.** Broker baru mengirim Last Will setelah sekitar 1,5 × keepalive, jadi node yang mati terdeteksi dalam sekitar 22 detik.

---

## 8. Yang menambah atau mengubah isi proposal

| # | Hal | Di proposal | Di draf ini | Dampak |
|---|---|---|---|---|
| 1 | Topik tambahan | 3 topik | 3 topik + `node`, `gateway/hb`, `ping`/`pong` | Hanya memberi nama pada mekanisme yang sudah disebut proposal |
| 2 | QoS telemetri | tidak disebut | QoS 1 | Mengikuti uji keandalan di Tabel 6 |
| 3 | Isi topik `status` | "hasil verifikasi" | hasil verifikasi + ack node + peristiwa mode cadangan | Lebih banyak isi, tujuan topik tetap |
| 4 | **Metode uji latensi** | stempel waktu node dan gateway | **ping/pong, latensi = waktu bolak-balik ÷ 2**. `ts` tetap dikirim. | **Perlu keputusanmu**, lihat di bawah |
| 5 | Ulang karena ack tidak datang | tidak disebut | memakai jatah ulang verifikasi yang sama (maks. 2 kali) | Tetap sesuai "diulang hingga dua kali" |

**Soal nomor 4.** Membandingkan stempel waktu node dan gateway mengharuskan jam ESP32 dan laptop sama persis. Lewat NTP, selisih jam bisa puluhan milidetik, dan NTP sama sekali tidak jalan kalau hotspot tidak punya internet. Ping/pong tidak butuh jam yang sinkron. Gateway mengirim `{"n":1,"t0":<waktu gateway>}` ke `ping`, node langsung memantulkannya ke `pong`, lalu latensi = (waktu terima − `t0`) ÷ 2. Kalau mau tetap persis seperti proposal, `ts` di telemetri sudah tersedia. Syaratnya ESP32 berhasil sinkron NTP.

---

## 9. Catatan untuk perakit board

Bagian ini bukan isi kontrak, tapi perlu diketahui sekarang karena board sedang dirakit.

- **PubSubClient:** panggil `client.setBufferSize(512)`. Ukuran bawaannya 256 byte, padahal pesan telemetri sekitar 250 byte ditambah header. Kalau tidak diubah, `publish()` gagal tanpa pesan error.
- **PZEM gagal baca:** library PZEM004Tv30 mengembalikan `NaN`. Cek dengan `isnan()` lalu kirim `null`, dan set `pzem.ok = false`.
- **Relay dan kontak NC (saran, proposal tidak mengatur):** sambungkan beban ke kontak **NC**. Dengan begitu, kalau ESP32 mati, hang, atau tidak dapat daya, lampu dan stop kontak tetap menyala. Sistem yang rusak sebaiknya tidak membuat ruangan gelap. Akibatnya, relay aktif berarti beban mati, dan inilah alasan kontrak memakai `on` (logika beban) bukan logika koil.
- **Kode IR** disimpan di NVS (`Preferences`) supaya tidak hilang saat reboot.

## 10. Di luar cakupan draf ini

- Update firmware lewat Wi-Fi (OTA)
- Penyetelan gerbang jarak LD2410 dari jarak jauh. Untuk sekarang disetel langsung lewat UART atau aplikasi bawaan modul.
- TLS dan ACL per topik di broker
