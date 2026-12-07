#include <WiFi.h>
#include <PubSubClient.h>
#include <DHTesp.h>
#include <esp_timer.h>

// ===== CAU HINH =====
// Thiết lập mạng Wi-Fi và broker MQTT cho firmware mô phỏng.
const char* WIFI_SSID = "CirkitWifi";   // Wokwi: "Wokwi-GUEST"
const char* WIFI_PASS = "";
const char* MQTT_HOST = "broker.emqx.io";
const int   MQTT_PORT = 1883;

// Khai báo topic gửi số đo, báo kết nối, nhận lệnh và phản hồi trạng thái bơm.
const char* TOPIC_TELEMETRY    = "garden/garden-01/telemetry";
const char* TOPIC_PUMP_SET     = "garden/garden-01/pump/set";
const char* TOPIC_PUMP_STATE   = "garden/garden-01/pump/state";
const char* TOPIC_MODE_SET     = "garden/garden-01/mode/set";
const char* TOPIC_AVAILABILITY = "garden/garden-01/availability";

// Độ ẩm đất dùng GPIO34, DHT22 dùng GPIO21 và chân điều khiển bơm là GPIO27.
const int SOIL_PIN = 34;
const int DHT_PIN  = 21;
const int PUMP_PIN = 27;

// Bien tro: DRY = 0, WET = 4095 | Cam bien that: DRY = 4095, WET = 1200
const int SOIL_DRY_RAW = 0;
const int SOIL_WET_RAW = 4095;

// Lấy mẫu mỗi 5 giây, thử lại MQTT mỗi 5 giây và Wi-Fi mỗi 10 giây.
const unsigned long long SAMPLE_MS     = 5000;
const unsigned long long MQTT_RETRY_MS = 5000;
const unsigned long long WIFI_RETRY_MS = 10000;
// Chế độ AUTO chờ 30 giây sau khi dừng bơm rồi mới cho phép bật lại.
const unsigned long long COOLDOWN_MS   = 30000;

const int DEFAULT_PUMP_RUN_SEC = 10;

// ===== TRANG THAI =====
WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp       dht;

// Giữ trạng thái bơm, chế độ, các mốc chạy và cặp ngưỡng độ ẩm.
String clientId;
bool pumpOn = false, pumpStoppedOnce = false, autoMode = false;
unsigned long long pumpStartedMs = 0, pumpStoppedMs = 0;
int pumpMaxRunSec = DEFAULT_PUMP_RUN_SEC, thresholdLow = 35, thresholdHigh = 55;

// ===== TIEN ICH =====
// Đổi đồng hồ ESP32 từ micro giây sang mili giây.
unsigned long long nowMs() {
  return esp_timer_get_time() / 1000;
}

// Kiểm tra đã đến kỳ chạy và cập nhật mốc lần chạy vừa qua.
bool every(unsigned long long &last, unsigned long long ms, unsigned long long now) {
  if (now < last || now - last < ms) return false;
  last = now;
  return true;
}

// Vấn đáp — Đọc ADC độ ẩm đất trên GPIO34, nội suy theo mốc khô/ướt và giới hạn 0–100%.
float readSoilPercent() {
  float pct = (analogRead(SOIL_PIN) - SOIL_DRY_RAW) * 100.0f / (SOIL_WET_RAW - SOIL_DRY_RAW);
  return constrain(pct, 0.0f, 100.0f);
}

// ===== BOM & TU DONG =====
// Đưa trạng thái chân điều khiển bơm và chế độ hiện tại về backend qua CSV.
void publishPumpState() {
  if (!mqtt.connected()) return;
  String msg = String(pumpOn ? "ON" : "OFF") + "," + (autoMode ? "AUTO" : "MANUAL");
  mqtt.publish(TOPIC_PUMP_STATE, msg.c_str());
}

// Đổi trạng thái bơm rồi công bố kết quả nếu giá trị yêu cầu khác hiện tại.
void setPump(bool turnOn) {
  if (pumpOn == turnOn) return;
  pumpOn = turnOn;
  // Vấn đáp — Xuất HIGH hoặc LOW trên GPIO27 để điều khiển bơm.
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);
  Serial.printf("[CHIP] Bom %s\n", turnOn ? "BAT" : "TAT");

  // Lưu mốc bật để giới hạn thời gian chạy hoặc mốc tắt để tính thời gian nghỉ.
  if (turnOn) {
    pumpStartedMs = nowMs();
  } else {
    pumpStoppedMs = nowMs();
    pumpStoppedOnce = true;
  }
  publishPumpState();
}

