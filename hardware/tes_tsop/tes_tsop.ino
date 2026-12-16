/*
 * NiloGuard: tes TSOP38238 dengan LED biasa
 *
 * Setiap tombol remote ditekan, LED berganti nyala / mati dan kodenya
 * tampil di Serial Monitor (115200). Remote apa saja bisa dipakai.
 *
 * TSOP38238 (kubah menghadap kamu, dari kiri):
 *   1 OUT -> D15     2 GND -> GND     3 VS -> 3V3
 * LED biasa:
 *   D18 -> resistor 1 kOhm -> kaki panjang LED, kaki pendek -> GND
 *   (330 atau 220 Ohm juga boleh, LED lebih terang)
 *
 * Library: IRremoteESP8266
 */

#include <Arduino.h>
#include <IRremoteESP8266.h>
#include <IRrecv.h>
#include <IRutils.h>

const uint8_t PIN_TSOP      = 15;
const uint8_t PIN_LED       = 18;
const uint8_t PIN_LED_BOARD = 2;   // LED bawaan di banyak ESP32 DevKit, ikut menyala

IRrecv irrecv(PIN_TSOP, 1024, 50, true);
decode_results hasil;

bool     ledNyala   = false;
bool     adaSinyal  = false;
uint32_t lowSejak   = 0;
uint32_t sinyalAt   = 0;
uint32_t tekanAt    = 0;

void setLed(bool nyala) {
  ledNyala = nyala;
  digitalWrite(PIN_LED, nyala ? HIGH : LOW);
  digitalWrite(PIN_LED_BOARD, nyala ? HIGH : LOW);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_LED_BOARD, OUTPUT);

  // Kedip 3 kali: memastikan LED terpasang benar sebelum menguji TSOP.
  for (int i = 0; i < 3; i++) {
    setLed(true);
    delay(200);
    setLed(false);
    delay(200);
  }

  irrecv.setUnknownThreshold(20);
  irrecv.enableIRIn(true);
  Serial.println("[TSOP] siap, arahkan remote lalu tekan tombol apa saja");
}

// OUT TSOP menjadi LOW saat menerima IR. Dipakai untuk membedakan
// "tidak ada sinyal sama sekali" dari "ada sinyal tapi kodenya gagal dibaca".
void cekSinyalMentah() {
  uint32_t now = millis();
  if (digitalRead(PIN_TSOP) == LOW) {
    if (lowSejak == 0) lowSejak = now;
    if (now - lowSejak >= 3) {
      adaSinyal = true;
      sinyalAt = now;
    }
  } else {
    lowSejak = 0;
  }
  if (adaSinyal && now - sinyalAt > 500) {
    adaSinyal = false;
    Serial.println("[TSOP] ada sinyal, tapi kodenya belum terbaca. Coba tekan lagi lebih dekat");
  }
}

void loop() {
  cekSinyalMentah();

  if (!irrecv.decode(&hasil)) return;
  adaSinyal = false;

  // Tombol yang ditahan mengirim kode ulangan, jadi dihitung satu kali saja.
  bool ulangan = hasil.repeat || millis() - tekanAt < 250;
  tekanAt = millis();
  if (!ulangan) {
    setLed(!ledNyala);
    Serial.printf("[TSOP] %s, kode 0x%s, %u durasi -> LED %s\n",
                  typeToString(hasil.decode_type).c_str(),
                  uint64ToString(hasil.value, 16).c_str(),
                  getCorrectedRawLength(&hasil),
                  ledNyala ? "NYALA" : "MATI");
  }
  irrecv.resume();
}
