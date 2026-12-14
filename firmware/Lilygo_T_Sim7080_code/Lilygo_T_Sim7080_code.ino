// =========================================================================
// Paws&Co. — Dual GPS (Satellite GNSS) + Bluetooth (BLE) Dog Tracker
// Hardware: LILYGO T-SIM7080G-S3 (ESP32-S3)
// Base Code: Copied & upgraded from C:\pegpeg\firmware\PetguguGPS\PetguguGPS.ino
//
// Arduino IDE Settings (LILYGO T-SIM7080G-S3):
//   - Board:            ESP32S3 Dev Module
//   - USB CDC On Boot:  Enabled
//   - Flash Size:       16MB (128Mb)
//   - Partition Scheme: 16M Flash (3MB APP/9.9MB FATFS) หรือ Huge APP (3MB No OTA)
//   - PSRAM:            OPI PSRAM
// =========================================================================

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <math.h>
#include <esp_task_wdt.h>

#if __has_include("secrets.h")
  #include "secrets.h"
#endif

#ifndef PAWS_BOX_QR_CODE
  #define PAWS_BOX_QR_CODE "PAWS-BOX-8842A"
#endif
#ifndef PAWS_DEVICE_ID
  #define PAWS_DEVICE_ID "dev_lilygo_01"
#endif
#ifndef PAWS_DEVICE_KEY
  #define PAWS_DEVICE_KEY "REPLACE_WITH_YOUR_IOT_DEVICE_KEY"
#endif
#ifndef PAWS_SERIAL_NUMBER
  #define PAWS_SERIAL_NUMBER "LILYGO-S3-7080-8842A"
#endif
#ifndef PAWS_WIFI_SSID
  #define PAWS_WIFI_SSID ""
#endif
#ifndef PAWS_WIFI_PASSWORD
  #define PAWS_WIFI_PASSWORD ""
#endif
#ifndef PAWS_API_BASE_URL
  #define PAWS_API_BASE_URL "https://your-deployment.vercel.app"
#endif
#ifndef PAWS_CELLULAR_APN
  #define PAWS_CELLULAR_APN "internet"
#endif
#ifndef PAWS_CELLULAR_USER
  #define PAWS_CELLULAR_USER ""
#endif
#ifndef PAWS_CELLULAR_PASS
  #define PAWS_CELLULAR_PASS ""
#endif

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <BLEScan.h>
#include <BLEAdvertisedDevice.h>

#define TINY_GSM_MODEM_SIM7080
#define TINY_GSM_RX_BUFFER 1024
#include <TinyGsmClient.h>

// =========================================================================
// 1. รหัสเชื่อมต่อบอร์ดกับเว็บ Paws&Co. (โหลดจาก secrets.h ที่ไม่ commit ขึ้น Git)
// =========================================================================
static const char* FIRMWARE_VERSION = "2.2.0-paws-stable";

static const char* BOX_QR_CODE      = PAWS_BOX_QR_CODE;
static const char* DEVICE_ID        = PAWS_DEVICE_ID;
static const char* DEVICE_KEY       = PAWS_DEVICE_KEY;
static const char* SERIAL_NUMBER    = PAWS_SERIAL_NUMBER;

// =========================================================================
// 2. ตั้งค่าการเชื่อมต่อเว็บ Paws&Co. (Wi-Fi + Cellular Fallback + HTTPS)
// =========================================================================
static const bool  USE_WIFI_UPLINK      = true;
static const char* WIFI_SSID            = PAWS_WIFI_SSID;
static const char* WIFI_PASSWORD        = PAWS_WIFI_PASSWORD;

static const char* API_BASE_URL         = PAWS_API_BASE_URL;
static const char* API_LOCATION_PATH    = "/api/iot/location";
static const char* API_HEARTBEAT_PATH   = "/api/iot/heartbeat";
static const char* API_CONFIG_PATH      = "/api/iot/config";

// การตั้งค่าซิมมือถือ (ตั้งเป็น true เมื่อใส่ซิม NB-IoT/Cat-M1 ออกไปใช้งานนอกบ้านที่ไม่มี Wi-Fi)
static const bool  USE_CELLULAR_FALLBACK = false;
static const char* CELLULAR_APN          = PAWS_CELLULAR_APN;
static const char* CELLULAR_USER         = PAWS_CELLULAR_USER;
static const char* CELLULAR_PASS         = PAWS_CELLULAR_PASS;

// =========================================================================
// 3. ตั้งค่าระบบ Bluetooth (BLE Beacon + Indoor Anchor Positioning)
// =========================================================================
static const char* BLE_BEACON_NAME      = "PawsCo-8842A";
static const char* BLE_SERVICE_UUID     = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
static const char* BLE_CHAR_PAIR_UUID   = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
static const char* BLE_CHAR_LOC_UUID    = "beb5483e-36e1-4688-b7f5-ea07361b26a9";
static const char* BLE_CHAR_CMD_UUID    = "beb5483e-36e1-4688-b7f5-ea07361b26aa";
static const int   BLE_SCAN_DURATION_S  = 2;
static const float BLE_PATH_LOSS_EXP    = 2.5f;  // สภาพแวดล้อมในอาคาร (2.0 = โล่ง, 2.5-3.0 = ในบ้าน)

struct BleAnchor {
  const char* name;         // ชื่อจุดอ้างอิงในบ้าน เช่น ห้องนั่งเล่น / ประตูหน้าบ้าน
  const char* macAddress;   // MAC ของ Bluetooth Beacon/Router/มือถือ (ตัวพิมพ์เล็ก หรือ "" ถ้าจับจากชื่อ)
  const char* namePrefix;   // คำขึ้นต้นชื่อ BLE ที่ต้องการจับ (เช่น "PawsAnchor-" หรือ "" ถ้าจับจาก MAC)
  double      latitude;     // พิกัดละติจูดของจุดอ้างอิง Bluetooth นี้
  double      longitude;    // พิกัดลองจิจูดของจุดอ้างอิง Bluetooth นี้
  int         txPowerAt1m;  // ค่า RSSI มาตรฐานที่ระยะ 1 เมตร (ปกติประมาณ -59 dBm)
};

// รายชื่อจุดอ้างอิง Bluetooth สำหรับระบุตำแหน่งภายในอาคารเมื่อรับสัญญาณดาวเทียม GPS ไม่ได้
// (สามารถเพิ่ม/แก้ MAC Address หรือชื่ออุปกรณ์ Bluetooth ที่บ้านได้เลย)
static const BleAnchor KNOWN_BLE_ANCHORS[] = {
  { "Home-Base-Anchor", "", "PawsAnchor", 13.802720, 100.308128, -59 },
  { "Living-Room-Hub",  "", "PawsHome",   13.802820, 100.308210, -59 },
};
static const size_t KNOWN_BLE_ANCHOR_COUNT = sizeof(KNOWN_BLE_ANCHORS) / sizeof(KNOWN_BLE_ANCHORS[0]);

// =========================================================================
// 4. LILYGO T-SIM7080G-S3 Pin & AXP2101 PMU (อ้างอิงจากโค้ดบอร์ดเดิม PetguguGPS.ino)
// =========================================================================
static constexpr int I2C_SDA_PIN   = 15;
static constexpr int I2C_SCL_PIN   = 7;
static constexpr int MODEM_PWR_PIN = 41;
static constexpr int MODEM_RX_PIN  = 4;
static constexpr int MODEM_TX_PIN  = 5;

TinyGsm modem(Serial1);

