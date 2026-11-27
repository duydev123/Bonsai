import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import { createServer as createHTTPServer } from "http";
import { Server } from "socket.io";
import mqtt from "mqtt";

import { ConnectToMongoDB } from "./configs/db.js";
import infoModel from "./modules/infos/info.model.js";
import InfoRoute from "./modules/infos/info.route.js";
import UserRoute from "./modules/users/user.route.js";

// ============================== CONFIG ==============================
const PORT = process.env.PORT || 3000;
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://broker.emqx.io:1883";
const DEVICE_ID = process.env.DEVICE_ID || "garden-01";

// MQTT Topics khớp chính xác với wokwi.c
const topicTelemetry = `garden/${DEVICE_ID}/telemetry`;
const topicAvailability = `garden/${DEVICE_ID}/availability`;
const topicPumpState = `garden/${DEVICE_ID}/pump/state`;
const topicPumpSet = `garden/${DEVICE_ID}/pump/set`;
const topicModeSet = `garden/${DEVICE_ID}/mode/set`;

// ============================== INTERFACES & STATE ==================
export interface TelemetryData {
  deviceId?: string | undefined;
  temperatureC?: number | undefined;
  humidityPercent?: number | undefined;
  updatedAt?: Date | undefined;
}

let espStatus: "online" | "offline" = "offline";
let pumpStatus: "ON" | "OFF" = "OFF";
let pumpMode: "MANUAL" | "AUTO" = "MANUAL";
let latestTelemetry: TelemetryData | null = null;

// ============================== EXPRESS & SOCKET ====================
const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createHTTPServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

// ============================== MQTT CLIENT =========================
const client = mqtt.connect(MQTT_BROKER);

client.on("connect", () => {
  console.log(`Backend đã kết nối Broker MQTT: ${MQTT_BROKER}`);

  // Subscribe đúng tất cả topic mà ESP32 Wokwi gửi lên
  client.subscribe([topicTelemetry, topicAvailability, topicPumpState], (err) => {
    if (err) {
      console.error("Lỗi khi subscribe topics:", err);
    } else {
      console.log(`Đã subscribe thành công các topic cho thiết bị: ${DEVICE_ID}`);
      console.log(` - ${topicTelemetry}`);
      console.log(` - ${topicAvailability}`);
      console.log(` - ${topicPumpState}`);
    }
  });
});

client.on("error", (err) => {
  console.error("MQTT Client error:", err.message);
});

// Hàm điều khiển bơm gửi sang ESP32
export const sendPumpCommand = (
  pump: "ON" | "OFF",
  maxRunSeconds?: number,
  requestId?: string
) => {
  const payload: { pump: "ON" | "OFF"; requestId: string; maxRunSeconds?: number | undefined } = {
    pump,
    requestId: requestId || `req-${Date.now()}`,
  };

  if (
    typeof maxRunSeconds === "number" &&
    maxRunSeconds >= 1 &&
    maxRunSeconds <= 300
  ) {
    payload.maxRunSeconds = maxRunSeconds;
  }

  client.publish(topicPumpSet, JSON.stringify(payload));
  console.log(`[MQTT OUT] Gửi lệnh bơm:`, payload);
};

// Hàm cài đặt chế độ (AUTO / MANUAL) gửi sang ESP32
export const sendModeCommand = (
  mode: "AUTO" | "MANUAL",
  thresholdLow?: number,
  thresholdHigh?: number
) => {
  const payload: {
    mode: "AUTO" | "MANUAL";
    thresholdLow?: number | undefined;
    thresholdHigh?: number | undefined;
  } = { mode };

  if (
    typeof thresholdLow === "number" &&
    typeof thresholdHigh === "number" &&
    thresholdLow >= 0 &&
    thresholdHigh <= 100 &&
    thresholdLow < thresholdHigh
  ) {
    payload.thresholdLow = thresholdLow;
    payload.thresholdHigh = thresholdHigh;
  }

  client.publish(topicModeSet, JSON.stringify(payload));
  console.log(`[MQTT OUT] Gửi lệnh chế độ:`, payload);
};

