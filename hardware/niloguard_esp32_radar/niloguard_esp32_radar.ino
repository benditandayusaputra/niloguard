/*
 * NiloGuard AIoT: firmware full node ESP32
 *
 * Satu kode untuk semua tahap. Ubah dua saklar di bawah sesuai komponen yang ada:
 *   PAKAI_RADAR 0 : sensor PIR di GPIO27       1 : radar HLK-LD2410C
 *   PAKAI_PZEM  0 : angka listrik SIMULASI     1 : meter PZEM-004T v3.0 asli
 *
 * Dua LED biasa dipakai sebagai contoh beban:
 *   GPIO18 = lampu ruangan, ikut relay
 *   GPIO19 = kipas / AC, mati setelah perintah OFF dikirim. Hanya saat PAKAI_PZEM 0.
 * LED IR di GPIO14 boleh menyusul, alur program tetap berjalan tanpa itu.
 *
 * Pembagian tugas:
 *   IoT (ESP32)  : baca sensor orang, baca meter, kendalikan relay / LED / IR
 *   AI (laptop)  : mengenali alat dari daya total, mengecek apakah AC benar mati
 * ESP32 memakai jawaban AI. Kalau laptop tidak menjawab, ESP32 memakai aturan lokal.
 *
 * Data dikirim ke web di internet (CLOUD_URL). Kalau internet putus, otomatis pindah ke
 * backend di laptop, lalu kembali ke web saat internet pulih.
 *
 * Setelan WiFi ada di tab config_wifi.h. Rangkaian ada di README.md.
 * build_opt.h mematikan pengenal merek remote yang tidak dipakai, supaya kode muat di flash.
 *
 * Board   : ESP32 DevKit V1 (ESP32-WROOM-32)
 * Library : ld2410 0.2.2 (ncmreynolds), IRremoteESP8266, Adafruit SSD1306,
 *           Adafruit GFX Library, ArduinoJson 7, dan PZEM004Tv30 (kalau dipakai)
 *
 * Cara kerja:
 *   Sensor mendeteksi orang (radar juga yang duduk diam). Kalau ruangan kosong lebih
 *   lama dari GRACE_MS, relay mematikan zona lampu dan utilitas. Kalau AC masih
 *   menyala, ESP32 mengirim kode IR "AC OFF", lalu AI mengecek apakah AC benar mati.
 *   Gagal setelah IR_MAX_RETRY kali kirim ulang, status menjadi IR GAGAL.
 *
 * Tombol (GPIO4):
 *   tekan singkat      : kirim kode IR OFF yang tersimpan
 *   tahan >= 2 detik   : belajar IR, arahkan remote AC ke TSOP lalu tekan OFF
 *
 * Perintah Serial Monitor (115200):
 *   0 sampai 8 : batas jarak radar, 0 = 50 cm, 1 = 75 cm, 2 = 1,5 m, dan seterusnya (PAKAI_RADAR 1)
 *   k          : kalibrasi radar, tinggalkan ruangan selama 30 detik (PAKAI_RADAR 1)
 *   f          : kembalikan kepekaan radar ke bawaan (PAKAI_RADAR 1)
 *   a          : nyalakan / matikan kipas/AC simulasi, LED GPIO19 (PAKAI_PZEM 0)
 *   h          : halangi / buka jalur IR simulasi (PAKAI_PZEM 0)
 */

#define PAKAI_RADAR 1  // 0 = sensor PIR, 1 = radar HLK-LD2410C
#define PAKAI_PZEM  0  // 0 = angka listrik simulasi, 1 = PZEM-004T asli

#include <Arduino.h>
#include <algorithm>
#include <WiFi.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <IRremoteESP8266.h>
#include <IRrecv.h>
#include <IRsend.h>
#include <IRutils.h>
#include <ArduinoJson.h>
#if PAKAI_RADAR
#include <ld2410.h>
#endif
#if PAKAI_PZEM
#include <PZEM004Tv30.h>
#endif

#if __has_include("config_wifi.h")
#include "config_wifi.h"
#else
#error "Salin config_wifi.example.h menjadi config_wifi.h, lalu isi nama dan password WiFi"
#endif

// ---------- Pin ----------
constexpr uint8_t PIN_PZEM_RX   = 16;  // dari TX PZEM lewat level shifter
constexpr uint8_t PIN_PZEM_TX   = 17;  // ke RX PZEM lewat level shifter
constexpr uint8_t PIN_RADAR_RX  = 25;  // dari TX LD2410C
constexpr uint8_t PIN_RADAR_TX  = 26;  // ke RX LD2410C
constexpr uint8_t PIN_PRESENCE  = 27;  // OUT PIR atau OUT LD2410C, HIGH = ada orang
constexpr uint8_t PIN_IR_TX     = 14;  // basis 2N2222A lewat 1 kOhm
constexpr uint8_t PIN_IR_RX     = 15;  // OUT TSOP38238
constexpr uint8_t PIN_LED       = 18;  // LED biasa lewat 1 kOhm, contoh lampu ruangan
constexpr uint8_t PIN_LED_AC    = 19;  // LED biasa lewat 1 kOhm, contoh kipas / AC
constexpr uint8_t PIN_RELAY_Z1  = 32;  // IN1 relay, zona lampu
constexpr uint8_t PIN_RELAY_Z2  = 33;  // IN2 relay, zona utilitas
constexpr uint8_t PIN_BUTTON    = 4;   // tombol ke GND
constexpr uint8_t PIN_SDA       = 21;
constexpr uint8_t PIN_SCL       = 22;