static constexpr uint8_t PMU_ADDRESS            = 0x34;
static constexpr uint8_t PMU_STATUS1_REG        = 0x00;
static constexpr uint8_t PMU_CHIP_ID_REG        = 0x03;
static constexpr uint8_t PMU_EXPECTED_CHIP_ID   = 0x4A;
static constexpr uint8_t PMU_COMMON_CFG_REG     = 0x18;
static constexpr uint8_t PMU_ADC_CHANNEL_CTRL   = 0x30;
static constexpr uint8_t PMU_VBAT_H_REG         = 0x34; // AXP2101 14-bit VBAT ADC MSB (1 mV/LSB)
static constexpr uint8_t PMU_VBAT_L_REG         = 0x35; // AXP2101 14-bit VBAT ADC LSB
static constexpr uint8_t PMU_BATT_DET_CTRL_REG  = 0x68;
static constexpr uint8_t PMU_DC_ONOFF_CTRL      = 0x80;
static constexpr uint8_t PMU_DC3_VOLTAGE_CTRL   = 0x84;
static constexpr uint8_t PMU_LDO_ONOFF_CTRL     = 0x90;
static constexpr uint8_t PMU_BLDO2_VOLTAGE_CTRL = 0x97;
static constexpr uint8_t PMU_BATT_PERCENT_REG   = 0xA4;

// =========================================================================
// 5. ตัวแปรสถานะ GPS, Bluetooth, Telemetry และ Config จากเว็บ
// =========================================================================
float latitude          = 0;
float longitude         = 0;
float speedKmhRaw       = 0; // SIM7080G AT+CGNSINF speed is already in km/h
float altitudeMeters    = 0;
float gpsHdop           = 0; // TinyGSM maps +CGNSINF HDOP to the accuracy pointer
int   satellitesVisible = 0;
int   satellitesUsed    = 0;
int   gpsYear           = 0;
int   gpsMonth          = 0;
int   gpsDay            = 0;
int   gpsHour           = 0;
int   gpsMinute         = 0;
int   gpsSecond         = 0;

static constexpr size_t MAX_REPORTED_BLE_DEVICES = 8;
static constexpr size_t MAX_REPORTED_WIFI_APS    = 8;

struct ScannedBleDevice {
  String mac;
  String name;
  int    rssi = -127;
};

struct ScannedWifiAp {
  String bssid;
  String ssid;
  int    rssi    = -127;
  int    channel = 1;
};

struct BleScanSummary {
  bool             matchedAnchor           = false;
  String           anchorName              = "";
  String           anchorMac               = "";
  int              anchorRssi              = -127;
  double           anchorLatitude          = 0.0;
  double           anchorLongitude         = 0.0;
  int              strongestRssi           = -127;
  String           strongestMac            = "";
  String           strongestName           = "";
  float            estimatedDistanceMeters = 0.0f;
  int              nearbyDevicesCount      = 0;
  size_t           topDevicesCount         = 0;
  ScannedBleDevice topDevices[MAX_REPORTED_BLE_DEVICES];
};

struct WifiScanSummary {
  size_t        apCount = 0;
  ScannedWifiAp aps[MAX_REPORTED_WIFI_APS];
};

struct ServerConfig {
  uint32_t updateIntervalSeconds    = 10;
  uint32_t heartbeatIntervalSeconds = 60;
  bool     powerSaveMode            = false;
  bool     sosActive                = false;
};

Preferences        prefs;
portMUX_TYPE       configMux           = portMUX_INITIALIZER_UNLOCKED;
uint32_t           bootCount           = 0;
uint32_t           sequenceNumber      = 0;
ServerConfig       serverConfig;
bool               pmuReady            = false;
bool               modemReady          = false;
bool               gpsEnabled          = false;
unsigned long      lastCycleMillis     = 0;
unsigned long      lastHeartbeatMillis = 0;
unsigned long      lastBleScanMillis   = 0;
unsigned long      lastWifiScanMillis  = 0;
BleScanSummary     lastBleSummary;
WifiScanSummary    lastWifiSummary;

// BLE Objects
BLEServer*         bleServer         = nullptr;
BLECharacteristic* blePairChar       = nullptr;
BLECharacteristic* bleLocChar        = nullptr;
BLECharacteristic* bleCmdChar        = nullptr;
BLEScan*           bleScanner        = nullptr;
volatile bool      bleClientConnected = false;
String             boardBleMac       = "";

// Sanitize BLE names & Wi-Fi SSIDs to printable ASCII/UTF-8 within maxLen (prevents Zod 422 DoS)
String sanitizeLabel(const String& raw, size_t maxLen = 64) {
  String out;
  out.reserve(min(raw.length(), maxLen));
  for (size_t i = 0; i < raw.length() && out.length() < maxLen; i++) {
    uint8_t c = (uint8_t)raw[i];
    if (c >= 0x20 && c <= 0x7E) {
      out += (char)c;
    }
  }
  out.trim();
  return out;
}

bool readPmuRegister16(uint8_t reg, uint8_t& highByte, uint8_t& lowByte) {
  Wire.beginTransmission(PMU_ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(PMU_ADDRESS, (uint8_t)2) != 2) return false;
  highByte = Wire.read();
  lowByte  = Wire.read();
  return true;
}

// =========================================================================
// 6. ฟังก์ชันจัดการ AXP2101 PMU (คงโครงสร้างเดิมจาก PetguguGPS.ino + อ่านค่าแบต)
// =========================================================================
bool readPmuRegister(uint8_t reg, uint8_t &value) {
  Wire.beginTransmission(PMU_ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(PMU_ADDRESS, (uint8_t)1) != 1) return false;
  value = Wire.read();
  return true;
}

bool writePmuRegister(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(PMU_ADDRESS);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool updatePmuRegister(uint8_t reg, uint8_t clearMask, uint8_t setMask) {
  uint8_t value = 0;
  if (!readPmuRegister(reg, value)) return false;
  value = (value & ~clearMask) | setMask;
  return writePmuRegister(reg, value);
}

bool configurePmu() {
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);

  uint8_t chipId = 0;
  if (!readPmuRegister(PMU_CHIP_ID_REG, chipId)) return false;
  if ((chipId & 0xCF) != PMU_EXPECTED_CHIP_ID) {
    Serial.print("Unexpected PMU chip ID: 0x");
    Serial.println(chipId, HEX);
    return false;
  }

  // Disable DC3 before changing its voltage.
  if (!updatePmuRegister(PMU_DC_ONOFF_CTRL, bit(2), 0)) return false;
  delay(200);

  // DC3 = 3000 mV (AXP2101 register value 0x66) สำหรับเลี้ยงโมเด็ม SIM7080G
  uint8_t dc3Voltage = 0;
  if (!readPmuRegister(PMU_DC3_VOLTAGE_CTRL, dc3Voltage)) return false;
  if (!writePmuRegister(PMU_DC3_VOLTAGE_CTRL, (dc3Voltage & 0x80) | 0x66)) return false;
  if (!updatePmuRegister(PMU_DC_ONOFF_CTRL, 0, bit(2))) return false;

  // BLDO2 = 3300 mV (AXP2101 register value 0x1C) สำหรับเลี้ยงเสา GNSS Active Antenna
  uint8_t bldo2Voltage = 0;
  if (!readPmuRegister(PMU_BLDO2_VOLTAGE_CTRL, bldo2Voltage)) return false;
  if (!writePmuRegister(PMU_BLDO2_VOLTAGE_CTRL, (bldo2Voltage & 0xE0) | 0x1C)) return false;
  if (!updatePmuRegister(PMU_LDO_ONOFF_CTRL, 0, bit(5))) return false;

  // Enable AXP2101 battery detection (REG 0x68 bit 0) & fuel gauge (REG 0x18 bit 3)
  updatePmuRegister(PMU_BATT_DET_CTRL_REG, 0, bit(0));
  updatePmuRegister(PMU_COMMON_CFG_REG, 0, bit(3));

  // Disable TS-pin measurement (ไม่มี NTC sensor) และเปิด Battery Voltage ADC (bit 0)
  return updatePmuRegister(PMU_ADC_CHANNEL_CTRL, bit(1), bit(0));
}

