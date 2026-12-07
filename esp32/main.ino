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

// WiFiClient cung cấp kết nối cho PubSubClient. DHTesp đọc cảm biến DHT22.
WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp       dht;

// Bom
// Giữ trạng thái GPIO bơm, thời điểm bắt đầu/dừng và giới hạn thời gian chạy.
bool     pumpOn          = false;
uint32_t pumpStartedMs   = 0;
uint32_t pumpStoppedMs   = 0;
bool     pumpStoppedOnce = false;
int      pumpMaxRunSec   = 10;

// Che do tu dong
// Chế độ mặc định MANUAL. AUTO dùng hai ngưỡng độ ẩm 35% và 55%.
bool autoMode      = false;
int  thresholdLow  = 35;
int  thresholdHigh = 55;

// Topic + clientId
char topicTelemetry[64], topicPumpSet[64], topicPumpState[64];
char topicModeSet[64], topicAvailability[64];
char mqttClientId[32];

// ============================== TIEN ICH ==============================

// Kiểm tra đã đến kỳ thực hiện và ghi lại mốc vừa chạy.
bool intervalElapsed(uint32_t& lastMs, uint32_t intervalMs, uint32_t nowMs) {
  if (nowMs - lastMs < intervalMs) return false;
  lastMs = nowMs;
  return true;
}

const char* modeName() { return autoMode ? "AUTO" : "MANUAL"; }

// Dựng các topic MQTT từ DEVICE_ID để firmware và backend dùng cùng đường dẫn.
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

// Vấn đáp — Đọc độ ẩm đất từ ADC trên GPIO34.
float readSoilPercent() {
  const int raw = analogRead(SOIL_PIN);
  // Nội suy giữa hai mốc khô và ướt rồi giữ kết quả trong khoảng 0–100%.
  const float pct = (raw - SOIL_DRY_RAW) * 100.0f / (SOIL_WET_RAW - SOIL_DRY_RAW);
  return constrain(pct, 0.0f, 100.0f);
}

// ============================== BOM ==============================

// Gui trang thai bom + che do. requestId = nullptr thi bo qua truong nay
void publishPumpState(const char* requestId) {
  // Chỉ công bố trạng thái bơm khi MQTT đang kết nối.
  if (!mqtt.connected()) return;

  char buffer[160];
  // Đính kèm requestId nếu lệnh có mã để phản hồi.
  if (requestId != nullptr) {
    snprintf(buffer, sizeof(buffer),
             "{\"pump\":\"%s\",\"mode\":\"%s\",\"requestId\":\"%.40s\"}",
             pumpOn ? "ON" : "OFF", modeName(), requestId);
  } else {
    snprintf(buffer, sizeof(buffer),
             "{\"pump\":\"%s\",\"mode\":\"%s\"}",
             pumpOn ? "ON" : "OFF", modeName());
  }
  // Gửi trạng thái bơm và chế độ dưới dạng JSON.
  mqtt.publish(topicPumpState, buffer);
}

// Chỉ điều khiển GPIO khi trạng thái bơm thực sự đổi.
void setPump(bool turnOn, const char* requestId = nullptr) {
  if (pumpOn == turnOn) return;

  pumpOn = turnOn;
  // Đưa GPIO27 lên HIGH để bật và LOW để tắt.
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);
  Serial.printf("[CHIP] Bom %s\n", turnOn ? "BAT" : "TAT");

  // Ghi mốc bật để tính giới hạn chạy hoặc ghi mốc tắt để tính thời gian nghỉ.
  if (turnOn) {
    pumpStartedMs = millis();
  } else {
    pumpStoppedMs   = millis();
    pumpStoppedOnce = true;
  }
  publishPumpState(requestId);
}

// Kiểm tra đã nghỉ đủ 30 giây hoặc chưa từng dừng bơm.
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
  // AUTO bật bơm khi đất dưới ngưỡng thấp và đã nghỉ đủ.
  if (!pumpOn && soil < thresholdLow && isCooldownOver(nowMs)) {
    Serial.printf("[AUTO] Dat %.0f%% < %d%% -> bat bom\n", soil, thresholdLow);
    setPump(true, "auto-trigger");
  // AUTO tắt bơm khi độ ẩm đất vượt ngưỡng cao.
  } else if (pumpOn && soil > thresholdHigh) {
    Serial.printf("[AUTO] Dat %.0f%% > %d%% -> tat bom\n", soil, thresholdHigh);
    setPump(false, "auto-stop");
  }
}

// ============================== GUI TELEMETRY ==============================

void publishTelemetry(float temp, float hum, float soil, uint32_t nowMs) {
  if (!mqtt.connected()) return;

  // Tạo JSON có mã mẫu, nhiệt độ, độ ẩm không khí và độ ẩm đất.
  char buffer[200];
  snprintf(buffer, sizeof(buffer),
           "{\"deviceId\":\"%s\",\"sampleId\":\"smpl-%lu\","
           "\"temperatureC\":%.1f,\"humidityPercent\":%.1f,\"soilMoisturePercent\":%.1f}",
           DEVICE_ID, static_cast<unsigned long>(nowMs), temp, hum, soil);
  // Vấn đáp — ESP32 gửi JSON số đo đất lên MQTT qua topic telemetry tại dòng này.
  mqtt.publish(topicTelemetry, buffer);
}

// ============================== NHAN LENH ==============================