// ---------- Parameter kontrol ----------
constexpr uint32_t GRACE_MS       = 10000;   // 10 detik untuk demo. Pemakaian asli: 10UL * 60UL * 1000UL
constexpr float    IDLE_W         = 180.0f;  // beban esensial + standby
constexpr float    AC_DROP_W      = 300.0f;  // penurunan daya yang dianggap "AC sudah mati"
constexpr uint32_t SHED_SETTLE_MS = 2000;    // tunggu daya stabil setelah relay bekerja
constexpr uint32_t IR_VERIFY_MS   = 8000;    // waktu bagi AC untuk mematikan kompresor
constexpr uint8_t  IR_MAX_RETRY   = 2;
constexpr uint32_t RADAR_LOST_MS  = 3000;    // radar diam selama ini = dianggap putus
constexpr uint8_t  RADAR_RANGE    = 0;       // batas jarak awal. 0 = 50 cm, 1 = 75 cm, 2 = 1,5 m, dst
constexpr uint16_t RADAR_NEAR_CM  = 50;      // dipakai saat batas jarak 0, target lebih jauh diabaikan
constexpr uint16_t RADAR_HOLD_S   = 1;       // jeda di dalam radar sebelum melaporkan kosong
constexpr uint32_t PRESENCE_HOLD_MS = 2000;  // angka jarak suka melompat, jadi tunggu sebentar sebelum dianggap pergi
constexpr uint32_t PIR_WARMUP_MS  = 30000;   // PIR belum stabil selama ini setelah dinyalakan
constexpr uint32_t POLL_MS        = 200;
constexpr uint32_t SYNC_MS        = 1000;
constexpr uint32_t SYNC_RETRY_MS  = 5000;    // jeda kalau backend di laptop tidak menjawab
constexpr uint32_t CLOUD_RETRY_MS = 10000;   // jeda sebelum mencoba web lagi setelah gagal
constexpr uint32_t AI_STALE_MS    = 4000;    // jawaban AI lebih lama dari ini tidak dipakai
constexpr uint16_t IR_BUF_LEN     = 1024;    // cukup untuk frame remote AC terpanjang

// ---------- Perangkat ----------
#if PAKAI_RADAR
ld2410 radar;
#endif
IRsend irsend(PIN_IR_TX);
IRrecv irrecv(PIN_IR_RX, IR_BUF_LEN, 50, true);
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
Preferences prefs;
#if PAKAI_PZEM
PZEM004Tv30 pzem(Serial2, PIN_PZEM_RX, PIN_PZEM_TX);
#endif

enum class State : uint8_t { Monitor, Grace, ShedSettle, IrVerify, Saved, IrFailed };

struct Reading {
  float v, i, p, pf, hz, kwh;
  bool ok;
};

// Satu beban di meter virtual (hanya dipakai saat PAKAI_PZEM 0).
struct Load {
  const char *key;
  float watts;
  float pf;
  int8_t sign;  // +1 induktif, -1 kapasitif
  bool zone;    // ikut diputus relay
  bool on;      // posisi sakelarnya
};

struct Presence {
  bool sensorOk;        // radar tersambung, atau PIR selesai pemanasan
  bool present;         // dipakai untuk kontrol, aman bawaan = ada orang
  bool moving;
  uint16_t distanceCm;  // 0 kalau tidak ada orang
};

// Kotak surat antara loop kontrol dan pengiriman data.
struct Mail {
  String body;
  uint32_t at = 0;  // waktu pembacaan meter
  bool ready = false;
};

// Jawaban AI atas pembacaan meter pada waktu readAt.
struct AiReply {
  bool valid;
  bool acOn;
  bool anomaly;
  uint8_t conf;   // persen
  uint32_t readAt;
};

enum class Ac : uint8_t { Unknown, On, Off };

enum class Via : uint8_t { None, Cloud, Laptop };

volatile Via netVia  = Via::None;  // tujuan kiriman terakhir yang berhasil
State    state       = State::Monitor;
AiReply  ai          = {};
uint32_t lastCmd     = 0;
const char *decidedBy = "lokal";
bool     zonesOn     = true;
bool     oledOk      = false;
uint32_t vacantSince = 0;
uint32_t stateSince  = 0;
uint32_t irSentAt    = 0;
uint32_t lastRadarRx = 0;
uint8_t  radarRange  = RADAR_RANGE;  // diganti nilai tersimpan saat menyala
float    pBeforeIr   = 0;
uint8_t  irRetry     = 0;
uint16_t irOff[IR_BUF_LEN];
uint16_t irOffLen    = 0;

const char *stateLabel(State s) {
  switch (s) {
    case State::Monitor:    return "PANTAU";
    case State::Grace:      return "TENGGANG";
    case State::ShedSettle: return "LEPAS ZONA";
    case State::IrVerify:   return "CEK IR";
    case State::Saved:      return "HEMAT";
    case State::IrFailed:   return "IR GAGAL";
  }
  return "?";
}

void enter(State s) {
  state = s;
  stateSince = millis();
  Serial.printf("[FSM] -> %s\n", stateLabel(s));
}

// ---------- Meter energi ----------
void updateLeds();

#if PAKAI_PZEM

void meterOnIrSent() {}
void meterOnReturn() {}
void handleSimKey(char) {}
void addLoadState(JsonDocument &) {}
bool takeIrRetry() { return false; }
void applyCommand(const char *, bool) {}
bool lampActive() { return zonesOn; }
bool acActive() { return false; }

Reading readMeter(uint32_t) {
  Reading r;
  r.v   = pzem.voltage();
  r.i   = pzem.current();
  r.p   = pzem.power();
  r.pf  = pzem.pf();
  r.hz  = pzem.frequency();
  r.kwh = pzem.energy();
  r.ok  = !isnan(r.v) && !isnan(r.p);
  return r;
}