float readBatteryVoltage() {
  if (!pmuReady) return -1.0f;
  uint8_t highByte = 0, lowByte = 0;
  if (!readPmuRegister16(PMU_VBAT_H_REG, highByte, lowByte)) return -1.0f;
  uint16_t mv = ((uint16_t)(highByte & 0x3F) << 8) | lowByte;
  if (mv < 2500 || mv > 4600) return -1.0f;
  return (float)mv / 1000.0f;
}

int readBatteryPercent() {
  if (!pmuReady) return -1;
  uint8_t status1 = 0;
  bool battPresent = readPmuRegister(PMU_STATUS1_REG, status1) && ((status1 & bit(3)) != 0);
  uint8_t pct = 0;
  if (battPresent && readPmuRegister(PMU_BATT_PERCENT_REG, pct) && pct <= 100) {
    return (int)pct;
  }
  // Fallback estimation from real VBAT ADC reading (3.30V = 0%, 4.20V = 100%)
  float v = readBatteryVoltage();
  if (v < 0.0f) return -1;
  int est = (int)((v - 3.30f) / (4.20f - 3.30f) * 100.0f);
  return constrain(est, 0, 100);
}

void pulseModemPowerKey() {
  digitalWrite(MODEM_PWR_PIN, LOW);
  delay(100);
  digitalWrite(MODEM_PWR_PIN, HIGH);
  delay(1000);
  digitalWrite(MODEM_PWR_PIN, LOW);
}

// =========================================================================
// 7. ระบบ Bluetooth Low Energy (BLE Server + Proximity & Indoor Scanner)
// =========================================================================
class PawsBleServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    bleClientConnected = true;
    Serial.println("[BLE] Client connected (มือถือ/เว็บเชื่อมต่อ Bluetooth แล้ว)");
  }

  void onDisconnect(BLEServer* pServer) override {
    bleClientConnected = false;
    Serial.println("[BLE] Client disconnected — restarting advertising...");
    BLEDevice::startAdvertising();
  }
};

class PawsBleCmdCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    String cmd = String(pCharacteristic->getValue().c_str());
    cmd.trim();
    cmd.toUpperCase();
    Serial.print("[BLE CMD] Received: ");
    Serial.println(cmd);

    if (cmd == "SOS_ON") {
      taskENTER_CRITICAL(&configMux);
      serverConfig.sosActive = true;
      taskEXIT_CRITICAL(&configMux);
      Serial.println("[BLE CMD] SOS Mode ACTIVATED via Bluetooth!");
    } else if (cmd == "SOS_OFF") {
      taskENTER_CRITICAL(&configMux);
      serverConfig.sosActive = false;
      taskEXIT_CRITICAL(&configMux);
      Serial.println("[BLE CMD] SOS Mode CLEARED via Bluetooth!");
    } else if (cmd == "PING") {
      Serial.println("[BLE CMD] PONG — Collar is nearby!");
    }
  }
};

float estimateBleDistanceMeters(int rssi, int txPowerAt1m = -59) {
  if (rssi >= 0 || rssi <= -120) return 0.0f;
  float ratio = ((float)(txPowerAt1m - rssi)) / (10.0f * BLE_PATH_LOSS_EXP);
  float dist = powf(10.0f, ratio);
  return constrain(dist, 0.2f, 150.0f);
}

