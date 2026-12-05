#include <WiFi.h>
#include <PubSubClient.h>
#include <DHTesp.h>
#include <esp_timer.h>

// ===== CAU HINH =====
const char* WIFI_SSID = "CirkitWifi";   // Wokwi: "Wokwi-GUEST"
const char* WIFI_PASS = "";
const char* MQTT_HOST = "broker.emqx.io";
const int   MQTT_PORT = 1883;

const char* TOPIC_TELEMETRY    = "garden/garden-01/telemetry";
const char* TOPIC_PUMP_SET     = "garden/garden-01/pump/set";
const char* TOPIC_PUMP_STATE   = "garden/garden-01/pump/state";
const char* TOPIC_MODE_SET     = "garden/garden-01/mode/set";
const char* TOPIC_AVAILABILITY = "garden/garden-01/availability";

const int SOIL_PIN = 34;
const int DHT_PIN  = 21;
const int PUMP_PIN = 27;

// Bien tro: DRY = 0, WET = 4095 | Cam bien that: DRY = 4095, WET = 1200
const int SOIL_DRY_RAW = 0;
const int SOIL_WET_RAW = 4095;

const unsigned long long SAMPLE_MS     = 5000;
const unsigned long long MQTT_RETRY_MS = 5000;
const unsigned long long WIFI_RETRY_MS = 10000;
const unsigned long long COOLDOWN_MS   = 30000;

const int DEFAULT_PUMP_RUN_SEC = 10;

// ===== TRANG THAI =====
WiFiClient   wifiClient;
PubSubClient mqtt(wifiClient);
DHTesp       dht;

String clientId;
bool pumpOn = false, pumpStoppedOnce = false, autoMode = false;
unsigned long long pumpStartedMs = 0, pumpStoppedMs = 0;
int pumpMaxRunSec = DEFAULT_PUMP_RUN_SEC, thresholdLow = 35, thresholdHigh = 55;

// ===== TIEN ICH =====
unsigned long long nowMs() {
  return esp_timer_get_time() / 1000;
}

bool every(unsigned long long &last, unsigned long long ms, unsigned long long now) {
  if (now < last || now - last < ms) return false;
  last = now;
  return true;
}

float readSoilPercent() {
  float pct = (analogRead(SOIL_PIN) - SOIL_DRY_RAW) * 100.0f / (SOIL_WET_RAW - SOIL_DRY_RAW);
  return constrain(pct, 0.0f, 100.0f);
}

// ===== BOM & TU DONG =====
void publishPumpState() {
  if (!mqtt.connected()) return;
  String msg = String(pumpOn ? "ON" : "OFF") + "," + (autoMode ? "AUTO" : "MANUAL");
  mqtt.publish(TOPIC_PUMP_STATE, msg.c_str());
}

void setPump(bool turnOn) {
  if (pumpOn == turnOn) return;
  pumpOn = turnOn;
  digitalWrite(PUMP_PIN, turnOn ? HIGH : LOW);
  Serial.printf("[CHIP] Bom %s\n", turnOn ? "BAT" : "TAT");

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

  bool cooledDown = !pumpStoppedOnce || (now >= pumpStoppedMs && (now - pumpStoppedMs >= COOLDOWN_MS));
  if (!pumpOn && soil < thresholdLow && cooledDown) {
    setPump(true);
  } else if (pumpOn && soil > thresholdHigh) {
    setPump(false);
  }
}

// ===== MQTT =====
void handlePumpCommand(const String &msg) {
  int c = msg.indexOf(',');
  String cmd = (c < 0) ? msg : msg.substring(0, c);
  pumpMaxRunSec = (c >= 0)
    ? constrain(msg.substring(c + 1).toInt(), 1, 300)
    : DEFAULT_PUMP_RUN_SEC;

  if (cmd != "ON" && cmd != "OFF") return;

  // Lenh bat/tat truc tiep tu web luon chuyen ve MANUAL
  autoMode = false;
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

void handleModeCommand(const String &msg) {
  int c1 = msg.indexOf(',');
  int c2 = (c1 < 0) ? -1 : msg.indexOf(',', c1 + 1);
  String mode = (c1 < 0) ? msg : msg.substring(0, c1);

  if (mode == "AUTO")        autoMode = true;
  else if (mode == "MANUAL") autoMode = false;
  else return;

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

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String t = topic;
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  msg.trim();

  if (t == TOPIC_PUMP_SET)      handlePumpCommand(msg);
  else if (t == TOPIC_MODE_SET) handleModeCommand(msg);
}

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
  if (!mqtt.connect(clientId.c_str(), nullptr, nullptr, TOPIC_AVAILABILITY, 0, true, "offline")) {
    Serial.printf("[MQTT] Loi rc=%d\n", mqtt.state());
    return;
  }
  mqtt.subscribe(TOPIC_PUMP_SET);
  mqtt.subscribe(TOPIC_MODE_SET);
  mqtt.publish(TOPIC_AVAILABILITY, "online", true);
  publishPumpState();
  Serial.println("[MQTT] OK");
}

// ===== MAIN =====
void setup() {
  Serial.begin(115200);
  pinMode(PUMP_PIN, OUTPUT);
  digitalWrite(PUMP_PIN, LOW);

  analogReadResolution(12);
  dht.setup(DHT_PIN, DHTesp::DHT22);  // Cam bien that DHT11 thi doi thanh DHTesp::DHT11

  clientId = "esp32-" + String(esp_random() & 0xFFFF, HEX);

  WiFi.mode(WIFI_STA);
  connectWifi();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqtt.setSocketTimeout(2);
  mqtt.setKeepAlive(30);
  if (WiFi.status() == WL_CONNECTED) connectMqtt();
}

void loop() {
  unsigned long long now = nowMs();
  static unsigned long long lastWifi = 0, lastMqtt = 0, lastSample = 0;

  if (WiFi.status() != WL_CONNECTED && every(lastWifi, WIFI_RETRY_MS, now)) connectWifi();
  if (WiFi.status() == WL_CONNECTED && !mqtt.connected() && every(lastMqtt, MQTT_RETRY_MS, now)) connectMqtt();

  mqtt.loop();
  now = nowMs();

  if (!autoMode) {
    runManualMode(now);
  }

  if (every(lastSample, SAMPLE_MS, now)) {
    float temp = dht.getTemperature();
    bool dhtOk = (dht.getStatus() == DHTesp::ERROR_NONE) && !isnan(temp);
    float soil = readSoilPercent();

    if (dhtOk) {
      if (mqtt.connected()) {
        String msg = String(temp, 1) + "," + String(soil, 1);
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