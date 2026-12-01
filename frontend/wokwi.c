/*
 * Garden Controller - ESP32 + MQTT
 *
 * Sensors:
 *   - wokwi-dht22                  : nhiet do + do am khong khi (GPIO25)
 *   - wokwi-ntc-temperature-sensor : nguon nhiet do tuy chon (GPIO34 - ADC1)
 * Actuator:
 *   - Relay/MOSFET bom             : GPIO27
 *
 * Libraries (libraries.txt tren Wokwi):
 *   PubSubClient
 *   ArduinoJson
 *   DHT sensor library for ESPx
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHTesp.h>
#include <cmath>

// ============================== CONFIG ==============================

// --- Network ---
constexpr char WIFI_SSID[]     = "Wokwi-GUEST";  // Doi thanh WiFi that khi nap mach
constexpr char WIFI_PASSWORD[] = "";
constexpr char MQTT_HOST[]     = "broker.emqx.io";
constexpr uint16_t MQTT_PORT   = 1883;
constexpr char DEVICE_ID[]     = "garden-01";

// --- Pins ---
// NTC phai dung ADC1 (GPIO32-39). ADC2 (vd GPIO4) KHONG doc duoc khi bat WiFi.
constexpr uint8_t NTC_PIN  = 34;
constexpr uint8_t DHT_PIN  = 25;
constexpr uint8_t PUMP_PIN = 27;

// Ban mo phong hien tai dieu chinh ca hai thanh tren DHT22.
// Doi thanh false neu muon dung NTC doc lap de do nhiet do.
constexpr bool TEMPERATURE_FROM_DHT22 = true;

// --- NTC (theo docs.wokwi.com/parts/wokwi-ntc-temperature-sensor) ---
// Module = NTC 10k noi tiep dien tro 10k. Docs dung 1023 (Arduino 10-bit),
// ESP32 ADC 12-bit nen thay bang 4095.
constexpr float NTC_BETA      = 3950.0f;   // phai khop attribute "beta" cua part
constexpr float NTC_T0_KELVIN = 298.15f;   // 25 do C
constexpr float ADC_MAX       = 4095.0f;

// --- Timing ---
constexpr uint32_t SAMPLE_INTERVAL_MS    = 5000;   // >= 2000ms (gioi han DHT22)
constexpr uint32_t MQTT_RETRY_INTERVAL_MS = 5000;
constexpr uint32_t PUMP_COOLDOWN_MS      = 30000;  // nghi giua 2 lan tuoi (AUTO)

// --- Gioi han hop le cho tham so nhan tu MQTT ---
constexpr int MIN_RUN_SECONDS = 1;
constexpr int MAX_RUN_SECONDS = 300;

// ============================== STATE ===============================

struct PumpState {
  bool          isOn            = false;
  uint32_t      startedAtMs     = 0;
  uint32_t      stoppedAtMs     = 0;
  bool          hasStoppedOnce  = false;  // de lan tuoi dau khong bi cooldown chan
  int           maxRunSeconds   = 10;
};

struct AutoConfig {
  bool isEnabled      = false;  // mac dinh MANUAL
  int  thresholdLow   = 35;     // < low  -> bat bom
  int  thresholdHigh  = 55;     // > high -> tat bom
};

struct Reading {
  float temperatureC = NAN;
  float humidity     = NAN;
  bool  isValid      = false;
};

WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp       dht;

PumpState  pump;
AutoConfig autoCfg;

char topicTelemetry[64];
char topicPumpSet[64];
char topicPumpState[64];
char topicModeSet[64];
char topicAvailability[64];

// ============================== HELPERS =============================

// Tra ve true moi khi du `intervalMs`, tu cap nhat moc thoi gian.
// Dung phep tru unsigned nen an toan khi millis() tran so (~49 ngay).
bool intervalElapsed(uint32_t& lastMs, uint32_t intervalMs, uint32_t nowMs) {
  if (nowMs - lastMs < intervalMs) return false;
  lastMs = nowMs;
  return true;
}

const char* modeName() { return autoCfg.isEnabled ? "AUTO" : "MANUAL"; }

void buildTopics() {
  snprintf(topicTelemetry,    sizeof(topicTelemetry),    "garden/%s/telemetry",    DEVICE_ID);
  snprintf(topicPumpSet,      sizeof(topicPumpSet),      "garden/%s/pump/set",     DEVICE_ID);
  snprintf(topicPumpState,    sizeof(topicPumpState),    "garden/%s/pump/state",   DEVICE_ID);
  snprintf(topicModeSet,      sizeof(topicModeSet),      "garden/%s/mode/set",     DEVICE_ID);
  snprintf(topicAvailability, sizeof(topicAvailability), "garden/%s/availability", DEVICE_ID);
}

// ============================== SENSORS =============================

// Cong thuc Beta tu docs Wokwi (da doi thang do 12-bit).
// Tra ve NAN khi ADC cham 0 / 4095 de tranh chia cho 0 va log(<=0).
float readNtcCelsius() {
  const int raw = analogRead(NTC_PIN);
  if (raw <= 0 || raw >= static_cast<int>(ADC_MAX)) return NAN;

  const float ratio = ADC_MAX / static_cast<float>(raw) - 1.0f;
  return 1.0f / (log(1.0f / ratio) / NTC_BETA + 1.0f / NTC_T0_KELVIN) - 273.15f;
}

Reading readSensors() {
  Reading r;
  // Doc DHT22 dung mot lan: nhiet do va do am thuoc cung mot mau.
  const TempAndHumidity data = dht.getTempAndHumidity();
  const bool dhtOk = dht.getStatus() == DHTesp::ERROR_NONE;
  r.temperatureC = TEMPERATURE_FROM_DHT22
    ? (dhtOk ? data.temperature : NAN)
    : readNtcCelsius();
  r.humidity = dhtOk && std::isfinite(data.humidity)
    ? constrain(data.humidity, 0.0f, 100.0f)
    : NAN;
  r.isValid = std::isfinite(r.temperatureC) && std::isfinite(r.humidity);
  return r;
}

// ============================== PUMP ================================

void publishPumpState(const char* requestId) {
  StaticJsonDocument<192> doc;
  doc["pump"] = pump.isOn ? "ON" : "OFF";
  doc["mode"] = modeName();
  if (requestId != nullptr) doc["requestId"] = requestId;

  char buffer[192];
  serializeJson(doc, buffer);
  mqtt.publish(topicPumpState, buffer);
  Serial.printf("Pump state: %s\n", buffer);
}

// Diem duy nhat thay doi trang thai bom -> khong the lech giua GPIO va bien trang thai.
void setPump(bool turnOn, const char* requestId = nullptr) {
  if (pump.isOn == turnOn) return;

  pump.isOn = turnOn;
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);

  const uint32_t now = millis();
  if (turnOn) {
    pump.startedAtMs = now;
  } else {
    pump.stoppedAtMs    = now;
    pump.hasStoppedOnce = true;
  }
  publishPumpState(requestId);
}

bool isCooldownOver(uint32_t nowMs) {
  return !pump.hasStoppedOnce || (nowMs - pump.stoppedAtMs >= PUMP_COOLDOWN_MS);
}

// Chay moi vong loop (re): cat bom neu vuot thoi gian toi da.
void enforcePumpTimeout(uint32_t nowMs) {
  const uint32_t limitMs = static_cast<uint32_t>(pump.maxRunSeconds) * 1000UL;
  if (pump.isOn && nowMs - pump.startedAtMs >= limitMs) {
    Serial.printf("Canh bao: bom chay qua %d giay -> tu dong tat.\n", pump.maxRunSeconds);
    setPump(false, "auto-timeout");
  }
}

void runAutoMode(const Reading& r, uint32_t nowMs) {
  // Fail-safe: du lieu cam bien loi -> khong bat bom, dang chay thi tat.
  if (!r.isValid) {
    if (pump.isOn) setPump(false, "sensor-fault");
    return;
  }

  if (!pump.isOn && r.humidity < autoCfg.thresholdLow && isCooldownOver(nowMs)) {
    Serial.println("AUTO: do am thap -> bat bom.");
    setPump(true, "auto-trigger");
  } else if (pump.isOn && r.humidity > autoCfg.thresholdHigh) {
    Serial.println("AUTO: du do am -> tat bom.");
    setPump(false, "auto-stop");
  }
}

// ============================== TELEMETRY ===========================

void publishTelemetry(const Reading& r) {
  StaticJsonDocument<128> doc;

  doc["deviceId"]        = DEVICE_ID;
  doc["temperatureC"]    = serialized(String(r.temperatureC, 1));
  doc["humidityPercent"] = serialized(String(r.humidity, 1));

  char buffer[128];
  serializeJson(doc, buffer);
  const bool sent = mqtt.publish(topicTelemetry, buffer);
  Serial.printf("Telemetry [%s, %s]: %s\n",
                TEMPERATURE_FROM_DHT22 ? "DHT22" : "NTC",
                sent ? "sent" : "not sent", buffer);
}

// ============================== MQTT ================================

void handlePumpCommand(const JsonDocument& doc) {
  const char* requestId = doc["requestId"] | "unknown";
  const char* command   = doc["pump"]      | "";

  if (doc["maxRunSeconds"].is<int>()) {
    pump.maxRunSeconds = constrain(doc["maxRunSeconds"].as<int>(),
                                   MIN_RUN_SECONDS, MAX_RUN_SECONDS);
  }

  if      (strcmp(command, "ON")  == 0) setPump(true,  requestId);
  else if (strcmp(command, "OFF") == 0) setPump(false, requestId);
}

void handleModeCommand(const JsonDocument& doc) {
  const char* mode = doc["mode"] | "";
  if      (strcmp(mode, "AUTO")   == 0) autoCfg.isEnabled = true;
  else if (strcmp(mode, "MANUAL") == 0) autoCfg.isEnabled = false;

  // Chi nhan nguong khi hop le: 0 <= low < high <= 100
  const int low  = doc["thresholdLow"]  | autoCfg.thresholdLow;
  const int high = doc["thresholdHigh"] | autoCfg.thresholdHigh;
  if (low >= 0 && high <= 100 && low < high) {
    autoCfg.thresholdLow  = low;
    autoCfg.thresholdHigh = high;
  } else {
    Serial.println("Nguong khong hop le, bo qua.");
  }
  Serial.printf("Mode: %s (low=%d, high=%d)\n", modeName(),
                autoCfg.thresholdLow, autoCfg.thresholdHigh);
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) {   // parse truc tiep, khong copy buffer
    Serial.println("Loi parse JSON!");
    return;
  }

  if      (strcmp(topic, topicPumpSet) == 0) handlePumpCommand(doc);
  else if (strcmp(topic, topicModeSet) == 0) handleModeCommand(doc);
}

bool connectMqtt() {
  char clientId[20];
  snprintf(clientId, sizeof(clientId), "ESP32-%08X", static_cast<uint32_t>(ESP.getEfuseMac()));

  // LWT: retained "offline" de backend luon biet trang thai that cua thiet bi.
  const bool ok = mqtt.connect(clientId, nullptr, nullptr,
                               topicAvailability, 0, true, "offline");
  if (!ok) {
    Serial.printf("MQTT that bai, rc=%d\n", mqtt.state());
    return false;
  }

  mqtt.subscribe(topicPumpSet);
  mqtt.subscribe(topicModeSet);
  mqtt.publish(topicAvailability, "online", true);
  Serial.println("MQTT connected.");
  return true;
}

// Khong chan (non-blocking): loop van chay de bao ve bom va chay AUTO cuc bo.
void maintainMqtt(uint32_t nowMs) {
  static uint32_t lastAttemptMs = 0;
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  if (intervalElapsed(lastAttemptMs, MQTT_RETRY_INTERVAL_MS, nowMs)) connectMqtt();
}

// ============================== SETUP / LOOP ========================

void connectWifi() {
  Serial.print("Dang ket noi WiFi");
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected.");
}

void setup() {
  Serial.begin(115200);
  Serial.printf("Temperature source: %s\n",
                TEMPERATURE_FROM_DHT22 ? "DHT22 (GPIO25)" : "NTC (GPIO34)");

  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);   // an toan: bom tat khi khoi dong

  analogReadResolution(12);
  dht.setup(DHT_PIN, DHTesp::DHT22);

  buildTopics();
  connectWifi();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  connectMqtt();
}

void loop() {
  const uint32_t now = millis();

  maintainMqtt(now);
  mqtt.loop();
  enforcePumpTimeout(now);

  static uint32_t lastSampleMs = 0;
  if (!intervalElapsed(lastSampleMs, SAMPLE_INTERVAL_MS, now)) return;

  const Reading reading = readSensors();
  if (reading.isValid) {
    publishTelemetry(reading);
  } else {
    Serial.printf("Loi doc cam bien: temperatureC=%.1f, humidityPercent=%.1f\n",
                  reading.temperatureC, reading.humidity);
  }

  if (autoCfg.isEnabled) runAutoMode(reading, now);
}