// Đọc lệnh bơm JSON, lấy trạng thái và mã yêu cầu.
void handlePumpCommand(const JsonDocument& doc) {
  const char* requestId = doc["requestId"] | "unknown";
  const char* command   = doc["pump"]      | "";

  // Giới hạn tùy chọn thời gian chạy của lệnh trong khoảng 1–300 giây.
  if (doc["maxRunSeconds"].is<int>()) {
    pumpMaxRunSec = constrain(doc["maxRunSeconds"].as<int>(),
                              MIN_RUN_SECONDS, MAX_RUN_SECONDS);
  }
  Serial.printf("[WEB] Lenh bom: %s (toi da %ds)\n", command, pumpMaxRunSec);

  // Chỉ thực hiện ON/OFF và bỏ lệnh đặt trùng trạng thái hiện tại.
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

// Đọc lệnh chế độ JSON và cặp ngưỡng tùy chọn.
void handleModeCommand(const JsonDocument& doc) {
  const char* mode = doc["mode"] | "";
  const int low  = doc["thresholdLow"]  | thresholdLow;
  const int high = doc["thresholdHigh"] | thresholdHigh;
  Serial.printf("[WEB] Lenh che do: %s, nguong %d-%d%%\n", mode, low, high);

  if      (strcmp(mode, "AUTO")   == 0) autoMode = true;
  else if (strcmp(mode, "MANUAL") == 0) autoMode = false;

  // Chỉ áp dụng cặp ngưỡng hợp lệ trong khoảng 0–100%.
  if (low >= 0 && high <= 100 && low < high) {
    thresholdLow  = low;
    thresholdHigh = high;
  } else {
    Serial.println("[CHIP] Nguong khong hop le, giu nguyen nguong cu");
  }

  Serial.printf("[CHIP] Che do: %s, nguong %d-%d%%\n", modeName(), thresholdLow, thresholdHigh);
  publishPumpState(doc["requestId"] | "mode-change");   // bao lai mode moi
}

// Giải mã JSON trước khi phân luồng lệnh theo topic bơm hoặc chế độ.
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

  // Đăng ký hai topic điều khiển và công bố trạng thái online dạng retained.
  mqtt.subscribe(topicPumpSet);
  mqtt.subscribe(topicModeSet);
  mqtt.publish(topicAvailability, "online", true);
  Serial.println("[MQTT] Da ket noi broker, dang cho lenh tu web");
  return true;
}

// Thử kết nối lại broker khi Wi-Fi hoạt động và đã đến kỳ thử lại.
void maintainMqtt(uint32_t nowMs) {
  static uint32_t lastAttemptMs = 0;
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  if (intervalElapsed(lastAttemptMs, MQTT_RETRY_INTERVAL_MS, nowMs)) connectMqtt();
}

// ============================== WIFI ==============================

// Bật Wi-Fi ở chế độ trạm, kết nối rồi chờ trong thời hạn đã đặt.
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

  // Cấu hình chân bơm ở chế độ xuất và khởi động ở trạng thái tắt.
  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);

  // Dùng ADC 12 bit cho độ ẩm đất và khởi tạo DHT22.
  analogReadResolution(12);
  dht.setup(DHT_PIN, DHTesp::DHT22);

  buildTopics();
  connectWifi();

  // Thiết lập broker, callback xử lý lệnh và tham số kết nối MQTT.
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setBufferSize(512);
  mqtt.setSocketTimeout(2);
  mqtt.setKeepAlive(30);

  if (WiFi.status() == WL_CONNECTED) connectMqtt();
}

void loop() {
  const uint32_t now = millis();

  // Duy trì kết nối Wi-Fi/MQTT và xử lý các bản tin chờ.
  maintainWifi(now);
  maintainMqtt(now);
  mqtt.loop();
  // Kiểm tra giới hạn chạy của bơm ở mọi vòng lặp.
  checkPumpTimeout(now);

  static uint32_t lastSampleMs = 0;
  // Mỗi 5 giây, đọc DHT22 và cảm biến độ ẩm đất.
  if (intervalElapsed(lastSampleMs, SAMPLE_INTERVAL_MS, now)) {
    const TempAndHumidity dhtData = dht.getTempAndHumidity();
    const bool dhtOk = (dht.getStatus() == DHTesp::ERROR_NONE) &&
                       !isnan(dhtData.temperature) && !isnan(dhtData.humidity);
    const float soil = readSoilPercent();

    // Gửi telemetry và chạy AUTO khi DHT22 trả về mẫu hợp lệ.
    if (dhtOk) {
      const float hum = constrain(dhtData.humidity, 0.0f, 100.0f);
      publishTelemetry(dhtData.temperature, hum, soil, now);
      Serial.printf("[DATA] %s | %.1fC | Dat %.0f%% | Bom %s | %s\n",
                    modeName(), dhtData.temperature, soil,
                    pumpOn ? "BAT" : "TAT",
                    mqtt.connected() ? "da gui" : "chua gui");
      if (autoMode) runAutoMode(soil, now);
    } else {
      // Khi đọc DHT22 lỗi, ghi log và tắt bơm nếu đang chạy.
      Serial.println("[CHIP] Loi doc DHT22");
      if (pumpOn) setPump(false, "sensor-fault");   // loi cam bien -> tat bom
    }
  }

  delay(LOOP_DELAY_MS);
}