void initBluetooth() {
  BLEDevice::init(BLE_BEACON_NAME);
  BLEDevice::setMTU(256); // Prevent 20-byte ATT notification truncation on JSON telemetry
  boardBleMac = String(BLEDevice::getAddress().toString().c_str());
  boardBleMac.toUpperCase();

  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new PawsBleServerCallbacks());

  BLEService* service = bleServer->createService(BLE_SERVICE_UUID);

  // Characteristic 1: ข้อมูลรหัสเชื่อมต่อ / QR Pairing Info
  blePairChar = service->createCharacteristic(
    BLE_CHAR_PAIR_UUID,
    BLECharacteristic::PROPERTY_READ
  );
  JsonDocument pairDoc;
  pairDoc["boxCode"]         = BOX_QR_CODE;
  pairDoc["deviceId"]        = DEVICE_ID;
  pairDoc["serialNumber"]    = SERIAL_NUMBER;
  pairDoc["beaconName"]      = BLE_BEACON_NAME;
  pairDoc["bleMac"]          = boardBleMac;
  pairDoc["firmwareVersion"] = FIRMWARE_VERSION;
  String pairJson;
  serializeJson(pairDoc, pairJson);
  blePairChar->setValue(pairJson.c_str());

  // Characteristic 2: พิกัดและสถานะล่าสุดแบบ Real-time Notify
  bleLocChar = service->createCharacteristic(
    BLE_CHAR_LOC_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  bleLocChar->addDescriptor(new BLE2902());
  bleLocChar->setValue("{\"status\":\"BOOTING\"}");

  // Characteristic 3: รับคำสั่งควบคุมระยะใกล้ผ่าน Bluetooth
  bleCmdChar = service->createCharacteristic(
    BLE_CHAR_CMD_UUID,
    BLECharacteristic::PROPERTY_WRITE
  );
  bleCmdChar->setCallbacks(new PawsBleCmdCallbacks());

  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(BLE_SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->setMinPreferred(0x06);
  advertising->setMinPreferred(0x12);
  BLEDevice::startAdvertising();

  // ตั้งค่า BLE Scanner สำหรับสแกนหาจุดอ้างอิง Bluetooth ในอาคาร (30% duty cycle for Wi-Fi coexistence & battery)
  bleScanner = BLEDevice::getScan();
  bleScanner->setActiveScan(true);
  bleScanner->setInterval(100);
  bleScanner->setWindow(30);

  Serial.print("[BLE] Ready & Advertising as: ");
  Serial.print(BLE_BEACON_NAME);
  Serial.print(" | MAC: ");
  Serial.println(boardBleMac);
}

BleScanSummary scanBluetoothPosition() {
  BleScanSummary summary;
  if (!bleScanner) return summary;

  BLEScanResults results = bleScanner->start(BLE_SCAN_DURATION_S, false);
  summary.nearbyDevicesCount = results.getCount();

  int bestAnchorRssi = -127;

  for (int i = 0; i < summary.nearbyDevicesCount; i++) {
    BLEAdvertisedDevice dev = results.getDevice(i);
    int rssi = constrain(dev.getRSSI(), -120, 20);
    String mac = String(dev.getAddress().toString().c_str());
    mac.toLowerCase();
    String devName = sanitizeLabel(String(dev.getName().c_str()), 64);

    if (rssi > summary.strongestRssi) {
      summary.strongestRssi = rssi;
      summary.strongestMac  = mac;
      summary.strongestName = devName.length() > 0 ? devName : mac;
    }

    // เก็บรายชื่ออุปกรณ์ BLE ที่สัญญาณแรงที่สุด (สูงสุด 8 ตัว) เพื่อส่งขึ้นเซิร์ฟเวอร์ระบุตำแหน่งในอาคารอัตโนมัติ
    if (rssi > -105) {
      size_t insertIdx = summary.topDevicesCount;
      if (summary.topDevicesCount < MAX_REPORTED_BLE_DEVICES) {
        summary.topDevicesCount++;
      } else {
        int weakestIdx = -1;
        int weakestRssi = 0;
        for (size_t k = 0; k < MAX_REPORTED_BLE_DEVICES; k++) {
          if (weakestIdx < 0 || summary.topDevices[k].rssi < weakestRssi) {
            weakestRssi = summary.topDevices[k].rssi;
            weakestIdx = (int)k;
          }
        }
        if (weakestIdx >= 0 && rssi > weakestRssi) {
          insertIdx = (size_t)weakestIdx;
        } else {
          insertIdx = MAX_REPORTED_BLE_DEVICES;
        }
      }
      if (insertIdx < MAX_REPORTED_BLE_DEVICES) {
        summary.topDevices[insertIdx].mac  = mac;
        summary.topDevices[insertIdx].name = devName;
        summary.topDevices[insertIdx].rssi = rssi;
      }
    }

    // เทียบกับตารางจุดอ้างอิง Bluetooth (Known BLE Anchors)
    for (size_t a = 0; a < KNOWN_BLE_ANCHOR_COUNT; a++) {
      const BleAnchor& anchor = KNOWN_BLE_ANCHORS[a];
      bool macMatch = (strlen(anchor.macAddress) > 0 && mac.equalsIgnoreCase(anchor.macAddress));
      bool nameMatch = (strlen(anchor.namePrefix) > 0 && devName.startsWith(anchor.namePrefix));

      if ((macMatch || nameMatch) && rssi > bestAnchorRssi) {
        bestAnchorRssi                  = rssi;
        summary.matchedAnchor           = true;
        summary.anchorName              = anchor.name;
        summary.anchorMac               = mac;
        summary.anchorRssi              = rssi;
        summary.anchorLatitude          = anchor.latitude;
        summary.anchorLongitude         = anchor.longitude;
        summary.estimatedDistanceMeters = estimateBleDistanceMeters(rssi, anchor.txPowerAt1m);
      }
    }
  }

  if (!summary.matchedAnchor && summary.strongestRssi > -120) {
    summary.estimatedDistanceMeters = estimateBleDistanceMeters(summary.strongestRssi, -59);
  }

  bleScanner->clearResults();
  return summary;
}

WifiScanSummary scanNearbyWifiAccessPoints() {
  WifiScanSummary summary;
  WiFi.mode(WIFI_STA);
  int count = WiFi.scanNetworks(false, true, false, 150);
  if (count <= 0) {
    WiFi.scanDelete();
    return summary;
  }

  for (int i = 0; i < count; i++) {
    int rssi = WiFi.RSSI(i);
    if (rssi <= -100 || rssi >= 0) continue;

    String bssid = WiFi.BSSIDstr(i);
    bssid.toLowerCase();
    if (bssid.length() < 11) continue;

    String ssid = WiFi.SSID(i);
    int channel = WiFi.channel(i);

    size_t insertIdx = summary.apCount;
    if (summary.apCount < MAX_REPORTED_WIFI_APS) {
      summary.apCount++;
    } else {
      int weakestIdx = -1;
      int weakestRssi = 0;
      for (size_t k = 0; k < MAX_REPORTED_WIFI_APS; k++) {
        if (weakestIdx < 0 || summary.aps[k].rssi < weakestRssi) {
          weakestRssi = summary.aps[k].rssi;
          weakestIdx = (int)k;
        }
      }
      if (weakestIdx >= 0 && rssi > weakestRssi) {
        insertIdx = (size_t)weakestIdx;
      } else {
        insertIdx = MAX_REPORTED_WIFI_APS;
      }
    }

    if (insertIdx < MAX_REPORTED_WIFI_APS) {
      summary.aps[insertIdx].bssid   = bssid;
      summary.aps[insertIdx].ssid    = ssid;
      summary.aps[insertIdx].rssi    = rssi;
      summary.aps[insertIdx].channel = channel;
    }
  }

  WiFi.scanDelete();
  return summary;
}

bool isReliableSatelliteFix(int satsUsed, float altMeters, float hdopVal) {
  if (altMeters < -30.0f || altMeters > 6000.0f) return false;
  if (satsUsed < 4) return false; // Strictly reject 0..3 satellites
  if (hdopVal > 8.0f) return false; // HDOP > 8 indicates severe multipath/cold-start error
  return true;
}

void updateBleTelemetryCharacteristic(
    const char* locationSource,
    double lat,
    double lon,
    bool hasPosition,
    int batteryPct,
    const BleScanSummary& ble) {
  if (!bleLocChar) return;

  JsonDocument doc;
  doc["deviceId"]       = DEVICE_ID;
  doc["boxCode"]        = BOX_QR_CODE;
  doc["locationSource"] = locationSource;
  doc["hasPosition"]    = hasPosition;
  if (hasPosition) {
    doc["latitude"]  = lat;
    doc["longitude"] = lon;
  }
  doc["satellites"]     = satellitesUsed;
  doc["batteryLevel"]   = batteryPct;
  doc["bleNearby"]      = ble.nearbyDevicesCount;
  if (ble.matchedAnchor) {
    doc["bleAnchor"]   = ble.anchorName;
    doc["bleDistance"] = ble.estimatedDistanceMeters;
  }

  String json;
  serializeJson(doc, json);
  bleLocChar->setValue(json.c_str());
  if (bleClientConnected) {
    bleLocChar->notify();
  }
}

// =========================================================================
// 8. ฟังก์ชันจัดการ Wi-Fi / Cellular และส่งข้อมูลเข้าเว็บ Paws&Co.
// =========================================================================
String nextMessageId() {
  // Keep sequenceNumber in RAM (bootCount persisted once per reboot guarantees uniqueness without NVS flash wear)
  sequenceNumber++;
  char buf[96];
  snprintf(buf, sizeof(buf), "%s-boot%lu-%lu",
           DEVICE_ID, (unsigned long)bootCount, (unsigned long)sequenceNumber);
  return String(buf);
}

bool ensureWiFiConnected() {
  if (!USE_WIFI_UPLINK || strlen(WIFI_SSID) == 0) return false;
  if (WiFi.status() == WL_CONNECTED) return true;

  Serial.print("[WIFI] Connecting to ");
  Serial.print(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long started = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - started < 12000) {
    delay(400);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WIFI] Connected! IP: ");
    Serial.println(WiFi.localIP());
    return true;
  }
  Serial.println("[WIFI] Connection failed.");
  return false;
}

int getWifiSignalPercent() {
  if (WiFi.status() != WL_CONNECTED) return 0;
  int rssi = WiFi.RSSI();
  return constrain(map(rssi, -100, -45, 0, 100), 0, 100);
}

