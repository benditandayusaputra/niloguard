/*
 * NiloGuard AIoT: firmware node ESP32, VERSI SEMENTARA
 * Dipakai selama PZEM-004T v3.0 dan HLK-LD2410C belum ada.
 *
 *   Radar LD2410C  -> diganti sensor PIR di GPIO27
 *   Meter PZEM     -> diganti angka SIMULASI (bukan hasil pengukuran)
 *
 * LED biasa di GPIO18 menjadi contoh lampu ruangan: menyala selama zona ON (ada
 * orang atau masih masa tenggang), mati saat sistem mematikan zona.
 *
 * Versi lengkap: ../esp32_production/niloguard_esp32.ino
 * TSOP38238 di GPIO15 (versi lengkap: GPIO13). Pin lain dan alur kontrol sama.
 * Rangkaian dan daftar kabel: README.md di folder ini.
 *
 * Board   : ESP32 DevKit V1 (ESP32-WROOM-32)
 * Library : IRremoteESP8266, Adafruit SSD1306, Adafruit GFX Library, ArduinoJson 7
 *
 * Batasan PIR: hanya mendeteksi gerakan. Orang yang duduk diam lebih lama dari
 * GRACE_MS akan dianggap tidak ada. Ini yang nanti diselesaikan oleh LD2410C.
 *
 * Tombol (GPIO4):
 *   tekan singkat      : kirim kode IR OFF yang tersimpan
 *   tahan >= 2 detik   : mode belajar IR, arahkan remote AC ke TSOP lalu tekan OFF
 *
 * Perintah Serial Monitor (115200), khusus untuk simulasi:
 *   a : nyalakan / matikan AC simulasi
 *   h : halangi / buka jalur IR simulasi (untuk menguji IR GAGAL)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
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

// Setelan WiFi, nama laptop, dan alamat cadangan. Salin dari config_wifi.example.h.
#include "config_wifi.h"

// ---------- Pin ----------
constexpr uint8_t PIN_PIR      = 27;  // OUT PIR, HIGH = ada gerakan (pin yang sama dengan OUT LD2410C)
constexpr uint8_t PIN_IR_TX    = 14;  // basis 2N2222A lewat 1 kOhm
constexpr uint8_t PIN_IR_RX    = 15;  // OUT TSOP38238
constexpr uint8_t PIN_LED      = 18;  // LED biasa lewat 1 kOhm, contoh lampu ruangan
constexpr uint8_t PIN_RELAY_Z1 = 32;  // IN1 relay, zona lampu
constexpr uint8_t PIN_RELAY_Z2 = 33;  // IN2 relay, zona utilitas
constexpr uint8_t PIN_BUTTON   = 4;   // tombol ke GND
constexpr uint8_t PIN_SDA      = 21;
constexpr uint8_t PIN_SCL      = 22;

// ---------- Parameter kontrol ----------
constexpr uint32_t GRACE_MS       = 30000;   // 30 detik untuk uji coba. Pemakaian asli: 10UL * 60UL * 1000UL
constexpr uint32_t PIR_WARMUP_MS  = 30000;   // PIR belum stabil selama ini setelah dinyalakan
constexpr float    IDLE_W         = 180.0f;
constexpr float    AC_DROP_W      = 300.0f;
constexpr uint32_t SHED_SETTLE_MS = 2000;
constexpr uint32_t IR_VERIFY_MS   = 8000;
constexpr uint8_t  IR_MAX_RETRY   = 2;
constexpr uint32_t POLL_MS        = 200;
constexpr uint32_t SYNC_MS        = 1000;
constexpr uint32_t SYNC_RETRY_MS  = 5000;    // jeda kalau backend tidak menjawab
constexpr uint16_t IR_BUF_LEN     = 1024;

// ---------- Beban simulasi (watt), pengganti PZEM ----------
constexpr float    SIM_ESENSIAL_W  = 120.0f;  // kulkas, router: tidak pernah diputus
constexpr float    SIM_LAMPU_W     = 160.0f;  // zona 1
constexpr float    SIM_UTILITAS_W  = 100.0f;  // zona 2
constexpr float    SIM_AC_W        = 800.0f;
constexpr float    SIM_PF          = 0.92f;
constexpr uint32_t SIM_AC_DELAY_MS = 2000;    // jeda AC simulasi mati setelah menerima IR

// ---------- Perangkat ----------
IRsend irsend(PIN_IR_TX);
IRrecv irrecv(PIN_IR_RX, IR_BUF_LEN, 50, true);
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
Preferences prefs;

enum class State : uint8_t { Monitor, Grace, ShedSettle, IrVerify, Saved, IrFailed };

struct Reading {
  float v, i, p, pf, hz, kwh;
  bool ok;
};

State    state        = State::Monitor;
bool     zonesOn      = true;
bool     oledOk       = false;
uint32_t vacantSince  = 0;
uint32_t stateSince   = 0;
uint32_t irSentAt     = 0;
float    pBeforeIr    = 0;
uint8_t  irRetry      = 0;
uint16_t irOff[IR_BUF_LEN];
uint16_t irOffLen     = 0;

bool     simAcOn      = true;
bool     simIrBlocked = false;
bool     simAcOffDue  = false;
uint32_t simAcOffAt   = 0;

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

// Relay aktif-LOW dan beban dipasang di kontak NC:
// relay lepas (pin HIGH) = beban menyala, jadi kalau ESP32 mati lampu tetap hidup.
void setZones(bool on) {
  zonesOn = on;
  digitalWrite(PIN_RELAY_Z1, on ? HIGH : LOW);
  digitalWrite(PIN_RELAY_Z2, on ? HIGH : LOW);
  digitalWrite(PIN_LED, on ? HIGH : LOW);
}

void blinkLed(uint8_t times) {
  for (uint8_t i = 0; i < times; i++) {
    digitalWrite(PIN_LED, LOW);
    delay(150);
    digitalWrite(PIN_LED, HIGH);
    delay(150);
  }
  digitalWrite(PIN_LED, zonesOn ? HIGH : LOW);  // kembali mengikuti zona
}

bool sendIrOff() {
  if (irOffLen == 0) return false;
  irsend.sendRaw(irOff, irOffLen, 38);
  irSentAt = millis();
  Serial.printf("[IR] kirim OFF (%u durasi)\n", irOffLen);
  if (!simIrBlocked && simAcOn) {
    simAcOffDue = true;
    simAcOffAt = irSentAt + SIM_AC_DELAY_MS;
  }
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

// Pengganti readMeter() versi PZEM. Semua angka di sini buatan, bukan pengukuran.
Reading readMeterSim(uint32_t now) {
  static uint32_t lastAt = 0;
  static float kwh = 0;

  if (simAcOffDue && (int32_t)(now - simAcOffAt) >= 0) {
    simAcOffDue = false;
    simAcOn = false;
    Serial.println("[SIM] AC simulasi mati");
  }

  float p = SIM_ESENSIAL_W;
  if (zonesOn) p += SIM_LAMPU_W + SIM_UTILITAS_W;
  if (simAcOn) p += SIM_AC_W;
  p *= 1.0f + random(-10, 11) / 1000.0f;  // riak +-1%

  Reading r;
  r.v  = 220.0f + random(-15, 16) / 10.0f;
  r.p  = p;
  r.pf = SIM_PF;
  r.i  = p / (r.v * SIM_PF);
  r.hz = 50.0f;
  if (lastAt != 0) kwh += p * (now - lastAt) / 3.6e9f;
  lastAt = now;
  r.kwh = kwh;
  r.ok = true;
  return r;
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == 'a') {
      simAcOn = !simAcOn;
      simAcOffDue = false;
      Serial.printf("[SIM] AC simulasi %s\n", simAcOn ? "nyala" : "mati");
    } else if (c == 'h') {
      simIrBlocked = !simIrBlocked;
      Serial.printf("[SIM] jalur IR %s\n", simIrBlocked ? "terhalang" : "bebas");
    }
  }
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

void stepFsm(bool present, const Reading &m, uint32_t now) {
  if (present) {
    vacantSince = 0;
    if (!zonesOn) {
      setZones(true);
      simAcOffDue = false;
      simAcOn = true;  // simulasi: orang yang datang menyalakan AC lagi
      Serial.println("[PIR] ada gerakan, zona dinyalakan lagi");
    }
    if (state != State::Monitor) enter(State::Monitor);
    return;
  }
  if (vacantSince == 0) vacantSince = now;
  if (!m.ok) return;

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
    case State::ShedSettle:
      if (now - stateSince < SHED_SETTLE_MS) break;
      if (m.p >= acOnW) fireIr(m.p);
      else enter(State::Saved);
      break;
    case State::Saved:
      if (m.p >= acOnW) fireIr(m.p);
      break;
    case State::IrVerify:
      if (pBeforeIr - m.p >= AC_DROP_W) {
        Serial.printf("[IR] terverifikasi (simulasi), dP = -%.1f W\n", pBeforeIr - m.p);
        enter(State::Saved);
      } else if (now - irSentAt >= IR_VERIFY_MS) {
        if (irRetry < IR_MAX_RETRY) {
          irRetry++;
          Serial.printf("[IR] dP %.1f W kurang, ulang %u/%u\n", pBeforeIr - m.p, irRetry, IR_MAX_RETRY);
          sendIrOff();
        } else {
          Serial.println("[IR] AC tidak merespons, kemungkinan sinyal terhalang");
          enter(State::IrFailed);
        }
      }
      break;
    case State::IrFailed:
      break;
  }
}

void drawOled(const Reading &m, bool pirReady, bool motion, uint32_t now) {
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.printf("NILOGUARD  %s", stateLabel(state));
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  // Label SIMULASI sengaja selalu tampil supaya tidak dikira hasil ukur.
  oled.setCursor(0, 14);
  oled.printf("P %6.1fW  (SIMULASI)", m.p);
  oled.setCursor(0, 24);
  oled.printf("V %5.1fV   Zona %s", m.v, zonesOn ? "ON" : "OFF");

  oled.setCursor(0, 36);
  if (!pirReady)   oled.printf("PIR: pemanasan %lus", (unsigned long)((PIR_WARMUP_MS - now) / 1000 + 1));
  else if (motion) oled.print("PIR: ada gerakan");
  else             oled.print("PIR: tidak ada gerak");

  oled.setCursor(0, 48);
  if (state == State::Grace) {
    uint32_t left = (GRACE_MS - min(GRACE_MS, now - vacantSince)) / 1000;
    oled.printf("Dimatikan dlm %lus", (unsigned long)left);
  } else {
    oled.printf("IR %s  WiFi %s", irOffLen ? "siap" : "BELUM", WiFi.status() == WL_CONNECTED ? "ok" : "--");
  }
  oled.display();
}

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

void syncBackend(const Reading &m, bool present, bool pirReady, uint32_t now) {
  static uint32_t lastSync = 0;
  static uint32_t waitMs = SYNC_MS;
  static String url;
  if (now - lastSync < waitMs || WiFi.status() != WL_CONNECTED) return;
  lastSync = now;
  if (url.isEmpty()) url = findBackend();

  JsonDocument doc;
  // PIR tidak bisa membedakan duduk diam dan kosong, jadi "static_seated" tidak pernah dikirim.
  doc["occupancy_mode"]  = present ? "moving" : "vacant";
  doc["ir_obstructed"]   = state == State::IrFailed;
  doc["fsm_state"]       = stateLabel(state);
  doc["zones_on"]        = zonesOn;
  doc["presence_sensor"] = "pir";
  doc["meter_source"]    = "simulasi";
  doc["pir_ready"]       = pirReady;
  doc["ir_learned"]      = irOffLen > 0;
  doc["grace_ms"]        = GRACE_MS;
  if (state == State::Grace) doc["grace_left_ms"] = GRACE_MS - min(GRACE_MS, now - vacantSince);
  doc["uptime_s"]        = now / 1000;
  doc["rssi"]            = WiFi.RSSI();
  float s = m.v * m.i;
  doc["v_rms"]      = m.v;
  doc["i_rms"]      = m.i;
  doc["p_watts"]    = m.p;
  doc["q_var"]      = sqrtf(fmaxf(s * s - m.p * m.p, 0.0f));
  doc["pf"]         = m.pf;
  doc["freq_hz"]    = m.hz;
  doc["energy_kwh"] = m.kwh;
  String body;
  serializeJson(doc, body);

  // Timeout pendek supaya backend yang mati tidak menahan loop kontrol.
  HTTPClient http;
  http.setConnectTimeout(800);
  http.setTimeout(800);
  if (!http.begin(url)) return;
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(body);
  // Backend mati: jarangkan percobaan supaya PIR dan tombol tetap responsif.
  waitMs = code == 200 ? SYNC_MS : SYNC_RETRY_MS;
  if (code != 200) {
    Serial.printf("[SYNC] gagal, kode %d\n", code);
    url = "";  // laptop mungkin pindah IP, cari lagi di percobaan berikutnya
  }
  http.end();
}

void setup() {
  // Level HIGH dulu baru jadi output, supaya relay tidak sempat menarik saat boot.
  digitalWrite(PIN_RELAY_Z1, HIGH);
  digitalWrite(PIN_RELAY_Z2, HIGH);
  pinMode(PIN_RELAY_Z1, OUTPUT);
  pinMode(PIN_RELAY_Z2, OUTPUT);
  setZones(true);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_PIR, INPUT_PULLDOWN);
  pinMode(PIN_LED, OUTPUT);
  blinkLed(3);  // penanda LED terpasang benar

  Serial.begin(115200);
  Serial.println("[NILOGUARD] versi sementara: PIR + meter SIMULASI");
  Wire.begin(PIN_SDA, PIN_SCL);
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (!oledOk) Serial.println("[OLED] tidak terdeteksi di alamat 0x3C");

  irsend.begin();
  irrecv.setUnknownThreshold(20);  // abaikan noise pendek saat belajar IR
  prefs.begin("niloguard", false);
  size_t n = prefs.getBytesLength("off");
  if (n > 0 && n <= sizeof(irOff)) irOffLen = prefs.getBytes("off", irOff, n) / sizeof(uint16_t);
  Serial.printf("[IR] kode OFF tersimpan: %u durasi\n", irOffLen);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  showMessage("NILOGUARD", "Booting...", irOffLen ? "Kode IR: ada" : "Kode IR: belum");
  enter(State::Monitor);
}

void loop() {
  handleButton(millis());
  handleSerial();
  // Diambil setelah tombol, karena kirim/belajar IR bisa menahan loop cukup lama.
  uint32_t now = millis();

  static uint32_t lastPoll = 0;
  if (now - lastPoll < POLL_MS) return;
  lastPoll = now;

  static bool pirReady = false;
  if (!pirReady && now >= PIR_WARMUP_MS) {
    pirReady = true;
    Serial.println("[PIR] siap");
  }
  bool motion = pirReady && digitalRead(PIN_PIR) == HIGH;
  // Selama pemanasan dianggap "ada orang" supaya lampu tidak dimatikan karena data PIR yang belum stabil.
  bool present = !pirReady || motion;

  Reading m = readMeterSim(now);
  stepFsm(present, m, now);
  drawOled(m, pirReady, motion, now);
  reportWifi(now);
  syncBackend(m, present, pirReady, now);
}