// ===== CHE DO MANUAL (chi nghe lenh tu web, tu tat sau pumpMaxRunSec) =====
void runManualMode(unsigned long long now) {
  if (pumpOn && now >= pumpStartedMs && (now - pumpStartedMs >= (unsigned long long)pumpMaxRunSec * 1000ULL)) {
    Serial.printf("[MANUAL] Bom du %ds -> tat\n", pumpMaxRunSec);
    setPump(false);
  }
}

// ===== CHE DO AUTO (tu dong tuoi theo nguong do am dat) =====
void runAutoMode(float soil, unsigned long long now) {
  if (pumpOn && now >= pumpStartedMs && (now - pumpStartedMs >= (unsigned long long)pumpMaxRunSec * 1000ULL)) {
    Serial.printf("[AUTO] Bom du %ds -> nghi\n", pumpMaxRunSec);
    setPump(false);
    return;
  }

  // AUTO bật khi đất dưới ngưỡng thấp và đã nghỉ đủ, tắt khi đất vượt ngưỡng cao.
  bool cooledDown = !pumpStoppedOnce || (now >= pumpStoppedMs && (now - pumpStoppedMs >= COOLDOWN_MS));
  if (!pumpOn && soil < thresholdLow && cooledDown) {
    setPump(true);
  } else if (pumpOn && soil > thresholdHigh) {
    setPump(false);
  }
}

// ===== MQTT =====
// Tách lệnh ON/OFF và thời gian chạy tùy chọn từ bản tin dạng CSV.
void handlePumpCommand(const String &msg) {
  int c = msg.indexOf(',');
  String cmd = (c < 0) ? msg : msg.substring(0, c);
  pumpMaxRunSec = (c >= 0)
    ? constrain(msg.substring(c + 1).toInt(), 1, 300)
    : DEFAULT_PUMP_RUN_SEC;

  if (cmd != "ON" && cmd != "OFF") return;

  // Lenh bat/tat truc tiep tu web luon chuyen ve MANUAL
  autoMode = false;
  // Lệnh ON lặp lại sẽ đặt lại mốc bắt đầu, còn OFF lặp lại sẽ báo lại trạng thái.
  if (cmd == "ON") {
    if (pumpOn) {
      pumpStartedMs = nowMs();
      publishPumpState();
    } else {
      setPump(true);
    }
  } else {
    if (!pumpOn) publishPumpState();
    else setPump(false);
  }
}

// Tách chế độ và hai ngưỡng tùy chọn từ bản tin dạng CSV.
void handleModeCommand(const String &msg) {
  int c1 = msg.indexOf(',');
  int c2 = (c1 < 0) ? -1 : msg.indexOf(',', c1 + 1);
  String mode = (c1 < 0) ? msg : msg.substring(0, c1);

  if (mode == "AUTO")        autoMode = true;
  else if (mode == "MANUAL") autoMode = false;
  else return;

  // Chỉ lưu cặp ngưỡng khi nằm trong 0–100% và ngưỡng thấp nhỏ hơn ngưỡng cao.
  if (c1 >= 0 && c2 >= 0) {
    int low  = msg.substring(c1 + 1, c2).toInt();
    int high = msg.substring(c2 + 1).toInt();
    if (low >= 0 && high <= 100 && low < high) {
      thresholdLow  = low;
      thresholdHigh = high;
    }
  }
  Serial.printf("[CHIP] %s (%d-%d%%)\n", autoMode ? "AUTO" : "MANUAL", thresholdLow, thresholdHigh);
  publishPumpState();
}

// Đọc các byte MQTT thành chuỗi và chọn hàm xử lý dựa theo topic.
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String t = topic;
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  msg.trim();

  if (t == TOPIC_PUMP_SET)      handlePumpCommand(msg);
  else if (t == TOPIC_MODE_SET) handleModeCommand(msg);
}