void applyServerConfigFromResponse(const String& responseBody) {
  JsonDocument doc;
  if (deserializeJson(doc, responseBody) != DeserializationError::Ok) {
    return;
  }
  if (!doc["success"].as<bool>()) return;

  JsonObject cfg = doc["data"]["config"];
  if (!cfg.isNull()) {
    taskENTER_CRITICAL(&configMux);
    if (!cfg["updateIntervalSeconds"].isNull()) {
      serverConfig.updateIntervalSeconds = cfg["updateIntervalSeconds"].as<uint32_t>();
    }
    if (!cfg["heartbeatIntervalSeconds"].isNull()) {
      serverConfig.heartbeatIntervalSeconds = cfg["heartbeatIntervalSeconds"].as<uint32_t>();
    }
    if (!cfg["powerSaveMode"].isNull()) {
      serverConfig.powerSaveMode = cfg["powerSaveMode"].as<bool>();
    }
    if (!cfg["sosActive"].isNull()) {
      serverConfig.sosActive = cfg["sosActive"].as<bool>();
    }
    ServerConfig snapshot = serverConfig;
    taskEXIT_CRITICAL(&configMux);

    Serial.printf("[SYNC] Interval=%lus | Heartbeat=%lus | PowerSave=%s | SOS=%s\n",
                  (unsigned long)snapshot.updateIntervalSeconds,
                  (unsigned long)snapshot.heartbeatIntervalSeconds,
                  snapshot.powerSaveMode ? "ON" : "OFF",
                  snapshot.sosActive ? "ACTIVE" : "OFF");
  }
}

bool postJsonViaWiFi(const char* path, const String& payload, String& responseOut) {
  if (!ensureWiFiConnected()) return false;

  String fullUrl = String(API_BASE_URL) + String(path);
  int code = -1;

  if (fullUrl.startsWith("https://")) {
    WiFiClientSecure* secureClient = new WiFiClientSecure();
    if (!secureClient) return false;
    secureClient->setInsecure(); // สำหรับต้นแบบ; Production ควรใส่ Root CA
    {
      HTTPClient http;
      if (http.begin(*secureClient, fullUrl)) {
        http.setTimeout(10000);
        http.addHeader("Content-Type", "application/json");
        http.addHeader("X-Device-Key", DEVICE_KEY);
        code = http.POST(payload);
        if (code > 0) {
          responseOut = http.getString();
        }
        http.end();
      }
    } // ทำลาย HTTPClient ก่อนลบ secureClient เสมอ (ป้องกัน Use-After-Free)
    delete secureClient;
  } else {
    WiFiClient client;
    HTTPClient http;
    if (http.begin(client, fullUrl)) {
      http.setTimeout(10000);
      http.addHeader("Content-Type", "application/json");
      http.addHeader("X-Device-Key", DEVICE_KEY);
      code = http.POST(payload);
      if (code > 0) {
        responseOut = http.getString();
      }
      http.end();
    }
  }

  Serial.printf("[HTTP/WiFi] POST %s -> %d\n", path, code);
  if (code == 200) {
    applyServerConfigFromResponse(responseOut);
    return true;
  }
  if (responseOut.length() > 0) {
    Serial.println(responseOut);
  }
  return false;
}

// แยก host & port จาก API_BASE_URL สำหรับส่งผ่าน SIM7080G Cellular (HTTP)
bool parseHttpBaseUrl(String& hostOut, uint16_t& portOut, bool& isHttpsOut) {
  String url = String(API_BASE_URL);
  isHttpsOut = url.startsWith("https://");
  int startIdx = url.indexOf("://");
  if (startIdx < 0) return false;
  String rest = url.substring(startIdx + 3);
  int slashIdx = rest.indexOf('/');
  if (slashIdx >= 0) rest = rest.substring(0, slashIdx);

  int colonIdx = rest.indexOf(':');
  if (colonIdx >= 0) {
    hostOut = rest.substring(0, colonIdx);
    portOut = (uint16_t)rest.substring(colonIdx + 1).toInt();
  } else {
    hostOut = rest;
    portOut = isHttpsOut ? 443 : 80;
  }
  return hostOut.length() > 0;
}

void flushModemSerial() {
  unsigned long start = millis();
  while (millis() - start < 150) {
    while (Serial1.available()) {
      Serial1.read();
    }
    delay(5);
  }
}

String sendRawAt(const char* cmd, unsigned long timeoutMs = 2000) {
  flushModemSerial();
  Serial1.println(cmd);
  String resp = "";
  unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    while (Serial1.available()) {
      resp += (char)Serial1.read();
    }
    if (resp.indexOf("\r\nOK\r\n") != -1 || resp.indexOf("\r\nERROR\r\n") != -1) {
      break;
    }
    delay(10);
  }
  resp.trim();
  return resp;
}

bool startGnssDedicatedMode() {
  // ปิด Echo เพื่อไม่ให้ข้อความสะท้อนกวน TinyGSM parser
  sendRawAt("ATE0", 1000);

  // ปิดภาคคลื่นซิม (AT+CFUN=0) ไม่ให้รบกวน GNSS และไม่เรียก AT+CNACT ที่ทิ้ง URC ค้างในบัฟเฟอร์
  String cfunResp = sendRawAt("AT+CFUN=0", 3000);
  Serial.print("[GNSS] AT+CFUN=0 -> ");
  Serial.println(cfunResp);
  delay(200);

  // ปิด GNSS ก่อนตั้งค่าโหมดดาวเทียม
  sendRawAt("AT+CGNSPWR=0", 1500);
  delay(200);

  // ตั้งค่ารับดาวเทียม GPS + BeiDou (เหมาะที่สุดสำหรับประเทศไทย)
  String modResp = sendRawAt("AT+CGNSMOD=1,0,1,0,0", 2000);
  Serial.print("[GNSS] AT+CGNSMOD=1,0,1,0,0 -> ");
  Serial.println(modResp);

  // เปิดรับสัญญาณดาวเทียม GNSS
  String pwrOnResp = sendRawAt("AT+CGNSPWR=1", 3000);
  Serial.print("[GNSS] AT+CGNSPWR=1 -> ");
  Serial.println(pwrOnResp);
  bool ok = (pwrOnResp.indexOf("OK") != -1);

  // ตรวจสอบไฟเลี้ยงเสาอากาศ BLDO2 (3.3V) และสถานะ GNSS จริง
  uint8_t ldoCtrl = 0, bldo2Vol = 0;
  readPmuRegister(PMU_LDO_ONOFF_CTRL, ldoCtrl);
  readPmuRegister(PMU_BLDO2_VOLTAGE_CTRL, bldo2Vol);
  Serial.printf("[PMU] LDO_ONOFF=0x%02X (BLDO2=%s) | BLDO2_REG=0x%02X\n",
                ldoCtrl, (ldoCtrl & bit(5)) ? "ON 3.3V" : "OFF", bldo2Vol);

  String pwrCheck = sendRawAt("AT+CGNSPWR?", 1500);
  Serial.print("[GNSS] AT+CGNSPWR? -> ");
  Serial.println(pwrCheck);

  String modCheck = sendRawAt("AT+CGNSMOD?", 1500);
  Serial.print("[GNSS] AT+CGNSMOD? -> ");
  Serial.println(modCheck);

  flushModemSerial();
  return ok;
}

