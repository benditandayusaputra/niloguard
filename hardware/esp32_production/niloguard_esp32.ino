/*
 * NiloGuard AIoT: firmware node ESP32 (hardware fisik)
 * BINUS Robotics Cup 2026, AIoT Innovation Competition (Subtema 4)
 *
 * Board   : ESP32 DevKit V1 (ESP32-WROOM-32, 30 pin)
 * Core    : esp32 by Espressif Systems 3.3.x, Arduino IDE 2.3.x
 * Library : PZEM004Tv30 1.2.1 (Jakub Mandula)
 *           ld2410 0.2.2 (ncmreynolds)
 *           IRremoteESP8266 2.9.0 (David Conran / crankyoldgit)
 *           Adafruit SSD1306 2.5.18 + Adafruit GFX Library
 *           ArduinoJson 7.4.x (Benoit Blanchon)
 *
 * Cara kerja singkat:
 *   Radar LD2410C mendeteksi orang (bergerak maupun duduk diam). Kalau ruangan
 *   kosong lebih lama dari GRACE_MS dan masih ada beban di atas IDLE_W, relay
 *   melepas zona lampu dan zona utilitas. Setelah daya stabil, kalau sisa daya
 *   menunjukkan AC masih menyala, ESP32 mengirim kode IR "AC OFF" yang sudah
 *   dipelajari dari remote asli, lalu memastikan lewat PZEM bahwa daya benar-benar
 *   turun (closed loop). Gagal setelah IR_MAX_RETRY kali, status menjadi IR GAGAL.
 *
 * Tombol (GPIO4):
 *   tekan singkat      : kirim kode IR OFF yang tersimpan (uji jangkauan)
 *   tahan >= 2 detik   : mode belajar IR, arahkan remote AC ke TSOP lalu tekan OFF
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <PZEM004Tv30.h>
#include <ld2410.h>
#include <IRremoteESP8266.h>
#include <IRrecv.h>
#include <IRsend.h>
#include <IRutils.h>
#include <ArduinoJson.h>

// ---------- Wajib diisi sebelum upload ----------
const char *WIFI_SSID   = "ISI_NAMA_WIFI";
const char *WIFI_PASS   = "ISI_PASSWORD_WIFI";
// IP laptop yang menjalankan backend dengan --host 0.0.0.0. Jangan 127.0.0.1.
const char *BACKEND_URL = "http://192.168.1.10:8000/api/wokwi/sync";

// ---------- Pin ----------
constexpr uint8_t PIN_PZEM_RX   = 16;  // dari TX PZEM lewat level shifter
constexpr uint8_t PIN_PZEM_TX   = 17;  // ke RX PZEM lewat level shifter
constexpr uint8_t PIN_RADAR_RX  = 25;  // dari TX LD2410C
constexpr uint8_t PIN_RADAR_TX  = 26;  // ke RX LD2410C
constexpr uint8_t PIN_RADAR_OUT = 27;  // OUT LD2410C, HIGH = ada orang
constexpr uint8_t PIN_IR_TX     = 14;  // basis 2N2222A lewat 1 kOhm
constexpr uint8_t PIN_IR_RX     = 13;  // OUT TSOP38238
constexpr uint8_t PIN_RELAY_Z1  = 32;  // IN1 relay, zona lampu
constexpr uint8_t PIN_RELAY_Z2  = 33;  // IN2 relay, zona utilitas
constexpr uint8_t PIN_BUTTON    = 4;   // tombol ke GND
constexpr uint8_t PIN_SDA       = 21;
constexpr uint8_t PIN_SCL       = 22;

// ---------- Parameter kontrol (kalibrasi di lokasi) ----------
constexpr uint32_t GRACE_MS       = 10UL * 60UL * 1000UL; // lama ruang kosong sebelum bertindak. Demo juri: 30000
constexpr float    IDLE_W         = 180.0f;  // beban esensial + standby; di bawah ini tidak ada yang perlu dimatikan
constexpr float    AC_DROP_W      = 300.0f;  // penurunan daya minimum yang dianggap "AC sudah mati" (~50% daya AC)
constexpr uint32_t SHED_SETTLE_MS = 2000;    // tunggu daya stabil setelah relay lepas sebelum mengukur AC
constexpr uint32_t IR_VERIFY_MS   = 8000;    // waktu yang diberikan ke AC untuk mematikan kompresor
constexpr uint8_t  IR_MAX_RETRY   = 2;
constexpr uint32_t RADAR_LOST_MS  = 3000;    // radar diam selama ini = dianggap putus
constexpr uint32_t POLL_MS        = 500;
constexpr uint32_t SYNC_MS        = 2000;
constexpr uint16_t IR_BUF_LEN     = 1024;    // cukup untuk frame remote AC terpanjang

// ---------- Perangkat ----------
PZEM004Tv30 pzem(Serial2, PIN_PZEM_RX, PIN_PZEM_TX);
ld2410 radar;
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
uint32_t lastRadarRx  = 0;
float    pBeforeIr    = 0;
uint8_t  irRetry      = 0;
uint16_t irOff[IR_BUF_LEN];
uint16_t irOffLen     = 0;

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
}

bool sendIrOff() {
  if (irOffLen == 0) return false;
  irsend.sendRaw(irOff, irOffLen, 38);
  irSentAt = millis();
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

Reading readMeter() {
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
      Serial.println("[RADAR] ada orang, zona dinyalakan lagi");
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
    case State::ShedSettle:
      // Baseline AC diukur setelah relay lepas, supaya penurunan dari zona lampu
      // tidak ikut terhitung sebagai "AC sudah mati".
      if (now - stateSince < SHED_SETTLE_MS) break;
      if (m.p >= acOnW) fireIr(m.p);
      else enter(State::Saved);
      break;
    case State::Saved:
      // AC non-inverter bisa menyalakan kompresor lagi; kirim OFF ulang kalau daya naik.
      if (m.p >= acOnW) fireIr(m.p);
      break;
    case State::IrVerify:
      if (pBeforeIr - m.p >= AC_DROP_W) {
        Serial.printf("[IR] terverifikasi, dP = -%.1f W\n", pBeforeIr - m.p);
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

void drawOled(const Reading &m, bool radarOk, bool present, bool moving, uint32_t now) {
  if (!oledOk) return;
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.printf("NILOGUARD  %s", stateLabel(state));
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  oled.setCursor(0, 14);
  if (m.ok) {
    oled.printf("P %6.1fW  PF %.2f", m.p, m.pf);
    oled.setCursor(0, 24);
    oled.printf("V %5.1fV   Zona %s", m.v, zonesOn ? "ON" : "OFF");
  } else {
    oled.print("PZEM tidak terbaca");
    oled.setCursor(0, 24);
    oled.printf("Zona %s", zonesOn ? "ON" : "OFF");
  }

  oled.setCursor(0, 36);
  if (!radarOk)      oled.print("Radar: PUTUS (cek)");
  else if (moving)   oled.print("Radar: ada, bergerak");
  else if (present)  oled.print("Radar: ada, diam");
  else               oled.print("Radar: kosong");

  oled.setCursor(0, 48);
  if (state == State::Grace) {
    uint32_t left = (GRACE_MS - min(GRACE_MS, now - vacantSince)) / 1000;
    oled.printf("Dimatikan dlm %lus", (unsigned long)left);
  } else {
    oled.printf("IR %s  WiFi %s", irOffLen ? "siap" : "BELUM", WiFi.status() == WL_CONNECTED ? "ok" : "--");
  }
  oled.display();
}

void syncBackend(const Reading &m, bool present, bool moving, uint32_t now) {
  static uint32_t lastSync = 0;
  if (now - lastSync < SYNC_MS || WiFi.status() != WL_CONNECTED) return;
  lastSync = now;

  JsonDocument doc;
  doc["occupancy_mode"] = moving ? "moving" : (present ? "static_seated" : "vacant");
  doc["ir_obstructed"]  = state == State::IrFailed;
  doc["fsm_state"]      = stateLabel(state);
  doc["zones_on"]       = zonesOn;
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

  // Timeout pendek supaya backend yang mati tidak menahan loop kontrol.
  HTTPClient http;
  http.setConnectTimeout(800);
  http.setTimeout(800);
  if (!http.begin(BACKEND_URL)) return;
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(body);
  if (code != 200) Serial.printf("[SYNC] gagal, kode %d\n", code);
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
  pinMode(PIN_RADAR_OUT, INPUT_PULLDOWN);

  Serial.begin(115200);
  Wire.begin(PIN_SDA, PIN_SCL);
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (!oledOk) Serial.println("[OLED] tidak terdeteksi di alamat 0x3C");

  irsend.begin();
  irrecv.setUnknownThreshold(20);  // abaikan noise pendek saat belajar IR
  prefs.begin("niloguard", false);
  size_t n = prefs.getBytesLength("off");
  if (n > 0 && n <= sizeof(irOff)) irOffLen = prefs.getBytes("off", irOff, n) / sizeof(uint16_t);
  Serial.printf("[IR] kode OFF tersimpan: %u durasi\n", irOffLen);

  Serial1.setRxBufferSize(1024);  // radar 256000 baud, buffer cukup untuk >1 s saat HTTP berjalan
  Serial1.begin(256000, SERIAL_8N1, PIN_RADAR_RX, PIN_RADAR_TX);
  if (!radar.begin(Serial1)) Serial.println("[RADAR] LD2410C tidak menjawab, cek TX/RX dan 5V");

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  showMessage("NILOGUARD", "Booting...", irOffLen ? "Kode IR: ada" : "Kode IR: belum");
  enter(State::Monitor);
}

void loop() {
  uint32_t now = millis();
  if (radar.read()) lastRadarRx = now;
  handleButton(now);

  static uint32_t lastPoll = 0;
  if (now - lastPoll < POLL_MS) return;
  lastPoll = now;

  Reading m = readMeter();
  bool radarOk = now - lastRadarRx < RADAR_LOST_MS;
  bool moving  = radarOk && radar.movingTargetDetected();
  // Radar putus dianggap "ada orang" supaya kabel lepas tidak mematikan lampu kelas.
  bool present = !radarOk || digitalRead(PIN_RADAR_OUT) == HIGH || radar.presenceDetected();

  stepFsm(present, m, now);
  drawOled(m, radarOk, present, moving, now);
  syncBackend(m, present, moving, now);
}