#else

// Meter virtual: semua angka di blok ini buatan, pengganti PZEM sampai alatnya ada.
// Keluarannya meniru PZEM (V, I, P, PF), jadi AI tidak tahu alat mana yang menyala.
// Daya dan PF harus sama dengan build_default_appliances() di backend/app/physics.py.
Load loads[] = {
  {"ac_split",    750.0f, 0.880f, +1, false, true},   // diwakili LED GPIO19
  {"fridge",      115.0f, 0.720f, +1, false, true},   // beban esensial
  {"led_lights",   72.0f, 0.910f, -1, true,  true},   // diwakili LED GPIO18
  {"workstation", 185.0f, 0.680f, -1, true,  true},
  {"dispenser",   350.0f, 0.996f, +1, true,  false},
  {"exhaust_fan",  55.0f, 0.830f, +1, true,  false},
};
Load &acLoad   = loads[0];
Load &lampLoad = loads[2];

constexpr float    NODE_W          = 2.5f;  // daya node itu sendiri
constexpr uint32_t SIM_AC_DELAY_MS = 2000;  // jeda AC mati setelah kode IR dikirim

bool     simAcFault   = false;  // AC boros: daya naik 28%, faktor daya turun
bool     simIrBlocked = false;
bool     irRetryAsked = false;  // jalur IR baru dibuka, coba kirim OFF sekali lagi

void setIrBlocked(bool blocked) {
  if (simIrBlocked && !blocked) irRetryAsked = true;
  simIrBlocked = blocked;
  Serial.printf("[SIM] jalur IR %s\n", blocked ? "terhalang" : "bebas");
}

bool     simAcOffDue  = false;
uint32_t simAcOffAt   = 0;

bool loadActive(const Load &l) { return l.on && (!l.zone || zonesOn); }
bool lampActive() { return loadActive(lampLoad); }
bool acActive() { return loadActive(acLoad); }

void setAc(bool on) {
  simAcOffDue = false;
  acLoad.on = on;
  updateLeds();
  Serial.printf("[SIM] kipas/AC %s\n", on ? "nyala" : "mati");
}

void meterOnIrSent() {
  if (simIrBlocked || !acLoad.on) return;
  simAcOffDue = true;
  simAcOffAt = millis() + SIM_AC_DELAY_MS;
}

// Contoh: orang yang datang menyalakan AC lagi.
void meterOnReturn() {
  if (acLoad.on) simAcOffDue = false;
  else setAc(true);
}

// Perintah dari dashboard.
bool takeIrRetry() {
  bool asked = irRetryAsked;
  irRetryAsked = false;
  return asked;
}

void applyCommand(const char *key, bool on) {
  Serial.printf("[WEB] %s -> %s\n", key, on ? "ON" : "OFF");
  if (strcmp(key, "ac_fault") == 0) {
    simAcFault = on;
    return;
  }
  if (strcmp(key, "ir_block") == 0) {
    setIrBlocked(on);
    return;
  }
  if (strcmp(key, acLoad.key) == 0) {
    setAc(on);
    return;
  }
  for (Load &l : loads) {
    if (strcmp(key, l.key) == 0) l.on = on;
  }
  updateLeds();
}

void addLoadState(JsonDocument &doc) {
  doc["ac_on"] = acActive();
  doc["ac_fault"] = simAcFault;
  doc["ir_block"] = simIrBlocked;
  for (const Load &l : loads) doc["loads"][l.key] = loadActive(l);
}

void handleSimKey(char c) {
  if (c == 'a') {
    setAc(!acLoad.on);
  } else if (c == 'h') {
    setIrBlocked(!simIrBlocked);
  }
}

Reading readMeter(uint32_t now) {
  static uint32_t lastAt = 0;
  static float kwh = 0;

  if (simAcOffDue && (int32_t)(now - simAcOffAt) >= 0) setAc(false);

  float p = NODE_W;
  float q = 0;
  for (const Load &l : loads) {
    if (!loadActive(l)) continue;
    bool fault = simAcFault && &l == &acLoad;
    float watts = l.watts * (fault ? 1.28f : 1.0f) * (1.0f + random(-10, 11) / 1000.0f);
    float pf = fault ? l.pf - 0.11f : l.pf;
    p += watts;
    q += l.sign * watts * tanf(acosf(pf));
  }

  Reading r;
  r.v  = 220.0f + random(-15, 16) / 10.0f;
  r.p  = roundf(p * 10.0f) / 10.0f;                             // resolusi PZEM 0,1 W
  r.i  = roundf(sqrtf(p * p + q * q) / r.v * 1000.0f) / 1000.0f;  // resolusi PZEM 1 mA
  r.pf = r.i > 0 ? fminf(r.p / (r.v * r.i), 1.0f) : 1.0f;
  r.hz = 50.0f;
  if (lastAt != 0) kwh += p * (now - lastAt) / 3.6e9f;
  lastAt = now;
  r.kwh = kwh;
  r.ok = true;
  return r;
}

#endif

// ---------- Relay, LED, dan layar ----------

// Relay aktif-LOW dan beban dipasang di kontak NC:
// relay lepas (pin HIGH) = beban menyala, jadi kalau ESP32 mati lampu tetap hidup.
void setZones(bool on) {
  zonesOn = on;
  digitalWrite(PIN_RELAY_Z1, on ? HIGH : LOW);
  digitalWrite(PIN_RELAY_Z2, on ? HIGH : LOW);
  updateLeds();
}

void updateLeds() {
  digitalWrite(PIN_LED, lampActive() ? HIGH : LOW);
  digitalWrite(PIN_LED_AC, acActive() ? HIGH : LOW);
}