// ส่งผ่าน SIM7080G Cellular แบบ Time-Sharing (ปิด GNSS ชั่วคราว -> ส่งข้อมูล -> เปิด GNSS กลับ)
bool postJsonViaCellular(const char* path, const String& payload, String& responseOut) {
  if (!USE_CELLULAR_FALLBACK || !modemReady) return false;

  String host;
  uint16_t port = 80;
  bool isHttps = false;
  if (!parseHttpBaseUrl(host, port, isHttps)) return false;

  Serial.println("[CELL] Time-Sharing: Pausing GNSS to transmit via SIM7080G...");
  modem.disableGPS();
  gpsEnabled = false;
  modem.sendAT("+CFUN=1");
  modem.waitResponse(3000);
  delay(300);

  bool ok = false;
  if (modem.waitForNetwork(20000L) && modem.gprsConnect(CELLULAR_APN, CELLULAR_USER, CELLULAR_PASS)) {
    Client* gsmClient = isHttps ? (Client*)new TinyGsmClientSecure(modem) : (Client*)new TinyGsmClient(modem);
    if (gsmClient->connect(host.c_str(), port)) {
      gsmClient->print(String("POST ") + path + " HTTP/1.1\r\n");
      gsmClient->print(String("Host: ") + host + "\r\n");
      gsmClient->print("Content-Type: application/json\r\n");
      gsmClient->print(String("X-Device-Key: ") + DEVICE_KEY + "\r\n");
      gsmClient->print(String("Content-Length: ") + payload.length() + "\r\n");
      gsmClient->print("Connection: close\r\n\r\n");
      gsmClient->print(payload);

      unsigned long start = millis();
      String rawResp = "";
      rawResp.reserve(1024);
      static constexpr size_t MAX_HTTP_RESP_BYTES = 4096;
      while ((gsmClient->connected() || gsmClient->available()) && millis() - start < 15000) {
        while (gsmClient->available() && rawResp.length() < MAX_HTTP_RESP_BYTES) {
          rawResp += (char)gsmClient->read();
        }
        if (rawResp.length() >= MAX_HTTP_RESP_BYTES) break;
        delay(10);
      }
      gsmClient->stop();

      // Parse HTTP status line cleanly (works with or without "OK" reason phrase)
      int firstLineEnd = rawResp.indexOf("\r\n");
      String statusLine = firstLineEnd > 0 ? rawResp.substring(0, firstLineEnd) : rawResp;
      int httpStatus = 0;
      int firstSpace = statusLine.indexOf(' ');
      if (firstSpace > 0) {
        httpStatus = statusLine.substring(firstSpace + 1).toInt();
      }

      int bodyIdx = rawResp.indexOf("\r\n\r\n");
      if (bodyIdx >= 0) {
        String headersPart = rawResp.substring(0, bodyIdx);
        headersPart.toLowerCase();
        String bodyPart = rawResp.substring(bodyIdx + 4);

        // Decode HTTP/1.1 Transfer-Encoding: chunked if present (Vercel/Next.js)
        if (headersPart.indexOf("transfer-encoding: chunked") >= 0) {
          String decoded = "";
          int pos = 0;
          while (pos < (int)bodyPart.length()) {
            int lineEnd = bodyPart.indexOf("\r\n", pos);
            if (lineEnd < 0) break;
            long chunkSize = strtol(bodyPart.substring(pos, lineEnd).c_str(), nullptr, 16);
            if (chunkSize <= 0) break;
            pos = lineEnd + 2;
            if (pos + chunkSize > (int)bodyPart.length()) break;
            decoded += bodyPart.substring(pos, pos + chunkSize);
            pos += chunkSize + 2;
          }
          responseOut = decoded;
        } else {
          responseOut = bodyPart;
        }
      }

      ok = (httpStatus >= 200 && httpStatus < 300);
      Serial.printf("[HTTP/CELL] POST %s -> HTTP %d\n", path, httpStatus);
      if (ok) applyServerConfigFromResponse(responseOut);
    }
    delete gsmClient;
    modem.gprsDisconnect();
  } else {
    Serial.println("[CELL] Network/GPRS unavailable (เช็กซิมการ์ด/เสาสัญญาณ).");
  }

  // เปิดรับสัญญาณดาวเทียม GNSS กลับมาทันที
  delay(300);
  gpsEnabled = startGnssDedicatedMode();
  Serial.println(gpsEnabled ? "[CELL] GNSS re-enabled." : "[CELL] Failed to re-enable GNSS.");
  return ok;
}

bool sendToPawsWeb(const char* path, const String& payload) {
  String response;
  if (postJsonViaWiFi(path, payload, response)) {
    return true;
  }
  return postJsonViaCellular(path, payload, response);
}

String buildUtcIsoTime() {
  if (
    gpsYear >= 2024 && gpsYear <= 2099 &&
    gpsMonth >= 1 && gpsMonth <= 12 &&
    gpsDay >= 1 && gpsDay <= 31 &&
    gpsHour >= 0 && gpsHour <= 23 &&
    gpsMinute >= 0 && gpsMinute <= 59 &&
    gpsSecond >= 0 && gpsSecond <= 59
  ) {
    char buf[32];
    snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d.000Z",
             gpsYear, gpsMonth, gpsDay, gpsHour, gpsMinute, gpsSecond);
    return String(buf);
  }
  return "";
}

void attachBluetoothJson(JsonDocument& doc, const BleScanSummary& ble) {
  JsonObject bt = doc["bluetooth"].to<JsonObject>();
  bt["enabled"]            = true;
  bt["beaconName"]         = BLE_BEACON_NAME;
  bt["deviceMac"]          = boardBleMac;
  bt["nearbyDevicesCount"] = ble.nearbyDevicesCount;

  if (ble.matchedAnchor) {
    bt["anchorName"]              = sanitizeLabel(ble.anchorName, 64);
    bt["anchorMac"]               = ble.anchorMac;
    bt["rssi"]                    = constrain(ble.anchorRssi, -120, 20);
    bt["estimatedDistanceMeters"] = roundf(ble.estimatedDistanceMeters * 10.0f) / 10.0f;
  } else if (ble.strongestRssi > -120) {
    String cleanStrongest = sanitizeLabel(ble.strongestName, 64);
    bt["anchorName"]              = cleanStrongest.length() > 0 ? cleanStrongest : ble.strongestMac;
    bt["anchorMac"]               = ble.strongestMac;
    bt["rssi"]                    = constrain(ble.strongestRssi, -120, 20);
    bt["estimatedDistanceMeters"] = roundf(ble.estimatedDistanceMeters * 10.0f) / 10.0f;
  }

  if (ble.topDevicesCount > 0) {
    JsonArray nearbyArr = bt["nearbyDevices"].to<JsonArray>();
    for (size_t i = 0; i < ble.topDevicesCount; i++) {
      JsonObject item = nearbyArr.add<JsonObject>();
      item["mac"]  = ble.topDevices[i].mac;
      String cleanName = sanitizeLabel(ble.topDevices[i].name, 64);
      if (cleanName.length() > 0) {
        item["name"] = cleanName;
      }
      item["rssi"] = constrain(ble.topDevices[i].rssi, -120, 20);
    }
  }
}

void attachWifiAccessPointsJson(JsonDocument& doc, const WifiScanSummary& wifi) {
  if (wifi.apCount == 0) return;
  JsonArray aps = doc["wifiAccessPoints"].to<JsonArray>();
  for (size_t i = 0; i < wifi.apCount; i++) {
    JsonObject ap = aps.add<JsonObject>();
    ap["macAddress"]     = wifi.aps[i].bssid;
    String cleanSsid = sanitizeLabel(wifi.aps[i].ssid, 64);
    if (cleanSsid.length() > 0) {
      ap["ssid"] = cleanSsid;
    }
    ap["signalStrength"] = constrain(wifi.aps[i].rssi, -120, 0);
    if (wifi.aps[i].channel > 0 && wifi.aps[i].channel <= 165) {
      ap["channel"] = wifi.aps[i].channel;
    }
  }
}

