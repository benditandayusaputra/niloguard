// Salin file ini menjadi config_wifi.h, lalu isi. config_wifi.h tidak ikut ke GitHub.
#pragma once

const char *WIFI_SSID = "ISI_NAMA_WIFI";  // harus 2,4 GHz
const char *WIFI_PASS = "ISI_PASSWORD_WIFI";

// Nama laptop yang menjalankan backend. Cek di macOS: scutil --get LocalHostName
const char *LAPTOP_HOST = "ISI_NAMA_LAPTOP";

// Cadangan kalau nama laptop tidak ditemukan. Jangan 127.0.0.1.
const char *BACKEND_URL = "http://192.168.1.10:8000/api/device/sync";

// Alamat web di internet, tanpa garis miring di akhir. Kosongkan ("") kalau hanya memakai laptop.
const char *CLOUD_URL = "https://niloguard.benditandayusaputra.io";
// Kunci supaya hanya alat ini yang bisa mengirim data. Harus sama dengan DEVICE_KEY di server.
const char *DEVICE_KEY = "ISI_KUNCI_ALAT";