void blinkLed(uint8_t times) {
  for (uint8_t i = 0; i < times; i++) {
    digitalWrite(PIN_LED, LOW);
    digitalWrite(PIN_LED_AC, LOW);
    delay(150);
    digitalWrite(PIN_LED, HIGH);
    digitalWrite(PIN_LED_AC, HIGH);
    delay(150);
  }
  updateLeds();
}

void showMessage(const char *l1, const char *l2, const char *l3) {
  Serial.printf("[INFO] %s | %s | %s\n", l1, l2, l3);
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);  oled.print(l1);
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);
  oled.setCursor(0, 20); oled.print(l2);
  oled.setCursor(0, 34); oled.print(l3);
  oled.display();
}

// ---------- Inframerah ----------
bool sendIrOff() {
  if (irOffLen == 0) return false;
  irsend.sendRaw(irOff, irOffLen, 38);
  irSentAt = millis();
  meterOnIrSent();
  Serial.printf("[IR] kirim OFF (%u durasi)\n", irOffLen);
  return true;
}

void fireIr(float pNow) {
  irRetry = 0;
  pBeforeIr = pNow;
  if (!sendIrOff()) {
    Serial.println("[IR] kode OFF belum dipelajari, tahan tombol 2 detik");
    enter(State::IrFailed);
    return;
  }
  enter(State::IrVerify);
}

void learnIr() {
  showMessage("BELAJAR IR", "Arahkan remote AC", "ke sensor, tekan OFF");
  irrecv.enableIRIn();
  decode_results res;
  bool saved = false;
  uint32_t start = millis();
  while (!saved && millis() - start < 15000) {
    if (irrecv.decode(&res)) {
      uint16_t len = getCorrectedRawLength(&res);
      if (!res.overflow && len >= 20 && len <= IR_BUF_LEN) {
        uint16_t *raw = resultToRawArray(&res);
        memcpy(irOff, raw, len * sizeof(uint16_t));
        delete[] raw;
        irOffLen = len;
        prefs.putBytes("off", irOff, len * sizeof(uint16_t));
        saved = true;
      }
      irrecv.resume();
    }
    delay(10);
  }
  irrecv.disableIRIn();
  if (saved) {
    char buf[24];
    snprintf(buf, sizeof(buf), "%u durasi", irOffLen);
    showMessage("BELAJAR IR", "Kode OFF tersimpan", buf);
    blinkLed(3);
  } else {
    showMessage("BELAJAR IR", "Gagal / waktu habis", "Coba lebih dekat");
  }
  delay(1500);
  lastRadarRx = millis();  // radar tidak dibaca selama belajar, bukan berarti putus
}

void handleButton(uint32_t now) {
  static bool wasDown = false;
  static uint32_t downAt = 0;
  bool down = digitalRead(PIN_BUTTON) == LOW;
  if (down && !wasDown) downAt = now;
  if (!down && wasDown) {
    uint32_t held = now - downAt;
    if (held >= 2000) learnIr();
    else if (held >= 50 && !sendIrOff()) Serial.println("[IR] belum ada kode tersimpan");
  }
  wasDown = down;
}

// ---------- Sensor orang ----------
#if PAKAI_RADAR

void beginPresence() {
  radarRange = min<uint8_t>(prefs.getUChar("range", RADAR_RANGE), 8);
  Serial1.setRxBufferSize(1024);  // 256000 baud, perlu ruang saat loop tertahan HTTP
  Serial1.begin(256000, SERIAL_8N1, PIN_RADAR_RX, PIN_RADAR_TX);
  if (radar.begin(Serial1)) Serial.println("[RADAR] LD2410C menjawab");
  else Serial.println("[RADAR] LD2410C tidak menjawab, cek 5V dan kabel TX/RX");
}

// Batas jarak disimpan di radar dan di ESP32, jadi tetap berlaku setelah mati listrik.
// Langkah terkecil radar 75 cm, jadi batas 50 cm disaring lagi di readPresence().
uint8_t radarGate() { return radarRange == 0 ? 1 : radarRange; }
uint16_t radarLimitCm() { return radarRange == 0 ? RADAR_NEAR_CM : radarRange * 75; }

bool applyRadarRange() {
  bool ok = radar.setMaxValues(radarGate(), radarGate(), RADAR_HOLD_S);
  if (ok) Serial.printf("[RADAR] batas jarak %u cm\n", radarLimitCm());
  else Serial.println("[RADAR] batas jarak gagal diatur, cek kabel D26 ke RX radar");
  return ok;
}

void pollPresence() {
  static uint8_t triesLeft = 3;
  static uint32_t nextTry = 0;
  radar.read();
  if (!radar.isConnected()) return;
  lastRadarRx = millis();
  // Ditunggu sampai radar mengirim data, karena radar bisa menyala lebih lambat dari ESP32.
  if (triesLeft > 0 && (int32_t)(millis() - nextTry) >= 0) {
    triesLeft = applyRadarRange() ? 0 : triesLeft - 1;
    nextTry = millis() + 2000;
  }
}

// Ambang energi bawaan radar per 0,75 m. Target dihitung kalau energinya di atas ambang.
constexpr uint8_t MOVE_DEFAULT[9]  = {50, 50, 40, 30, 20, 15, 15, 15, 15};
constexpr uint8_t STILL_DEFAULT[9] = {0, 0, 40, 40, 30, 30, 20, 20, 20};  // dua pertama tidak bisa diatur