// =========================================================================
// 9. SETUP
// =========================================================================
void setup() {
  Serial.begin(115200);

  // Do not wait forever when Serial Monitor is closed.
  const unsigned long serialWaitStarted = millis();
  while (!Serial && millis() - serialWaitStarted < 5000) {
    delay(10);
  }

  Serial.println();
  Serial.println("=========================================================");
  Serial.println("  Paws&Co. — LILYGO T-SIM7080G-S3 (GPS + Bluetooth BLE)");
  Serial.print("  Firmware:    "); Serial.println(FIRMWARE_VERSION);
  Serial.print("  Device ID:   "); Serial.println(DEVICE_ID);
  Serial.print("  QR Box Code: "); Serial.println(BOX_QR_CODE);
  Serial.print("  Web Server:  "); Serial.println(API_BASE_URL);
  Serial.println("=========================================================");

  // Persist ONLY bootCount once per boot (eliminates continuous NVS flash wear)
  prefs.begin("paws-sim7080", false);
  bootCount = prefs.getUInt("boot", 0) + 1;
  prefs.putUInt("boot", bootCount);
  sequenceNumber = 0;

  // Enable ESP32 Hardware Task Watchdog (90s) so transient lockups recover automatically
  esp_task_wdt_init(90, true);
  esp_task_wdt_add(NULL);

  // 1. ตั้งค่า AXP2101 PMU พร้อม retry (ไม่ค้าง while(true) ตลอดกาล)
  for (int attempt = 1; attempt <= 5; attempt++) {
    pmuReady = configurePmu();
    if (pmuReady) break;
    Serial.printf("WARNING: AXP2101 PMU attempt %d/5 failed...\n", attempt);
    esp_task_wdt_reset();
    delay(500);
  }
  if (!pmuReady) {
    Serial.println("ERROR: AXP2101 PMU not found after 5 retries — restarting in 3s...");
    delay(3000);
    ESP.restart();
  }
  Serial.printf("PMU connected | Battery: %d%% (%.2fV)\n",
                readBatteryPercent(), readBatteryVoltage());

  // 2. เปิดระบบ Bluetooth (BLE Beacon + Indoor Positioning Scanner)
  initBluetooth();

  // 3. เชื่อมต่อ Wi-Fi (ถ้าเปิดใช้งาน)
  if (USE_WIFI_UPLINK) {
    ensureWiFiConnected();
  }

  // 4. เปิดโมเด็ม SIM7080G และระบบดาวเทียม GNSS (ตรวจ testAT ก่อนกด PWRKEY เพื่อไม่ให้เผลอปิดบอร์ดที่เปิดอยู่)
  Serial1.begin(115200, SERIAL_8N1, MODEM_RX_PIN, MODEM_TX_PIN);
  pinMode(MODEM_PWR_PIN, OUTPUT);
  if (!modem.testAT(500)) {
    pulseModemPowerKey();
  }

  Serial.print("Starting SIM7080G");
  unsigned long modemStartedAt = millis();
  int retryCycles = 0;
  while (!modem.testAT(1000)) {
    Serial.print('.');
    if (millis() - modemStartedAt >= 15000) {
      retryCycles++;
      if (retryCycles >= 3) {
        Serial.println("\nWARNING: SIM7080G not responding — continuing in BLE-only mode.");
        break;
      }
      Serial.println();
      Serial.println("Retrying modem power key...");
      pulseModemPowerKey();
      modemStartedAt = millis();
    }
  }

  if (modem.testAT(1000)) {
    modemReady = true;
    Serial.println();
    Serial.println("SIM7080G ready");

    if (!startGnssDedicatedMode()) {
      Serial.println("WARNING: Could not enable GNSS right now (will retry in loop)");
    } else {
      gpsEnabled = true;
      Serial.println("GNSS enabled (SIM7080G GPS + BeiDou mode: 1,0,1,0,0)");
      Serial.println("Place the GNSS antenna facing open sky and wait for fix...");
    }
  }
}

