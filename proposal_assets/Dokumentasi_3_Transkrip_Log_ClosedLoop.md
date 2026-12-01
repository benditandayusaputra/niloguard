# Dokumentasi 3 — Transkrip Log Verifikasi Closed-Loop NiloGuard AIoT

Data log di bawah dieksekusi langsung dari mesin fisika 50Hz & pengendali *closed-loop* (`NiloGuardSimulation`) untuk dilampirkan bersama tangkapan layar dasbor 3D (`http://127.0.0.1:5173`) dan grafik [Dokumentasi_3_Timing_Verifikasi_ClosedLoop.png](Dokumentasi_3_Timing_Verifikasi_ClosedLoop.png).

---

## Skenario A: Ruang Kosong Normal (Jalur IR Terbuka · Kulkas Esensial Terlindungi)

| Waktu (s) | Daya Panel (W) | State FSM | Modul | Pesan Log Verifikasi |
| --: | --: | :--- | :--- | :--- |
| 2.00 | 1507.5 | `GRACE_COUNTDOWN` | `MMWAVE` | Occupancy state -> Room Vacant (Starting Grace Countdown) |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `RELAY` | Relay Zone 1 (Lighting) OPENED — vacant room lighting shed. |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `RELAY` | Relay Zone 2 (Utility/Socket) OPENED — non-essential loads shed. Kulkas (Essential) PROTECTED. |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `IR_LOOP` | IR Blaster sent AC_OFF (attempt 1). Verifying ΔP via NILM... |
| 6.00 | 115.9 | `VERIFIED_SAVED` | `IR_LOOP` | CLOSED-LOOP VERIFIED: NILM confirmed ΔP = -1399W after IR AC_OFF. Essential loads intact. |

---

## Skenario B: Sinyal IR Terhalang (NILM Mendeteksi AC Tetap ON → Retry 2× → Eskalasi)

| Waktu (s) | Daya Panel (W) | State FSM | Modul | Pesan Log Verifikasi |
| --: | --: | :--- | :--- | :--- |
| 2.00 | 1507.5 | `GRACE_COUNTDOWN` | `MMWAVE` | Occupancy state -> Room Vacant (Starting Grace Countdown) |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `RELAY` | Relay Zone 1 (Lighting) OPENED — vacant room lighting shed. |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `RELAY` | Relay Zone 2 (Utility/Socket) OPENED — non-essential loads shed. Kulkas (Essential) PROTECTED. |
| 5.75 | 1515.1 | `VERIFYING_IR_DROP` | `IR_LOOP` | IR Blaster sent AC_OFF (attempt 1) [Line-of-sight obstructed]. Monitoring ΔP... |
| 8.50 | 852.9 | `IR_RETRY` | `IR_LOOP` | NILM VERIFICATION FAILED (ΔP = +662W). AC still ON — executing Retry 1/2... |
| 8.50 | 852.9 | `IR_RETRY` | `IR_LOOP` | IR Blaster sent AC_OFF (attempt 2) [Line-of-sight obstructed]. Monitoring ΔP... |
| 11.25 | 879.3 | `IR_RETRY` | `IR_LOOP` | NILM VERIFICATION FAILED (ΔP = -26W). AC still ON — executing Retry 2/2... |
| 11.25 | 879.3 | `IR_RETRY` | `IR_LOOP` | IR Blaster sent AC_OFF (attempt 3) [Line-of-sight obstructed]. Monitoring ΔP... |
| 14.00 | 860.2 | `ESCALATED_BLOCKED` | `IR_LOOP` | IR AC_OFF failed after 2 retries (Obstruction detected via NILM). Escalated alert sent to operator! |

---

## Panduan Singkat Mengambil Tangkapan Layar Dasbor Web (Melengkapi Dokumentasi 3)
1. Buka **`http://127.0.0.1:5173`** di browser (gunakan mode *Daylight* terang agar bersih saat dicetak pada proposal).
2. Klik skenario **`Ruang Kosong`** (atau **`IR Terhalang`**) di bar bawah, tunggu hingga status hijau/merah muncul di bar atas.
3. Klik **`Riwayat aksi sistem`** di pojok kanan bawah panel kontrol agar log verifikasi terlihat, lalu ambil tangkapan layar (`Cmd + Shift + 4`).