bool writeThresholds(const uint8_t *move, const uint8_t *still) {
  bool ok = true;
  for (uint8_t g = 0; g < 9; g++) {
    ok = (radar.setGateSensitivityThreshold(g, move[g], still[g]) ||
          radar.setGateSensitivityThreshold(g, move[g], still[g])) && ok;
  }
  Serial.println(ok ? "[RADAR] kepekaan tersimpan" : "[RADAR] sebagian kepekaan gagal disimpan, ulangi");
  return ok;
}

// Rekam gangguan saat ruangan kosong, lalu naikkan ambang sedikit di atasnya.
// Loop berhenti sekitar 30 detik, jadi dashboard sempat menampilkan ESP32 terputus.
void calibrateRadar() {
  constexpr uint8_t MARGIN = 10, MAX_LIMIT = 90;
  Serial.println("[KALIBRASI] menjauh lebih dari 3 m, mulai 10 detik lagi");
  for (int8_t left = 10; left > 0; left--) {
    char buf[20];
    snprintf(buf, sizeof(buf), "mulai %d detik", left);
    showMessage("KALIBRASI RADAR", "Menjauh dari alat", buf);
    delay(1000);
  }
  if (!radar.requestStartEngineeringMode()) {
    Serial.println("[KALIBRASI] gagal mulai, cek kabel D26 ke RX radar");
    lastRadarRx = millis();
    return;
  }
  showMessage("KALIBRASI RADAR", "Merekam 15 detik", "Jangan mendekat");
  uint8_t moveMax[9] = {}, stillMax[9] = {};
  uint32_t start = millis();
  while (millis() - start < 15500) {
    radar.read();
    if (millis() - start > 500 && radar.engineeringRetrieved()) {  // lewati sisa data lama
      for (uint8_t g = 0; g < 9; g++) {
        moveMax[g]  = max(moveMax[g], radar.movingEnergyAtGate(g));
        stillMax[g] = max(stillMax[g], radar.stationaryEnergyAtGate(g));
      }
    }
    delay(10);
  }
  if (!radar.requestEndEngineeringMode()) radar.requestEndEngineeringMode();

  uint8_t move[9], still[9];
  bool noisy = false;
  Serial.println("[KALIBRASI] jarak     gerak  ambang   diam  ambang");
  for (uint8_t g = 0; g < 9; g++) {
    move[g]  = constrain(moveMax[g] + MARGIN, MOVE_DEFAULT[g], MAX_LIMIT);
    still[g] = g < 2 ? 0 : constrain(stillMax[g] + MARGIN, STILL_DEFAULT[g], MAX_LIMIT);
    if (g <= radarGate() && moveMax[g] >= MAX_LIMIT) noisy = true;
    Serial.printf("[KALIBRASI] %.2f m    %3u    %3u     %3u    %3u\n", g * 0.75f, moveMax[g], move[g],
                  stillMax[g], still[g]);
  }
  bool ok = writeThresholds(move, still);
  if (noisy) Serial.println("[KALIBRASI] masih ada yang bergerak di dekat radar, cek lalu ulangi");
  showMessage("KALIBRASI RADAR", !ok ? "Gagal, ulangi" : noisy ? "Masih ada gerakan" : "Selesai", "");
  delay(2000);
  lastRadarRx = millis();  // radar sengaja tidak mengirim data biasa, bukan berarti putus
}

void handlePresenceKey(char c) {
  if (c == 'k') {
    calibrateRadar();
  } else if (c == 'f') {
    writeThresholds(MOVE_DEFAULT, STILL_DEFAULT);
  } else if (c >= '0' && c <= '8') {
    uint8_t before = radarRange;
    radarRange = c - '0';
    if (applyRadarRange()) prefs.putUChar("range", radarRange);
    else radarRange = before;
  }
}

// Jarak mentah radar melompat antara badan, tangan, dan pantulan benda. Dipakai nilai
// tengah dari sekitar 3 detik terakhir, dibulatkan ke 10 cm. Masukkan 0 saat kosong.
uint16_t smoothDistance(uint16_t cm) {
  constexpr uint8_t N = 15;
  static uint16_t hist[N];
  static uint8_t count = 0, head = 0;
  if (cm == 0) {
    count = head = 0;
    return 0;
  }
  hist[head] = cm;
  head = (head + 1) % N;
  if (count < N) count++;
  uint16_t sorted[N];
  memcpy(sorted, hist, sizeof(sorted));
  std::sort(sorted, sorted + count);
  return (sorted[count / 2] + 5) / 10 * 10;
}

Presence readPresence(uint32_t now) {
  static bool wasOk = true;
  Presence r;
  r.sensorOk = lastRadarRx != 0 && now - lastRadarRx < RADAR_LOST_MS;
  // Batas 50 cm disaring di sini. Batas lain sudah disaring radar sendiri.
  uint16_t limit = radarRange == 0 ? RADAR_NEAR_CM : UINT16_MAX;
  bool moving = r.sensorOk && radar.movingTargetDetected() && radar.movingTargetDistance() <= limit;
  bool still = r.sensorOk && radar.stationaryTargetDetected() && radar.stationaryTargetDistance() <= limit;
  static bool seen = false, lastMoving = false;
  static uint32_t seenAt = 0;
  static uint16_t lastCm = 0;
  if (moving || still) {
    seen = true;
    seenAt = now;
    lastMoving = moving;
    lastCm = smoothDistance(moving ? radar.movingTargetDistance() : radar.stationaryTargetDistance());
  } else if (seen && (!r.sensorOk || now - seenAt >= PRESENCE_HOLD_MS)) {
    seen = false;
    lastCm = smoothDistance(0);
  }
  // Radar putus dianggap "ada orang" supaya kabel lepas tidak mematikan lampu.
  r.present = !r.sensorOk || seen;
  r.moving = seen && lastMoving;
  r.distanceCm = seen ? lastCm : 0;
  if (r.sensorOk != wasOk) {
    Serial.println(r.sensorOk ? "[RADAR] tersambung" : "[RADAR] tidak ada data, cek 5V dan kabel TX/RX");
    wasOk = r.sensorOk;
  }
  return r;
}