// =========================================================================
// 10. LOOP — ทำงานร่วมกันทั้ง GPS ดาวเทียม + Bluetooth BLE -> ส่งเข้าเว็บ Paws&Co.
// =========================================================================
void loop() {
  esp_task_wdt_reset();

  taskENTER_CRITICAL(&configMux);
  ServerConfig cfg = serverConfig;
  taskEXIT_CRITICAL(&configMux);

  const unsigned long now = millis();
  const uint32_t intervalSec = cfg.sosActive
    ? 5
    : cfg.powerSaveMode
      ? max<uint32_t>(cfg.updateIntervalSeconds, 60)
      : (cfg.updateIntervalSeconds < 5 ? 10 : cfg.updateIntervalSeconds);

  if (lastCycleMillis != 0 && (now - lastCycleMillis) < (intervalSec * 1000UL)) {
    delay(200);
    return;
  }
  lastCycleMillis = now;

  // 1) อ่านค่าแบตเตอรี่และสัญญาณจริงจาก AXP2101 & Wi-Fi
  const int   batteryPct = readBatteryPercent();
  const float batteryV   = readBatteryVoltage();
  const int   wifiSig    = getWifiSignalPercent();

  // 2) สแกน Bluetooth และ Wi-Fi รอบตัวอัตโนมัติ (ลดความถี่ลงเมื่อเปิด powerSaveMode)
  const unsigned long bleScanMs  = cfg.powerSaveMode ? 60000UL : 20000UL;
  const unsigned long wifiScanMs = cfg.powerSaveMode ? 90000UL : 30000UL;
  if (lastBleScanMillis == 0 || (now - lastBleScanMillis) >= bleScanMs) {
    lastBleSummary = scanBluetoothPosition();
    lastBleScanMillis = now;
    Serial.printf("[BLE AUTO] Nearby=%d (Top=%u) | Strongest=%d dBm | Anchor=%s\n",
                  lastBleSummary.nearbyDevicesCount,
                  (unsigned)lastBleSummary.topDevicesCount,
                  lastBleSummary.strongestRssi,
                  lastBleSummary.matchedAnchor ? lastBleSummary.anchorName.c_str() : "SERVER_AUTO");
  }
  if (lastWifiScanMillis == 0 || (now - lastWifiScanMillis) >= wifiScanMs) {
    lastWifiSummary = scanNearbyWifiAccessPoints();
    lastWifiScanMillis = now;
    Serial.printf("[WIFI AUTO] Scanned %u nearby Wi-Fi APs for indoor positioning\n",
                  (unsigned)lastWifiSummary.apCount);
  }
  const BleScanSummary& ble = lastBleSummary;
  const WifiScanSummary& wifiAps = lastWifiSummary;

  // 3) อ่านพิกัดดาวเทียมจาก SIM7080G (ครั้งเดียว ไม่ยิง getGPSraw ซ้ำซ้อน)
  bool hasGpsFix = false;
  if (modemReady) {
    if (!gpsEnabled) {
      gpsEnabled = startGnssDedicatedMode();
    }
    if (gpsEnabled) {
      hasGpsFix = modem.getGPS(
        &latitude,
        &longitude,
        &speedKmhRaw,
        &altitudeMeters,
        &satellitesVisible,
        &satellitesUsed,
        &gpsHdop,
        &gpsYear,
        &gpsMonth,
        &gpsDay,
        &gpsHour,
        &gpsMinute,
        &gpsSecond
      );
      if (hasGpsFix && (fabsf(latitude) < 0.0001f && fabsf(longitude) < 0.0001f)) {
        hasGpsFix = false;
      }
      if (hasGpsFix && !isReliableSatelliteFix(satellitesUsed, altitudeMeters, gpsHdop)) {
        Serial.printf("[GNSS] Ignored weak fix (sats=%d, alt=%.1fm, hdop=%.2f) -> falling back to BLE/Wi-Fi\n",
                      satellitesUsed, altitudeMeters, gpsHdop);
        hasGpsFix = false;
      }
    }
  }

  // 4) ผสานตำแหน่งอัตโนมัติ (Satellite GPS -> Local/Server BLE Anchor -> Automatic Wi-Fi Geolocation)
  if (hasGpsFix) {
    // SIM7080G AT+CGNSINF speed is already km/h (do NOT multiply by 1.852)
    const float speedKmh = constrain(speedKmhRaw, 0.0f, 400.0f);
    const float estAccMeters = gpsHdop > 0.0f ? constrain(gpsHdop * 3.5f, 2.0f, 200.0f) : 5.0f;
    const char* source   = ble.matchedAnchor ? "GPS_BLE" : "GPS";
    const char* gpsState = (satellitesUsed >= 4) ? "FIX_3D" : "FIX_2D";

    Serial.println("=== SATELLITE GPS FIX ===");
    Serial.printf("Lat: %.7f | Lon: %.7f | Alt: %.1fm | Spd: %.1f km/h | Sats: %d/%d | HDOP: %.2f (~%.1fm)\n",
                  latitude, longitude, altitudeMeters, speedKmh,
                  satellitesUsed, satellitesVisible, gpsHdop, estAccMeters);

    JsonDocument doc;
    doc["deviceId"]        = DEVICE_ID;
    doc["boxCode"]         = BOX_QR_CODE;
    doc["messageId"]       = nextMessageId();
    doc["sequence"]        = sequenceNumber;
    doc["firmwareVersion"] = FIRMWARE_VERSION;
    String utc = buildUtcIsoTime();
    if (utc.length() > 0) doc["sentAt"] = utc;

    doc["latitude"]        = latitude;
    doc["longitude"]       = longitude;
    doc["altitude"]        = altitudeMeters;
    doc["speed"]           = roundf(speedKmh * 10.0f) / 10.0f;
    doc["accuracy"]        = roundf(estAccMeters * 10.0f) / 10.0f;
    if (gpsHdop > 0.0f && gpsHdop <= 50.0f) doc["hdop"] = roundf(gpsHdop * 100.0f) / 100.0f;
    doc["satellites"]      = satellitesUsed;
    if (batteryPct >= 0) doc["batteryLevel"] = batteryPct;
    if (batteryV > 0.0f) doc["batteryVoltage"] = roundf(batteryV * 100.0f) / 100.0f;
    doc["signalStrength"]  = (WiFi.status() == WL_CONNECTED) ? wifiSig : 0;
    doc["networkType"]     = (WiFi.status() == WL_CONNECTED) ? "WIFI" : "LTE_CAT_M1";
    doc["gpsStatus"]       = gpsState;
    doc["locationSource"]  = source;
    if (cfg.sosActive) doc["eventType"] = "SOS_TRIGGERED";
    attachBluetoothJson(doc, ble);
    attachWifiAccessPointsJson(doc, wifiAps);

    String payload;
    serializeJson(doc, payload);
    sendToPawsWeb(API_LOCATION_PATH, payload);
    updateBleTelemetryCharacteristic(source, latitude, longitude, true, max(batteryPct, 0), ble);
    lastHeartbeatMillis = now;
  } else if (ble.matchedAnchor) {
    Serial.println("=== BLUETOOTH INDOOR POSITION FIX ===");
    Serial.printf("Anchor: %s (%s) | Lat: %.6f | Lon: %.6f | Dist: ~%.1fm\n",
                  ble.anchorName.c_str(), ble.anchorMac.c_str(),
                  ble.anchorLatitude, ble.anchorLongitude, ble.estimatedDistanceMeters);

    JsonDocument doc;
    doc["deviceId"]        = DEVICE_ID;
    doc["boxCode"]         = BOX_QR_CODE;
    doc["messageId"]       = nextMessageId();
    doc["sequence"]        = sequenceNumber;
    doc["firmwareVersion"] = FIRMWARE_VERSION;
    doc["latitude"]        = ble.anchorLatitude;
    doc["longitude"]       = ble.anchorLongitude;
    doc["speed"]           = 0.0f;
    doc["accuracy"]        = ble.estimatedDistanceMeters > 0 ? ble.estimatedDistanceMeters : 8.0f;
    doc["satellites"]      = 0;
    if (batteryPct >= 0) doc["batteryLevel"] = batteryPct;
    if (batteryV > 0.0f) doc["batteryVoltage"] = roundf(batteryV * 100.0f) / 100.0f;
    doc["signalStrength"]  = (WiFi.status() == WL_CONNECTED) ? wifiSig : 0;
    doc["networkType"]     = (WiFi.status() == WL_CONNECTED) ? "WIFI" : (USE_CELLULAR_FALLBACK ? "LTE_CAT_M1" : "BLUETOOTH");
    doc["gpsStatus"]       = "SEARCHING";
    doc["locationSource"]  = "BLE";
    if (cfg.sosActive) doc["eventType"] = "SOS_TRIGGERED";
    attachBluetoothJson(doc, ble);
    attachWifiAccessPointsJson(doc, wifiAps);

    String payload;
    serializeJson(doc, payload);
    sendToPawsWeb(API_LOCATION_PATH, payload);
    updateBleTelemetryCharacteristic("BLE", ble.anchorLatitude, ble.anchorLongitude, true, max(batteryPct, 0), ble);
    lastHeartbeatMillis = now;
  } else {
    Serial.println("[INDOOR AUTO] No GPS fix -> sending BLE + Wi-Fi scan to server for automatic indoor location...");
    updateBleTelemetryCharacteristic("BLE", 0.0, 0.0, false, max(batteryPct, 0), ble);

    const uint32_t hbSec = cfg.sosActive
      ? 10
      : cfg.powerSaveMode
        ? max<uint32_t>(cfg.heartbeatIntervalSeconds, 60)
        : constrain(cfg.heartbeatIntervalSeconds, 15, 60);

    if (lastHeartbeatMillis == 0 || (now - lastHeartbeatMillis) >= (hbSec * 1000UL)) {
      JsonDocument doc;
      doc["deviceId"]        = DEVICE_ID;
      doc["boxCode"]         = BOX_QR_CODE;
      doc["messageId"]       = nextMessageId();
      doc["sequence"]        = sequenceNumber;
      doc["firmwareVersion"] = FIRMWARE_VERSION;
      if (batteryPct >= 0) doc["batteryLevel"] = batteryPct;
      if (batteryV > 0.0f) doc["batteryVoltage"] = roundf(batteryV * 100.0f) / 100.0f;
      doc["signalStrength"]  = (WiFi.status() == WL_CONNECTED) ? wifiSig : 0;
      doc["networkType"]     = (WiFi.status() == WL_CONNECTED) ? "WIFI" : (USE_CELLULAR_FALLBACK ? "LTE_CAT_M1" : "BLUETOOTH");
      doc["gpsStatus"]       = "SEARCHING";
      doc["locationSource"]  = wifiAps.apCount >= 2 ? "WIFI" : "BLE";
      doc["uptimeSeconds"]   = (uint32_t)(now / 1000UL);
      doc["freeHeapBytes"]   = ESP.getFreeHeap();
      attachBluetoothJson(doc, ble);
      attachWifiAccessPointsJson(doc, wifiAps);

      String payload;
      serializeJson(doc, payload);
      if (sendToPawsWeb(API_HEARTBEAT_PATH, payload)) {
        lastHeartbeatMillis = now;
      }
    }
  }
}
