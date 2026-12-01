/**
 * NiloGuard AIoT — Wokwi ESP32 Interactive Circuit Simulation
 * Copy diagram.json, sketch.ino, and libraries.txt into https://wokwi.com/projects/new/esp32
 *
 * Interactive Controls in Wokwi:
 *  - Potentiometer 1 (GPIO34): Simulated AC Split Load (0..950 W; >850 W = Compressor Fault!)
 *  - Potentiometer 2 (GPIO35): Simulated Utility/Lighting Load (0..450 W)
 *  - Slide Switch   (GPIO27): HLK-LD2410 mmWave Occupancy (HIGH = Present, LOW = Vacant)
 *  - Red Pushbutton (GPIO4) : Hold to simulate IR Obstruction (triggers NILM retry & escalation!)
 *  - Green LED      (GPIO2) : Essential Fridge Load (115 W — ALWAYS PROTECTED)
 *  - Blue LED       (GPIO14): 38kHz IR Blaster TX pulse
 *  - Red LED        (GPIO18): Escalation / Anomaly Alert
 *  - Relay 1 & 2 (GPIO32/33): Non-Essential Lighting & Utility Zone Cutoffs
 */

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

constexpr uint8_t PIN_POT_AC      = 34;
constexpr uint8_t PIN_POT_UTIL    = 35;
constexpr uint8_t PIN_MMWAVE      = 27;
constexpr uint8_t PIN_IR_BLOCK    = 4;
constexpr uint8_t PIN_RELAY_Z1    = 32;
constexpr uint8_t PIN_RELAY_Z2    = 33;
constexpr uint8_t PIN_LED_IR      = 14;
constexpr uint8_t PIN_LED_FRIDGE  = 2;
constexpr uint8_t PIN_LED_ALERT   = 18;

constexpr float         FRIDGE_ESSENTIAL_W = 115.0f;
constexpr unsigned long GRACE_MS           = 4000;
constexpr unsigned long VERIFY_WINDOW_MS   = 2500;
constexpr uint8_t       MAX_RETRIES        = 2;

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

enum State { MONITORING, GRACE, VERIFY_IR, RETRY_IR, SAVED_OK, ESCALATED };
State state = MONITORING;

bool acAutoShed = false;
bool relaysClosed = true;
unsigned long vacantSince = 0;
unsigned long irSentAt = 0;
float pBeforeIr = 0.0f;
uint8_t retries = 0;

const char* stateStr(State s) {
  switch (s) {
    case MONITORING: return "MONITOR";
    case GRACE:      return "GRACE";
    case VERIFY_IR:  return "CHK_dP";
    case RETRY_IR:   return "RETRY!";
    case SAVED_OK:   return "SAVED";
    case ESCALATED:  return "BLOCKED";
  }
  return "?";
}

void pulseIrLed() {
  for (int i = 0; i < 4; i++) {
    digitalWrite(PIN_LED_IR, HIGH);
    delay(40);
    digitalWrite(PIN_LED_IR, LOW);
    delay(35);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_MMWAVE, INPUT);
  pinMode(PIN_IR_BLOCK, INPUT_PULLUP);
  pinMode(PIN_RELAY_Z1, OUTPUT);
  pinMode(PIN_RELAY_Z2, OUTPUT);
  pinMode(PIN_LED_IR, OUTPUT);
  pinMode(PIN_LED_FRIDGE, OUTPUT);
  pinMode(PIN_LED_ALERT, OUTPUT);

  digitalWrite(PIN_LED_FRIDGE, HIGH); // Essential load ALWAYS protected
  digitalWrite(PIN_RELAY_Z1, HIGH);
  digitalWrite(PIN_RELAY_Z2, HIGH);

  Wire.begin(21, 22);
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  Serial.println("===========================================");
  Serial.println("NiloGuard AIoT — Wokwi Closed-Loop Simulator");
  Serial.println("===========================================");
}

