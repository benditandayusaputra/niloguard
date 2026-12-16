/*
 * NiloGuard: pengecek kabel TSOP38238, tanpa library
 *
 * Setiap 2 detik melaporkan kondisi kaki OUT TSOP di D15, dan LED menyala
 * sebentar setiap ada sinyal IR apa pun. Serial Monitor: 115200.
 *
 * Cara kerjanya: TSOP punya resistor pull-up di dalam (OUT ke VS). Kalau OUT
 * terhubung dan VS mendapat daya, D15 akan naik sendiri ke HIGH.
 */

#include <Arduino.h>

const uint8_t PIN_TSOP      = 15;
const uint8_t PIN_LED       = 18;
const uint8_t PIN_LED_BOARD = 2;

volatile uint32_t pulsa = 0;
void IRAM_ATTR hitungPulsa() { pulsa++; }

void setLed(bool nyala) {
  digitalWrite(PIN_LED, nyala ? HIGH : LOW);
  digitalWrite(PIN_LED_BOARD, nyala ? HIGH : LOW);
}

// Hitung berapa kali dari 20 pembacaan D15 bernilai HIGH.
int bacaHigh() {
  int n = 0;
  for (int i = 0; i < 20; i++) {
    n += digitalRead(PIN_TSOP);
    delayMicroseconds(50);
  }
  return n;
}

void cekSambungan() {
  detachInterrupt(digitalPinToInterrupt(PIN_TSOP));

  pinMode(PIN_TSOP, INPUT_PULLUP);
  delay(2);
  bool tertahanLow = bacaHigh() < 10;

  // Kosongkan muatan sisa di kabel, lalu lepas: hanya pull-up milik TSOP yang bisa menaikkannya.
  pinMode(PIN_TSOP, INPUT_PULLDOWN);
  delay(2);
  pinMode(PIN_TSOP, INPUT);
  delayMicroseconds(200);
  bool naikSendiri = bacaHigh() > 15;

  if (tertahanLow)      Serial.println("[CEK] D15 tertahan LOW: OUT tersambung ke GND, atau urutan kaki salah");
  else if (naikSendiri) Serial.println("[CEK] TSOP terhubung dan dapat daya. Tekan remote");
  else                  Serial.println("[CEK] TSOP TIDAK terdeteksi: kabel D15 lepas, atau VS / GND belum dapat daya");

  pinMode(PIN_TSOP, INPUT_PULLUP);
  delay(2);
  pulsa = 0;
  attachInterrupt(digitalPinToInterrupt(PIN_TSOP), hitungPulsa, FALLING);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_LED_BOARD, OUTPUT);
  for (int i = 0; i < 3; i++) {
    setLed(true);
    delay(200);
    setLed(false);
    delay(200);
  }
  Serial.println("\n[CEK] mulai");
  cekSambungan();
}

void loop() {
  static uint32_t cekAt = millis();
  static uint32_t ledAt = 0;

  // Satu tekanan remote menghasilkan puluhan pulsa. Di bawah 10 dianggap gangguan.
  if (pulsa >= 10) {
    setLed(true);
    ledAt = millis();
    delay(150);  // tunggu sisa sinyalnya selesai
    Serial.printf("[CEK] SINYAL IR MASUK: %lu pulsa\n", (unsigned long)pulsa);
    pulsa = 0;
    cekAt = millis();
  }
  if (ledAt != 0 && millis() - ledAt > 400) {
    setLed(false);
    ledAt = 0;
  }
  if (millis() - cekAt >= 2000) {
    cekAt = millis();
    cekSambungan();
  }
}