#else

void beginPresence() {}
void pollPresence() {}
void handlePresenceKey(char) {}

Presence readPresence(uint32_t now) {
  static bool ready = false;
  if (!ready && now >= PIR_WARMUP_MS) {
    ready = true;
    Serial.println("[PIR] siap");
  }
  Presence r;
  r.sensorOk = ready;
  r.moving = ready && digitalRead(PIN_PRESENCE) == HIGH;
  // Selama pemanasan dianggap "ada orang" supaya lampu tidak dimatikan data yang belum stabil.
  r.present = !ready || r.moving;
  r.distanceCm = 0;
  return r;
}

#endif

// ---------- Alur kontrol ----------

// Apakah AC menyala? Jawaban AI dipakai kalau berasal dari pembacaan setelah `since`.
// localOn adalah jawaban aturan lokal, dipakai kalau laptop tidak terjangkau.
Ac judgeAc(bool localOn, uint32_t since, uint32_t now) {
  bool aiAlive = ai.valid && now - ai.readAt < AI_STALE_MS;
  if (aiAlive && (int32_t)(ai.readAt - since) <= 0) return Ac::Unknown;  // tunggu jawaban berikutnya
  decidedBy = aiAlive ? "ai" : "lokal";
  return (aiAlive ? ai.acOn : localOn) ? Ac::On : Ac::Off;
}

void stepFsm(bool present, const Reading &m, uint32_t now) {
  if (present) {
    vacantSince = 0;
    if (!zonesOn) {
      setZones(true);
      meterOnReturn();
      Serial.println("[ORANG] terdeteksi, zona dinyalakan lagi");
    }
    if (state != State::Monitor) enter(State::Monitor);
    return;
  }
  if (vacantSince == 0) vacantSince = now;
  if (!m.ok) return;  // jangan memutus beban berdasarkan data meter yang rusak

  const float acOnW = IDLE_W + AC_DROP_W;
  switch (state) {
    case State::Monitor:
      if (m.p > IDLE_W) enter(State::Grace);
      break;
    case State::Grace:
      if (now - vacantSince >= GRACE_MS) {
        setZones(false);
        enter(State::ShedSettle);
      }
      break;
    case State::ShedSettle: {
      // Dinilai setelah relay lepas dan daya stabil, supaya lampu tidak ikut terhitung.
      if (now - stateSince < SHED_SETTLE_MS) break;
      Ac ac = judgeAc(m.p >= acOnW, stateSince + SHED_SETTLE_MS / 2, now);
      if (ac == Ac::On) fireIr(m.p);
      else if (ac == Ac::Off) enter(State::Saved);
      break;
    }
    case State::Saved:
      // AC menyala lagi (mis. kompresor non-inverter atau remote): kirim OFF ulang.
      if (judgeAc(m.p >= acOnW, stateSince, now) == Ac::On) fireIr(m.p);
      break;
    case State::IrVerify:
      if (judgeAc(pBeforeIr - m.p < AC_DROP_W, irSentAt, now) == Ac::Off) {
        Serial.printf("[CEK] AC mati menurut %s, dP = -%.0f W%s\n", decidedBy, pBeforeIr - m.p,
                      PAKAI_PZEM ? "" : " (meter virtual)");
        enter(State::Saved);
      } else if (now - irSentAt >= IR_VERIFY_MS) {
        if (irRetry < IR_MAX_RETRY) {
          irRetry++;
          Serial.printf("[CEK] AC masih menyala, kirim ulang %u/%u\n", irRetry, IR_MAX_RETRY);
          sendIrOff();
        } else {
          Serial.println("[CEK] AC tidak merespons, kemungkinan sinyal terhalang");
          takeIrRetry();  // buang permintaan lama
          enter(State::IrFailed);
        }
      }
      break;
    case State::IrFailed:
      if (judgeAc(m.p >= acOnW, stateSince, now) == Ac::Off) enter(State::Saved);
      else if (takeIrRetry()) fireIr(m.p);
      break;
  }
}

void drawOled(const Reading &m, const Presence &r, uint32_t now) {
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.printf("NILOGUARD  %s", stateLabel(state));
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  oled.setCursor(0, 14);
  if (!m.ok) oled.print("PZEM tidak terbaca");
  else if (PAKAI_PZEM) oled.printf("P %6.1fW  PF %.2f", m.p, m.pf);
  else oled.printf("P %6.1fW  (SIMULASI)", m.p);  // sengaja selalu diberi label
  oled.setCursor(0, 24);
  if (m.ok) oled.printf("V %5.1fV   Zona %s", m.v, zonesOn ? "ON" : "OFF");
  else oled.printf("Zona %s", zonesOn ? "ON" : "OFF");

  oled.setCursor(0, 34);
#if PAKAI_RADAR
  if (!r.sensorOk)    oled.print("Radar: PUTUS (cek)");
  else if (r.present) {
    oled.printf("Radar: %s ~%ucm", r.moving ? "gerak" : "diam", r.distanceCm);
  }
  else                oled.printf("Radar: kosong <%ucm", radarLimitCm());
#else
  if (!r.sensorOk)   oled.printf("PIR: pemanasan %lus", (unsigned long)((PIR_WARMUP_MS - now) / 1000 + 1));
  else if (r.moving) oled.print("PIR: ada gerakan");
  else               oled.print("PIR: tidak ada gerak");
#endif

  oled.setCursor(0, 44);
  if (state == State::Grace) {
    uint32_t left = (GRACE_MS - min(GRACE_MS, now - vacantSince)) / 1000;
    oled.printf("Dimatikan dlm %lus", (unsigned long)left);
  } else {
    oled.printf("IR %s  %s", irOffLen ? "siap" : "BELUM",
              WiFi.status() != WL_CONNECTED ? "WiFi --" : netVia == Via::Cloud ? "Web ok"
              : netVia == Via::Laptop ? "Laptop ok" : "Server --");
  }

  oled.setCursor(0, 55);
  if (!ai.valid || now - ai.readAt >= AI_STALE_MS) oled.print("AI: tidak tersambung");
  else if (ai.anomaly) oled.print("AI: daya tak wajar!");
  else oled.printf("AI: AC %s (%u%%)", ai.acOn ? "nyala" : "mati", ai.conf);
  oled.display();
}