void loop() {
  // Read simulated electrical loads
  float rawAcW   = (analogRead(PIN_POT_AC) / 4095.0f) * 980.0f;
  float rawUtilW = (analogRead(PIN_POT_UTIL) / 4095.0f) * 450.0f;

  bool mmWavePresent = (digitalRead(PIN_MMWAVE) == HIGH);
  bool irBlocked     = (digitalRead(PIN_IR_BLOCK) == LOW);

  float actualAcW   = acAutoShed ? 0.0f : rawAcW;
  float actualUtilW = relaysClosed ? rawUtilW : 0.0f;
  float totalP      = FRIDGE_ESSENTIAL_W + actualAcW + actualUtilW;

  // Lightweight Edge NILM Disaggregation + Compressor Fault Check
  bool nilmAcOn   = (actualAcW > 400.0f);
  bool nilmFault  = (actualAcW > 850.0f);
  bool nilmUtilOn = (actualUtilW > 45.0f);

  unsigned long now = millis();

  if (mmWavePresent) {
    vacantSince = 0;
    retries = 0;
    acAutoShed = false;
    relaysClosed = true;
    state = MONITORING;
  } else {
    if (vacantSince == 0) vacantSince = now;

    if (state == MONITORING || state == GRACE) {
      if (nilmAcOn || nilmUtilOn) {
        if (now - vacantSince < GRACE_MS) {
          state = GRACE;
        } else {
          relaysClosed = false;
          if (nilmAcOn) {
            pBeforeIr = totalP;
            irSentAt = now;
            retries = 0;
            pulseIrLed();
            if (!irBlocked) {
              acAutoShed = true;
              Serial.println("[IR_LOOP] Sent AC_OFF -> Verifying NILM ΔP...");
            } else {
              Serial.println("[IR_LOOP] Sent AC_OFF [OBSTRUCTED] -> Monitoring ΔP...");
            }
            state = VERIFY_IR;
          } else {
            state = SAVED_OK;
          }
        }
      }
    } else if (state == VERIFY_IR || state == RETRY_IR) {
      float dropW = pBeforeIr - totalP;
      if (!nilmAcOn && dropW > 350.0f) {
        Serial.printf("[IR_LOOP] CLOSED-LOOP VERIFIED! ΔP = -%.0fW (Kulkas Protected)\n", dropW);
        state = SAVED_OK;
      } else if (now - irSentAt >= VERIFY_WINDOW_MS) {
        if (retries < MAX_RETRIES) {
          retries++;
          state = RETRY_IR;
          irSentAt = now;
          pulseIrLed();
          if (!irBlocked) acAutoShed = true;
          Serial.printf("[IR_LOOP] NILM caught ΔP=0! Retrying AC_OFF (%u/%u)...\n", retries, MAX_RETRIES);
        } else {
          state = ESCALATED;
          Serial.println("[IR_LOOP] CRITICAL: IR Blocked after 2 retries -> Alert Escalated!");
        }
      }
    }
  }

  digitalWrite(PIN_RELAY_Z1, relaysClosed ? HIGH : LOW);
  digitalWrite(PIN_RELAY_Z2, relaysClosed ? HIGH : LOW);
  digitalWrite(PIN_LED_ALERT, (state == ESCALATED || nilmFault) ? HIGH : LOW);

  // Update Local 0.96" OLED Display
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.printf("NILOGUARD [%s]", stateStr(state));
  oled.drawLine(0, 10, 127, 10, SSD1306_WHITE);
  oled.setCursor(0, 15);
  oled.printf("P:%5.0fW  mmW:%s", totalP, mmWavePresent ? "YES" : "NO ");
  oled.setCursor(0, 27);
  oled.printf("AC:%s UTL:%s FRG:ON", nilmAcOn ? "ON" : "OF", nilmUtilOn ? "ON" : "OF");
  oled.setCursor(0, 39);
  oled.printf("RLY:%s IR_BLK:%s", relaysClosed ? "CLS" : "OPN", irBlocked ? "YES" : "NO");
  oled.setCursor(0, 52);
  if (nilmFault) {
    oled.print("FAULT: AC OVERLOAD!");
  } else {
    oled.printf("Retry:%u/%u ESS:SAFE", retries, MAX_RETRIES);
  }
  oled.display();

  Serial.printf("{\"p_w\":%.1f,\"mmwave\":%d,\"ac\":%d,\"util\":%d,\"fridge\":1,\"fsm\":\"%s\",\"fault\":%d}\n",
                totalP, mmWavePresent ? 1 : 0, nilmAcOn ? 1 : 0, nilmUtilOn ? 1 : 0, stateStr(state), nilmFault ? 1 : 0);
  delay(250);
}
