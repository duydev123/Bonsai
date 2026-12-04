/*
 * Garden Controller - ESP32 + MQTT (JSON, tuong thich backend cu)
 *
 * Thu vien can co (Cirkit Designer: Library Manager):
 *   PubSubClient
 *   ArduinoJson
 *   DHT sensor library for ESPx (DHTesp)
 *
 * ---------------- TOPIC (giu nguyen nhu ban dau) ----------------
 * ESP32 GUI RA:
 *   garden/garden-01/telemetry     {"deviceId","sampleId","temperatureC","humidityPercent","soilMoisturePercent"}
 *   garden/garden-01/pump/state    {"pump":"ON|OFF","mode":"AUTO|MANUAL","requestId":"..."}
 *   garden/garden-01/availability  online | offline
 *
 * ESP32 NHAN VAO:
 *   garden/garden-01/pump/set      {"requestId":"..","pump":"ON|OFF","maxRunSeconds":10}
 *   garden/garden-01/mode/set      {"requestId":"..","mode":"AUTO|MANUAL","thresholdLow":35,"thresholdHigh":55}
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHTesp.h>

// ============================== CAU HINH ==============================

// --- WiFi / MQTT ---
constexpr char     WIFI_SSID[]     = "CirkitWifi";   // Wokwi: "Wokwi-GUEST"
constexpr char     WIFI_PASSWORD[] = "";
constexpr int      WIFI_CHANNEL    = 0;              // 0 = tu dong do kenh
constexpr char     MQTT_HOST[]     = "broker.emqx.io";
constexpr uint16_t MQTT_PORT       = 1883;
constexpr char     DEVICE_ID[]     = "garden-01";

// --- Chan ket noi ---
constexpr uint8_t SOIL_PIN = 34;   // ADC1: cam bien do am dat
constexpr uint8_t DHT_PIN  = 21;   // DHT22
constexpr uint8_t PUMP_PIN = 27;   // relay bom

// --- Hieu chuan do am dat ---
// Bien tro: DRY = 0, WET = 4095
// Cam bien that (thuong nguoc): DRY = 4095, WET = 1200
constexpr int SOIL_DRY_RAW = 0;
constexpr int SOIL_WET_RAW = 4095;

// --- Thoi gian (ms) ---
constexpr uint32_t SAMPLE_INTERVAL_MS     = 5000;
constexpr uint32_t MQTT_RETRY_INTERVAL_MS = 5000;
constexpr uint32_t WIFI_TIMEOUT_MS        = 15000;
constexpr uint32_t WIFI_RETRY_INTERVAL_MS = 10000;
constexpr uint32_t PUMP_COOLDOWN_MS       = 30000;
constexpr uint32_t LOOP_DELAY_MS          = 10;

// --- Gioi han thoi gian bom (giay) ---
constexpr int MIN_RUN_SECONDS = 1;
constexpr int MAX_RUN_SECONDS = 300;

// ============================== BIEN TOAN CUC ==============================

WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp       dht;

// Bom
bool     pumpOn          = false;
uint32_t pumpStartedMs   = 0;
uint32_t pumpStoppedMs   = 0;
bool     pumpStoppedOnce = false;
int      pumpMaxRunSec   = 10;

// Che do tu dong
bool autoMode      = false;
int  thresholdLow  = 35;
int  thresholdHigh = 55;

// Topic + clientId
char topicTelemetry[64], topicPumpSet[64], topicPumpState[64];
char topicModeSet[64], topicAvailability[64];
char mqttClientId[32];

// ============================== TIEN ICH ==============================

bool intervalElapsed(uint32_t& lastMs, uint32_t intervalMs, uint32_t nowMs) {
  if (nowMs - lastMs < intervalMs) return false;
  lastMs = nowMs;
  return true;
}

const char* modeName() { return autoMode ? "AUTO" : "MANUAL"; }

void buildTopics() {
  snprintf(topicTelemetry,    sizeof(topicTelemetry),    "garden/%s/telemetry",    DEVICE_ID);
  snprintf(topicPumpSet,      sizeof(topicPumpSet),      "garden/%s/pump/set",     DEVICE_ID);
  snprintf(topicPumpState,    sizeof(topicPumpState),    "garden/%s/pump/state",   DEVICE_ID);
  snprintf(topicModeSet,      sizeof(topicModeSet),      "garden/%s/mode/set",     DEVICE_ID);
  snprintf(topicAvailability, sizeof(topicAvailability), "garden/%s/availability", DEVICE_ID);

  // ClientId ngau nhien: tranh bi broker cong cong da khi trung ID
  snprintf(mqttClientId, sizeof(mqttClientId), "%s-%04lX", DEVICE_ID,
           static_cast<unsigned long>(esp_random() & 0xFFFF));
}

// ============================== CAM BIEN ==============================

float readSoilPercent() {
  const int raw = analogRead(SOIL_PIN);
  const float pct = (raw - SOIL_DRY_RAW) * 100.0f / (SOIL_WET_RAW - SOIL_DRY_RAW);
  return constrain(pct, 0.0f, 100.0f);
}

// ============================== BOM ==============================

// Gui trang thai bom + che do. requestId = nullptr thi bo qua truong nay
void publishPumpState(const char* requestId) {
  if (!mqtt.connected()) return;

  char buffer[160];
  if (requestId != nullptr) {
    snprintf(buffer, sizeof(buffer),
             "{\"pump\":\"%s\",\"mode\":\"%s\",\"requestId\":\"%.40s\"}",
             pumpOn ? "ON" : "OFF", modeName(), requestId);
  } else {
    snprintf(buffer, sizeof(buffer),
             "{\"pump\":\"%s\",\"mode\":\"%s\"}",
             pumpOn ? "ON" : "OFF", modeName());
  }
  mqtt.publish(topicPumpState, buffer);
}

void setPump(bool turnOn, const char* requestId = nullptr) {
  if (pumpOn == turnOn) return;

  pumpOn = turnOn;
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);
  Serial.printf("[CHIP] Bom %s\n", turnOn ? "BAT" : "TAT");

  if (turnOn) {
    pumpStartedMs = millis();
  } else {
    pumpStoppedMs   = millis();
    pumpStoppedOnce = true;
  }
  publishPumpState(requestId);
}

bool isCooldownOver(uint32_t nowMs) {
  return !pumpStoppedOnce || (nowMs - pumpStoppedMs >= PUMP_COOLDOWN_MS);
}

// Bom chay qua gioi han -> tu tat
void checkPumpTimeout(uint32_t nowMs) {
  if (!pumpOn) return;
  if (nowMs - pumpStartedMs >= static_cast<uint32_t>(pumpMaxRunSec) * 1000UL) {
    Serial.printf("[CHIP] Bom chay du %ds -> tu tat\n", pumpMaxRunSec);
    setPump(false, "auto-timeout");
  }
}

// AUTO: dat kho -> bat bom, du am -> tat bom
void runAutoMode(float soil, uint32_t nowMs) {
  if (!pumpOn && soil < thresholdLow && isCooldownOver(nowMs)) {
    Serial.printf("[AUTO] Dat %.0f%% < %d%% -> bat bom\n", soil, thresholdLow);
    setPump(true, "auto-trigger");
  } else if (pumpOn && soil > thresholdHigh) {
    Serial.printf("[AUTO] Dat %.0f%% > %d%% -> tat bom\n", soil, thresholdHigh);
    setPump(false, "auto-stop");
  }
}

// ============================== GUI TELEMETRY ==============================

void publishTelemetry(float temp, float hum, float soil, uint32_t nowMs) {
  if (!mqtt.connected()) return;

  char buffer[200];
  snprintf(buffer, sizeof(buffer),
           "{\"deviceId\":\"%s\",\"sampleId\":\"smpl-%lu\","
           "\"temperatureC\":%.1f,\"humidityPercent\":%.1f,\"soilMoisturePercent\":%.1f}",
           DEVICE_ID, static_cast<unsigned long>(nowMs), temp, hum, soil);
  mqtt.publish(topicTelemetry, buffer);
}

// ============================== NHAN LENH ==============================

void handlePumpCommand(const JsonDocument& doc) {
  const char* requestId = doc["requestId"] | "unknown";
  const char* command   = doc["pump"]      | "";

  if (doc["maxRunSeconds"].is<int>()) {
    pumpMaxRunSec = constrain(doc["maxRunSeconds"].as<int>(),
                              MIN_RUN_SECONDS, MAX_RUN_SECONDS);
  }
  Serial.printf("[WEB] Lenh bom: %s (toi da %ds)\n", command, pumpMaxRunSec);

  const bool wantOn = (strcmp(command, "ON") == 0);
  if (!wantOn && strcmp(command, "OFF") != 0) {
    Serial.println("[CHIP] Lenh bom khong hop le, bo qua");
    return;
  }
  if (pumpOn == wantOn) {
    Serial.printf("[CHIP] Bom dang %s san, giu nguyen\n", wantOn ? "BAT" : "TAT");
    return;
  }
  setPump(wantOn, requestId);
}

void handleModeCommand(const JsonDocument& doc) {
  const char* mode = doc["mode"] | "";
  const int low  = doc["thresholdLow"]  | thresholdLow;
  const int high = doc["thresholdHigh"] | thresholdHigh;
  Serial.printf("[WEB] Lenh che do: %s, nguong %d-%d%%\n", mode, low, high);

  if      (strcmp(mode, "AUTO")   == 0) autoMode = true;
  else if (strcmp(mode, "MANUAL") == 0) autoMode = false;

  if (low >= 0 && high <= 100 && low < high) {
    thresholdLow  = low;
    thresholdHigh = high;
  } else {
    Serial.println("[CHIP] Nguong khong hop le, giu nguyen nguong cu");
  }

  Serial.printf("[CHIP] Che do: %s, nguong %d-%d%%\n", modeName(), thresholdLow, thresholdHigh);
  publishPumpState(doc["requestId"] | "mode-change");   // bao lai mode moi
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, payload, length)) {
    Serial.println("[WEB] Nhan lenh nhung khong doc duoc (JSON loi)");
    return;
  }

  if      (strcmp(topic, topicPumpSet) == 0) handlePumpCommand(doc);
  else if (strcmp(topic, topicModeSet) == 0) handleModeCommand(doc);
}

// ============================== MQTT ==============================

bool connectMqtt() {
  // Last Will: mat ket noi dot ngot -> broker tu bao "offline"
  const bool ok = mqtt.connect(mqttClientId, nullptr, nullptr,
                               topicAvailability, 0, true, "offline");
  if (!ok) {
    Serial.printf("[MQTT] Ket noi that bai (rc=%d), thu lai sau 5s\n", mqtt.state());
    return false;
  }

  mqtt.subscribe(topicPumpSet);
  mqtt.subscribe(topicModeSet);
  mqtt.publish(topicAvailability, "online", true);
  Serial.println("[MQTT] Da ket noi broker, dang cho lenh tu web");
  return true;
}

void maintainMqtt(uint32_t nowMs) {
  static uint32_t lastAttemptMs = 0;
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  if (intervalElapsed(lastAttemptMs, MQTT_RETRY_INTERVAL_MS, nowMs)) connectMqtt();
}

// ============================== WIFI ==============================

void connectWifi() {
  Serial.printf("[WIFI] Dang ket noi '%s'", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true);   // xoa trang thai cu
  delay(100);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, WIFI_CHANNEL);

  const uint32_t startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < WIFI_TIMEOUT_MS) {
    delay(250);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WIFI] Da ket noi, IP: %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.printf("\n[WIFI] That bai (ma=%d), thu lai sau 10s\n", WiFi.status());
  }
}

// Mat WiFi -> thu lai moi 10 giay
void maintainWifi(uint32_t nowMs) {
  static uint32_t lastAttemptMs = 0;
  if (WiFi.status() == WL_CONNECTED) return;
  if (intervalElapsed(lastAttemptMs, WIFI_RETRY_INTERVAL_MS, nowMs)) connectWifi();
}

// ============================== SETUP / LOOP ==============================

void setup() {
  Serial.begin(115200);

  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);

  analogReadResolution(12);
  dht.setup(DHT_PIN, DHTesp::DHT22);

  buildTopics();
  connectWifi();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setBufferSize(512);
  mqtt.setSocketTimeout(2);
  mqtt.setKeepAlive(30);

  if (WiFi.status() == WL_CONNECTED) connectMqtt();
}

void loop() {
  const uint32_t now = millis();

  maintainWifi(now);
  maintainMqtt(now);
  mqtt.loop();
  checkPumpTimeout(now);

  static uint32_t lastSampleMs = 0;
  if (intervalElapsed(lastSampleMs, SAMPLE_INTERVAL_MS, now)) {
    const TempAndHumidity dhtData = dht.getTempAndHumidity();
    const bool dhtOk = (dht.getStatus() == DHTesp::ERROR_NONE) &&
                       !isnan(dhtData.temperature) && !isnan(dhtData.humidity);
    const float soil = readSoilPercent();

    if (dhtOk) {
      const float hum = constrain(dhtData.humidity, 0.0f, 100.0f);
      publishTelemetry(dhtData.temperature, hum, soil, now);
      Serial.printf("[DATA] %s | %.1fC | Dat %.0f%% | Bom %s | %s\n",
                    modeName(), dhtData.temperature, soil,
                    pumpOn ? "BAT" : "TAT",
                    mqtt.connected() ? "da gui" : "chua gui");
      if (autoMode) runAutoMode(soil, now);
    } else {
      Serial.println("[CHIP] Loi doc DHT22");
      if (pumpOn) setPump(false, "sensor-fault");   // loi cam bien -> tat bom
    }
  }

  delay(LOOP_DELAY_MS);
}