// ---------- WiFi dan dashboard ----------

// Alasan WiFi belum tersambung, dilaporkan tiap 10 detik.
void reportWifi(uint32_t now) {
  static bool wasConnected = false;
  static uint32_t lastReport = 0;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && !wasConnected) {
    Serial.printf("[WIFI] tersambung ke %s, IP %s\n", WIFI_SSID, WiFi.localIP().toString().c_str());
  } else if (!connected && now - lastReport >= 10000) {
    lastReport = now;
    const char *why = WiFi.status() == WL_NO_SSID_AVAIL
                        ? "nama WiFi tidak ditemukan, cek ejaan dan pastikan 2,4 GHz"
                        : "cek password dan sinyal";
    Serial.printf("[WIFI] belum tersambung ke %s: %s\n", WIFI_SSID, why);
  }
  wasConnected = connected;
}

// Cari IP laptop lewat mDNS. Kalau tidak ketemu, pakai BACKEND_URL.
String findBackend() {
  static bool mdnsOn = false;
  if (!mdnsOn) mdnsOn = MDNS.begin("niloguard");
  IPAddress ip = mdnsOn ? MDNS.queryHost(LAPTOP_HOST, 1500) : IPAddress();
  String url = ip == IPAddress() ? String(BACKEND_URL) : "http://" + ip.toString() + ":8000/api/device/sync";
  Serial.printf("[SYNC] %s, kirim ke %s\n",
                ip == IPAddress() ? "laptop tidak ditemukan lewat nama" : "laptop ditemukan", url.c_str());
  return url;
}

// Balasan backend berisi jawaban AI dan perintah dari dashboard.
void handleReply(const String &body, uint32_t readAt) {
  JsonDocument res;
  if (deserializeJson(res, body)) return;
  JsonObject a = res["ai"];
  ai.valid = !a.isNull();
  if (ai.valid) {
    ai.acOn = a["ac_on"];
    ai.conf = a["conf"];
    ai.anomaly = a["anomaly"];
    ai.readAt = readAt;
  }
  for (JsonObject c : res["cmds"].as<JsonArray>()) {
    uint32_t id = c["id"];
    if (id <= lastCmd) continue;
    lastCmd = id;
    applyCommand(c["key"] | "", c["on"]);
  }
}

// ---------- Pengiriman data, berjalan di core 0 ----------
// HTTPS bisa memakan waktu beberapa detik saat sinyal buruk. Dipisah dari loop supaya
// sensor, relay, dan tombol tidak ikut tertahan. Yang dibagi hanya kotak surat ini.
Mail outbox, inbox;
SemaphoreHandle_t mailLock;

bool takeMail(Mail &box, Mail &to) {
  xSemaphoreTake(mailLock, portMAX_DELAY);
  bool got = box.ready;
  if (got) {
    to = box;
    box.ready = false;
  }
  xSemaphoreGive(mailLock);
  return got;
}

void putMail(Mail &box, const String &body, uint32_t at) {
  xSemaphoreTake(mailLock, portMAX_DELAY);
  box.body = body;
  box.at = at;
  box.ready = true;
  xSemaphoreGive(mailLock);
}

int postCloud(const Mail &mail, String &reply) {
  static NetworkClientSecure tls;
  static HTTPClient http;  // dipakai ulang supaya tidak membuka sambungan HTTPS tiap detik
  static bool first = true;
  if (first) {
    first = false;
    tls.useBuiltinCACertBundle();  // memastikan yang dihubungi benar server kita
    tls.setHandshakeTimeout(8);
    http.setReuse(true);
    http.setConnectTimeout(5000);
    http.setTimeout(4000);
  }
  if (!http.begin(tls, String(CLOUD_URL) + "/api/device/sync")) return -100;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(mail.body);
  if (code == 200) reply = http.getString();
  http.end();
  if (code != 200) tls.stop();
  return code;
}

int postLaptop(const Mail &mail, String &reply) {
  static String url;
  if (url.isEmpty()) url = findBackend();
  HTTPClient http;
  http.setConnectTimeout(800);
  http.setTimeout(800);
  if (!http.begin(url)) return -100;
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(mail.body);
  if (code == 200) reply = http.getString();
  http.end();
  if (code != 200) url = "";  // laptop mungkin pindah IP, cari lagi di percobaan berikutnya
  return code;
}