// Nhận dữ liệu từ ESP32 Wokwi
client.on("message", async (topic, message) => {
  try {
    switch (topic) {
      case topicTelemetry: {
        const data = JSON.parse(message.toString());
        const temp = parseFloat(data.temperatureC);
        const hum = parseFloat(data.humidityPercent);

        const device = (typeof data.deviceId === "string" ? data.deviceId : DEVICE_ID);

        latestTelemetry = {
          deviceId: device,
          temperatureC: isNaN(temp) ? undefined : temp,
          humidityPercent: isNaN(hum) ? undefined : hum,
          updatedAt: new Date(),
        };

        // Bắn Socket realtime tới Frontend
        io.emit("telemetry", latestTelemetry);

        // Lưu vào MongoDB (nếu dữ liệu hợp lệ)
        if (!isNaN(temp) && !isNaN(hum)) {
          await infoModel.create({
            deviceId: device,
            temperature: temp,
            moisture: hum,
          }).catch((dbErr: any) => {
            console.error("Lỗi khi lưu telemetry vào DB:", dbErr.message);
          });
        }
        break;
      }

      case topicAvailability: {
        const rawStatus = message.toString().trim();
        espStatus = rawStatus === "online" ? "online" : "offline";
        console.log(`[DEVICE STATUS] ESP32 ${DEVICE_ID} hiện tại: ${espStatus}`);
        io.emit("device_status", { status: espStatus });
        break;
      }

      case topicPumpState: {
        const pumpData = JSON.parse(message.toString());
        pumpStatus = pumpData.pump === "ON" ? "ON" : "OFF";
        if (pumpData.mode === "AUTO" || pumpData.mode === "MANUAL") {
          pumpMode = pumpData.mode;
        }
        console.log(`[PUMP STATE] Bơm: ${pumpStatus}, Chế độ: ${pumpMode}`);
        io.emit("pump_state", {
          pump: pumpStatus,
          mode: pumpMode,
          requestId: pumpData.requestId,
        });
        break;
      }

      default:
        break;
    }
  } catch (error) {
    console.error(`Lỗi xử lý message từ topic ${topic}:`, error);
  }
});

// ============================== SOCKET.IO ===========================
io.on("connection", (socket) => {
  console.log(`Frontend socket connected: ${socket.id}`);

  // Gửi trạng thái ban đầu ngay khi client kết nối
  socket.emit("initial_state", {
    espStatus,
    pumpStatus,
    pumpMode,
    latestTelemetry,
  });

  // Điều khiển bơm qua Socket
  socket.on("pump_control", (data: { pump: "ON" | "OFF"; maxRunSeconds?: number }) => {
    if (data?.pump === "ON" || data?.pump === "OFF") {
      sendPumpCommand(data.pump, data.maxRunSeconds);
    }
  });

  // Tương thích ngược với socket event cũ của bạn
  socket.on("turn_on_led", () => {
    sendPumpCommand("ON");
  });
  socket.on("turn_off_led", () => {
    sendPumpCommand("OFF");
  });

  // Cài đặt chế độ AUTO / MANUAL qua Socket
  socket.on("mode_control", (data: {
    mode: "AUTO" | "MANUAL";
    thresholdLow?: number;
    thresholdHigh?: number;
  }) => {
    if (data?.mode === "AUTO" || data?.mode === "MANUAL") {
      sendModeCommand(data.mode, data.thresholdLow, data.thresholdHigh);
    }
  });

  socket.on("disconnect", () => {
    console.log(`Frontend socket disconnected: ${socket.id}`);
  });
});

// ============================== REST ROUTES =========================
app.use("/api/users", UserRoute);
app.use("/api/infos", InfoRoute);

// API kiểm tra trạng thái thiết bị và dữ liệu mới nhất
app.get("/api/device/status", (_req, res) => {
  res.json({
    statusCode: 200,
    data: {
      deviceId: DEVICE_ID,
      espStatus,
      pumpStatus,
      pumpMode,
      latestTelemetry,
    },
  });
});

// API điều khiển bơm từ HTTP
app.post("/api/device/pump", (req, res) => {
  const { pump, maxRunSeconds } = req.body;
  if (pump !== "ON" && pump !== "OFF") {
    return res.status(400).json({ error: "Tham số 'pump' phải là 'ON' hoặc 'OFF'" });
  }

  sendPumpCommand(pump, maxRunSeconds);
  return res.json({
    statusCode: 200,
    message: `Đã gửi lệnh bật/tắt bơm (${pump}) thành công`,
  });
});

// API cấu hình chế độ tưới từ HTTP
app.post("/api/device/mode", (req, res) => {
  const { mode, thresholdLow, thresholdHigh } = req.body;
  if (mode !== "AUTO" && mode !== "MANUAL") {
    return res.status(400).json({ error: "Tham số 'mode' phải là 'AUTO' hoặc 'MANUAL'" });
  }

  sendModeCommand(mode, thresholdLow, thresholdHigh);
  return res.json({
    statusCode: 200,
    message: `Đã gửi cấu hình chế độ (${mode}) thành công`,
  });
});

// ============================== BOOTSTRAP ===========================
ConnectToMongoDB();

httpServer.listen(PORT, () => {
  console.log(`Server & Socket.IO is listening at port ${PORT}`);
});