// Kết nối Wi-Fi và chờ tối đa 15 giây cho mỗi lần thử.
void connectWifi() {
  Serial.printf("[WIFI] Ket noi '%s'", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long long start = nowMs();
  while (WiFi.status() != WL_CONNECTED && nowMs() - start < 15000) {
    delay(250);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED)
    Serial.printf("\n[WIFI] OK - IP: %s\n", WiFi.localIP().toString().c_str());
  else
    Serial.println("\n[WIFI] That bai, thu lai sau");
}

void connectMqtt() {
  // Đặt MQTT Last Will offline để broker công bố khi mất kết nối đột ngột.
  if (!mqtt.connect(clientId.c_str(), nullptr, nullptr, TOPIC_AVAILABILITY, 0, true, "offline")) {
    Serial.printf("[MQTT] Loi rc=%d\n", mqtt.state());
    return;
  }
  // Đăng ký topic lệnh, công bố online dạng retained và gửi lại trạng thái bơm.
  mqtt.subscribe(TOPIC_PUMP_SET);
  mqtt.subscribe(TOPIC_MODE_SET);
  mqtt.publish(TOPIC_AVAILABILITY, "online", true);
  publishPumpState();
  Serial.println("[MQTT] OK");
}

// ===== MAIN =====
void setup() {
  Serial.begin(115200);
  // Cấu hình GPIO27 là chân xuất và mặc định tắt bơm.
  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);

  // Dùng ADC 12 bit và DHT22 cho hai đầu vào cảm biến.
  analogReadResolution(12);
  dht.setup(DHT_PIN, DHTesp::DHT22);  // Cam bien that DHT11 thi doi thanh DHTesp::DHT11

  // Tạo mã MQTT client có phần ngẫu nhiên để giảm trùng ID.
  clientId = "esp32-" + String(esp_random() & 0xFFFF, HEX);

  WiFi.mode(WIFI_STA);
  connectWifi();

  // Cấu hình broker và hàm nhận lệnh trước khi kết nối.
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setSocketTimeout(2);
  mqtt.setKeepAlive(30);
  if (WiFi.status() == WL_CONNECTED) connectMqtt();
}

void loop() {
  unsigned long long now = nowMs();
  static unsigned long long lastWifi = 0, lastMqtt = 0, lastSample = 0;

  // Thử kết nối lại Wi-Fi/MQTT theo chu kỳ và duy trì vòng xử lý MQTT.
  if (WiFi.status() != WL_CONNECTED && every(lastWifi, WIFI_RETRY_MS, now)) connectWifi();
  if (WiFi.status() == WL_CONNECTED && !mqtt.connected() && every(lastMqtt, MQTT_RETRY_MS, now)) connectMqtt();

  mqtt.loop();
  now = nowMs();

  // Trong MANUAL, kiểm tra thời gian chạy bơm ở mỗi vòng lặp.
  if (!autoMode) {
    runManualMode(now);
  }

  // Đến chu kỳ lấy mẫu, đọc nhiệt độ từ DHT22 và độ ẩm đất từ ADC.
  if (every(lastSample, SAMPLE_MS, now)) {
    float temp = dht.getTemperature();
    bool dhtOk = (dht.getStatus() == DHTesp::ERROR_NONE) && !isnan(temp);
    // Đọc độ ẩm đất dùng chung cho số đo gửi lên web và điều khiển AUTO.
    float soil = readSoilPercent();

    // Chỉ gửi số đo khi DHT trả về nhiệt độ hợp lệ và MQTT đã kết nối.
    if (dhtOk) {
      if (mqtt.connected()) {
        // Đóng gói nhiệt độ và độ ẩm đất thành CSV với một chữ số thập phân.
        String msg = String(temp, 1) + "," + String(soil, 1);
        // Vấn đáp — ESP32 gửi số đo đất lên MQTT tại dòng publish này.
        mqtt.publish(TOPIC_TELEMETRY, msg.c_str());
      }
      Serial.printf("[DATA] %s | %.1fC | Dat %.0f%% | Bom %s\n",
                    autoMode ? "AUTO" : "MANUAL", temp, soil, pumpOn ? "BAT" : "TAT");
    } else {
      Serial.println("[CHIP] Loi doc nhiet do");
    }

    // Chi tu dong dieu khien may bom khi dang o che do AUTO
    if (autoMode) {
      runAutoMode(soil, now);
    }
  }

  delay(10);
}