void netTask(void *) {
  const bool hasCloud = strlen(CLOUD_URL) > 0;
  bool useCloud = hasCloud;
  uint8_t cloudFails = 0;
  uint32_t cloudRetryAt = 0, laptopRetryAt = 0;
  Mail mail;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(20));
    if (WiFi.status() != WL_CONNECTED) {
      netVia = Via::None;
      continue;
    }
    if (!takeMail(outbox, mail)) continue;

    String reply;
    uint32_t now = millis();
    if (hasCloud && (useCloud || (int32_t)(now - cloudRetryAt) >= 0)) {
      int code = postCloud(mail, reply);
      if (code == 200) {
        if (netVia != Via::Cloud) Serial.printf("[SYNC] terkirim ke %s\n", CLOUD_URL);
        netVia = Via::Cloud;
        useCloud = true;
        cloudFails = 0;
        putMail(inbox, reply, mail.at);
        continue;
      }
      Serial.printf("[SYNC] web gagal, kode %d%s\n", code, code == 401 ? ", cek DEVICE_KEY" : "");
      cloudRetryAt = millis() + CLOUD_RETRY_MS;
      if (++cloudFails < 2) continue;  // sekali gagal belum tentu putus
      useCloud = false;
    }
    if ((int32_t)(now - laptopRetryAt) < 0) continue;
    int code = postLaptop(mail, reply);
    if (code == 200) {
      netVia = Via::Laptop;
      putMail(inbox, reply, mail.at);
    } else {
      netVia = Via::None;
      laptopRetryAt = millis() + SYNC_RETRY_MS;
      Serial.printf("[SYNC] laptop gagal, kode %d\n", code);
    }
  }
}

void beginNet() {
  mailLock = xSemaphoreCreateMutex();
  xTaskCreatePinnedToCore(netTask, "net", 12288, nullptr, 1, nullptr, 0);
}

void syncBackend(const Reading &m, const Presence &r, uint32_t now) {
  static uint32_t lastSync = 0;
  static Mail reply;
  if (takeMail(inbox, reply)) handleReply(reply.body, reply.at);
  if (now - lastSync < SYNC_MS || WiFi.status() != WL_CONNECTED) return;
  lastSync = now;

  JsonDocument doc;
  if (r.sensorOk) {
    doc["occupancy_mode"] = r.moving ? "moving" : (r.present ? "static_seated" : "vacant");
    if (r.distanceCm > 0) doc["distance_cm"] = r.distanceCm;
  }
  doc[PAKAI_RADAR ? "radar_ok" : "pir_ready"] = r.sensorOk;
  doc["presence_sensor"] = PAKAI_RADAR ? "ld2410c" : "pir";
  addLoadState(doc);
  doc["decided_by"]      = decidedBy;
  doc["last_cmd"]        = lastCmd;
  doc["meter_source"]    = PAKAI_PZEM ? "pzem" : "simulasi";
  doc["ir_obstructed"]   = state == State::IrFailed;
  doc["ir_learned"]      = irOffLen > 0;
  doc["fsm_state"]       = stateLabel(state);
  doc["zones_on"]        = zonesOn;
  doc["grace_ms"]        = GRACE_MS;
  if (state == State::Grace) doc["grace_left_ms"] = GRACE_MS - min(GRACE_MS, now - vacantSince);
  doc["uptime_s"]        = now / 1000;
  doc["rssi"]            = WiFi.RSSI();
  if (m.ok) {
    float s = m.v * m.i;
    doc["v_rms"]      = m.v;
    doc["i_rms"]      = m.i;
    doc["p_watts"]    = m.p;
    doc["q_var"]      = sqrtf(fmaxf(s * s - m.p * m.p, 0.0f));
    doc["pf"]         = m.pf;
    doc["freq_hz"]    = m.hz;
    doc["energy_kwh"] = m.kwh;
  }
  String body;
  serializeJson(doc, body);

  putMail(outbox, body, now);
}

void setup() {
  pinMode(PIN_RELAY_Z1, OUTPUT);
  pinMode(PIN_RELAY_Z2, OUTPUT);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_LED_AC, OUTPUT);
  setZones(true);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_PRESENCE, INPUT_PULLDOWN);

  Serial.begin(115200);
  Serial.printf("\n[NILOGUARD] sensor: %s, meter: %s\n", PAKAI_RADAR ? "radar LD2410C" : "PIR",
                PAKAI_PZEM ? "PZEM-004T" : "SIMULASI (PZEM belum ada)");
  Wire.begin(PIN_SDA, PIN_SCL);
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (!oledOk) Serial.println("[OLED] tidak terdeteksi di alamat 0x3C");
  blinkLed(3);  // penanda LED terpasang benar

  irsend.begin();
  irrecv.setUnknownThreshold(20);  // abaikan noise pendek saat belajar IR
  prefs.begin("niloguard", false);
  size_t n = prefs.getBytesLength("off");
  if (n > 0 && n <= sizeof(irOff)) irOffLen = prefs.getBytes("off", irOff, n) / sizeof(uint16_t);
  Serial.printf("[IR] kode OFF tersimpan: %u durasi\n", irOffLen);

  beginPresence();

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  beginNet();

  showMessage("NILOGUARD", "Booting...", irOffLen ? "Kode IR: ada" : "Kode IR: belum");
  enter(State::Monitor);
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    handleSimKey(c);
    handlePresenceKey(c);
  }
}

void loop() {
  pollPresence();
  handleButton(millis());
  handleSerial();
  // Diambil setelah tombol, karena kirim/belajar IR bisa menahan loop cukup lama.
  uint32_t now = millis();

  static uint32_t lastPoll = 0;
  if (now - lastPoll < POLL_MS) return;
  lastPoll = now;

  Presence r = readPresence(now);
  Reading m = readMeter(now);
  stepFsm(r.present, m, now);
  drawOled(m, r, now);
  reportWifi(now);
  syncBackend(m, r, now);
}
