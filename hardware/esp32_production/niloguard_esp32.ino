/**
 * NiloGuard AIoT — Production ESP32 Firmware (Hardware Realization)
 * BINUS Robotics Cup 2026 — AIoT Innovation Competition (Subtema 4)
 *
 * Hardware Stack:
 *  - ESP32 DevKit V1 (30-pin)
 *  - PZEM-004T v3.0 (UART2: RX=GPIO16, TX=GPIO17)
 *  - HLK-LD2410B 24GHz mmWave Radar (UART1: RX=GPIO25, TX=GPIO26, OUT=GPIO27)
 *  - 38kHz IR Blaster Driver via 2N2222A (GPIO14) + TSOP38238 Receiver (GPIO13)
 *  - 2-Ch Opto-Isolated Relay Module (GPIO32 Lighting, GPIO33 Utility — Active-LOW)
 *  - OLED 0.96" SSD1306 (I2C: SDA=GPIO21, SCL=GPIO22, addr 0x3C)
 *
 * Required Arduino / PlatformIO Libraries:
 *  - PZEM004Tv30 (Mandulaj)
 *  - ld2410 (ncmreynolds)
 *  - IRremoteESP8266 (crankyoldgit)
 *  - Adafruit SSD1306 & Adafruit GFX
 *  - ArduinoJson
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <PZEM004Tv30.h>
#include <ld2410.h>
#include <IRremoteESP8266.h>
#include <IRsend.h>
#include <ArduinoJson.h>

// ===================== PIN DEFINITIONS =====================
constexpr uint8_t PIN_PZEM_RX    = 16;
constexpr uint8_t PIN_PZEM_TX    = 17;
constexpr uint8_t PIN_MMWAVE_RX  = 25;
constexpr uint8_t PIN_MMWAVE_TX  = 26;
constexpr uint8_t PIN_MMWAVE_OUT = 27;
constexpr uint8_t PIN_IR_TX      = 14;
constexpr uint8_t PIN_IR_RX      = 13;
constexpr uint8_t PIN_RELAY_Z1   = 32; // Lighting Zone (Active-LOW)
constexpr uint8_t PIN_RELAY_Z2   = 33; // Utility Zone (Active-LOW)
constexpr uint8_t PIN_CALIB_BTN  = 4;

// ===================== NETWORK CONFIG ======================
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASS     = "YOUR_WIFI_PASSWORD";
const char* BACKEND_URL   = "http://192.168.1.100:8000/api/wokwi/sync";

// ===================== CONTROL PARAMS ======================
constexpr unsigned long GRACE_PERIOD_MS      = 10UL * 60UL * 1000UL; // 10 min real building grace
constexpr unsigned long IR_VERIFY_WINDOW_MS  = 3500UL;               // 3.5s NILM ΔP verification
constexpr float         AC_DROP_THRESHOLD_W  = 420.0f;               // Confirmed AC shutoff ΔP
constexpr uint8_t       IR_MAX_RETRIES       = 2;
// Example NEC AC OFF command (replaced via TSOP38238 learning in field)
constexpr uint32_t      NEC_AC_POWER_OFF     = 0x20DF10EF;

// ===================== PERIPHERALS =========================
PZEM004Tv30 pzem(Serial2, PIN_PZEM_RX, PIN_PZEM_TX);
ld2410 radar;
IRsend irsend(PIN_IR_TX);
Adafruit_SSD1306 display(128, 64, &Wire, -1);

// ===================== CLOSED-LOOP FSM =====================
enum FsmState {
  MONITORING,
  GRACE_COUNTDOWN,
  VERIFYING_IR_DROP,
  IR_RETRY,
  VERIFIED_SAVED,
  ESCALATED_BLOCKED
};

FsmState fsmState = MONITORING;
bool relay1Closed = true;
bool relay2Closed = true;
unsigned long vacantStartMs = 0;
unsigned long irSentMs = 0;
float powerBeforeIrW = 0.0f;
uint8_t irRetryCount = 0;

void setRelays(bool z1Closed, bool z2Closed) {
  relay1Closed = z1Closed;
  relay2Closed = z2Closed;
  // Opto-isolated relay modules are Active-LOW (LOW energizes relay -> NC/NO closes load)
  digitalWrite(PIN_RELAY_Z1, z1Closed ? LOW : HIGH);
  digitalWrite(PIN_RELAY_Z2, z2Closed ? LOW : HIGH);
}

void fireIrAcOff(float currentPowerW) {
  powerBeforeIrW = currentPowerW;
  irSentMs = millis();
  irsend.sendNEC(NEC_AC_POWER_OFF, 32);
  Serial.printf("[IR_LOOP] Sent 38kHz AC_OFF (attempt %u). Baseline P=%.1fW\n",
                irRetryCount + 1, powerBeforeIrW);
}

const char* fsmLabel(FsmState st) {
  switch (st) {
    case MONITORING:        return "MONITOR";
    case GRACE_COUNTDOWN:   return "GRACE";
    case VERIFYING_IR_DROP: return "VERIFY_dP";
    case IR_RETRY:          return "IR_RETRY";
    case VERIFIED_SAVED:    return "SAVED_OK";
    case ESCALATED_BLOCKED: return "IR_BLOCK!";
  }
  return "UNKNOWN";
}

void renderOled(float v, float p, float pf, bool present, uint16_t distCm) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.printf("NILOGUARD EDGE [%s]", fsmLabel(fsmState));
  display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

  display.setCursor(0, 15);
  display.printf("P: %6.1f W  PF: %.2f", p, pf);
  display.setCursor(0, 27);
  display.printf("V: %5.1f V   Z1:%s Z2:%s", v, relay1Closed ? "ON" : "OF", relay2Closed ? "ON" : "OF");
  display.setCursor(0, 39);
  display.printf("mmWave: %s (%ucm)", present ? "PRESENT" : "VACANT ", distCm);
  display.setCursor(0, 52);
  display.printf("IR Retry: %u/%u", irRetryCount, IR_MAX_RETRIES);
  display.display();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_MMWAVE_OUT, INPUT);
  pinMode(PIN_CALIB_BTN, INPUT_PULLUP);
  pinMode(PIN_RELAY_Z1, OUTPUT);
  pinMode(PIN_RELAY_Z2, OUTPUT);
  setRelays(true, true);

  irsend.begin();
  Wire.begin(21, 22);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);

  Serial1.begin(256000, SERIAL_8N1, PIN_MMWAVE_RX, PIN_MMWAVE_TX);
  radar.begin(Serial1);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.println("[SYSTEM] NiloGuard Production Edge Node booted.");
}

void loop() {
  static unsigned long lastPollMs = 0;
  radar.read();

  if (millis() - lastPollMs < 500) return;
  lastPollMs = millis();

  float v  = pzem.voltage();
  float i  = pzem.current();
  float p  = pzem.power();
  float pf = pzem.pf();
  if (isnan(v) || isnan(p)) {
    v = 220.0f; p = 0.0f; i = 0.0f; pf = 1.0f;
  }

  // Fuse hardware OUT pin + UART stationary/moving target from HLK-LD2410B
  bool present = digitalRead(PIN_MMWAVE_OUT) == HIGH || radar.presenceDetected();
  uint16_t distCm = radar.stationaryTargetDetected()
                        ? radar.stationaryTargetDistance()
                        : radar.movingTargetDistance();

  unsigned long now = millis();

  // ================= CLOSED-LOOP CONTROL FSM =================
  if (present) {
    vacantStartMs = 0;
    irRetryCount = 0;
    if (!relay1Closed || !relay2Closed) {
      setRelays(true, true);
      Serial.println("[MMWAVE] Occupant returned -> Relays restored.");
    }
    fsmState = MONITORING;
  } else {
    if (vacantStartMs == 0) vacantStartMs = now;

    if (fsmState == MONITORING || fsmState == GRACE_COUNTDOWN) {
      // Only act if aggregate load exceeds essential fridge baseline (~150W)
      if (p > 180.0f) {
        if (now - vacantStartMs < GRACE_PERIOD_MS) {
          fsmState = GRACE_COUNTDOWN;
        } else {
          // Shed non-essential relay zones (Essential fridge bypass stays powered!)
          setRelays(false, false);
          if (p > 550.0f) {
            irRetryCount = 0;
            fireIrAcOff(p);
            fsmState = VERIFYING_IR_DROP;
          } else {
            fsmState = VERIFIED_SAVED;
          }
        }
      }
    } else if (fsmState == VERIFYING_IR_DROP || fsmState == IR_RETRY) {
      float dropW = powerBeforeIrW - p;
      if (dropW >= AC_DROP_THRESHOLD_W) {
        Serial.printf("[IR_LOOP] CLOSED-LOOP VERIFIED! ΔP = -%.1fW\n", dropW);
        fsmState = VERIFIED_SAVED;
      } else if (now - irSentMs >= IR_VERIFY_WINDOW_MS) {
        if (irRetryCount < IR_MAX_RETRIES) {
          irRetryCount++;
          fsmState = IR_RETRY;
          Serial.printf("[IR_LOOP] ΔP=%.1fW insufficient -> Retry %u/%u\n",
                        dropW, irRetryCount, IR_MAX_RETRIES);
          fireIrAcOff(p);
        } else {
          fsmState = ESCALATED_BLOCKED;
          Serial.println("[IR_LOOP] CRITICAL: IR AC_OFF blocked after retries! Escalating alert.");
        }
      }
    }
  }

  renderOled(v, p, pf, present, distCm);

  // Stream Edge Telemetry to Local Backend (if Wi-Fi connected)
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(BACKEND_URL);
    http.addHeader("Content-Type", "application/json");
    JsonDocument doc;
    doc["p_watts"] = p;
    doc["v_rms"] = v;
    doc["i_rms"] = i;
    doc["pf"] = pf;
    doc["occupancy_mode"] = present ? "moving" : "vacant";
    doc["fsm_state"] = fsmLabel(fsmState);
    String body;
    serializeJson(doc, body);
    http.POST(body);
    http.end();
  }
}
