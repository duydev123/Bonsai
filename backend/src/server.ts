import dotenv from "dotenv";
dotenv.config({ path: new URL("../.env", import.meta.url) });

import express from "express";
import cors from "cors";
import { createServer as createHTTPServer } from "http";
import { Server } from "socket.io";
import mqtt from "mqtt";

import { ConnectToMongoDB } from "./configs/db.js";
import infoModel from "./modules/infos/info.model.js";
import { GetLatestTelemetryService, SaveTelemetryService } from "./modules/infos/info.service.js";
import { TelemetryReceiver } from "./modules/infos/telemetry.js";
import InfoRoute from "./modules/infos/info.route.js";
import UserRoute from "./modules/users/user.route.js";
import { GlobalErrorHandler } from "./utils/ErrorHandler.js";
import { logger } from "./utils/logger.js";


const PORT = process.env.PORT || 3000;
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://broker.emqx.io:1883";
const DEVICE_ID = process.env.DEVICE_ID || "garden-01";


const topicTelemetry = `garden/${DEVICE_ID}/telemetry`;
const topicAvailability = `garden/${DEVICE_ID}/availability`;
const topicPumpState = `garden/${DEVICE_ID}/pump/state`;
const topicPumpSet = `garden/${DEVICE_ID}/pump/set`;
const topicModeSet = `garden/${DEVICE_ID}/mode/set`;


let espStatus: "online" | "offline" = "offline";
let pumpStatus: "ON" | "OFF" = "OFF";
let pumpMode: "MANUAL" | "AUTO" = "MANUAL";


const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createHTTPServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

const telemetry = new TelemetryReceiver({
  deviceId: DEVICE_ID,
  save: SaveTelemetryService,
  onTelemetry: (sample) => io.emit("telemetry", sample),
  onHistoryUpdated: (event) => io.emit("history_updated", event),
  onSaveError: (error) => logger.error("DB", "Lỗi lưu số đo cảm biến:", error instanceof Error ? error.message : error),
});

const getDeviceState = () => ({
  deviceId: DEVICE_ID,
  espStatus,
  pumpStatus,
  pumpMode,
  latestTelemetry: telemetry.latest,
  serverNow: new Date().toISOString(),
});

// Rebuild the last reading after a restart/reconnect without overwriting a newer live sample.
infoModel.db.on("connected", () => {
  void GetLatestTelemetryService(DEVICE_ID).then((sample) => {
    if (sample) telemetry.restore(sample);
  }).catch((error: unknown) => {
    logger.error("DB", "Không khôi phục được số đo gần nhất:", error instanceof Error ? error.message : error);
  });
});


const client = mqtt.connect(MQTT_BROKER);

client.on("connect", () => {
  logger.info("ESP32", `Đã kết nối MQTT broker: ${MQTT_BROKER}`);

  client.subscribe([topicTelemetry, topicAvailability, topicPumpState], (err) => {
    if (err) {
      logger.error("ESP32", "Lỗi subscribe topics:", err.message);
    } else {
      logger.info("ESP32", `Đã subscribe 3 topic cho thiết bị ${DEVICE_ID}`);
    }
  });
});

client.on("error", (err) => {
  logger.error("ESP32", `Lỗi kết nối MQTT: ${err.message}`);
});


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

  pumpStatus = pump;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode, requestId: payload.requestId });
  client.publish(topicPumpSet, JSON.stringify(payload));
  logger.info("ESP32", `Gửi lệnh bơm -> ${pump}`);
};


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

  pumpMode = mode;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicModeSet, JSON.stringify(payload));
  logger.info("ESP32", `Gửi lệnh chế độ -> ${mode}`);
};

// Nhận dữ liệu từ ESP32 Wokwi
client.on("message", async (topic, message) => {
  try {
    switch (topic) {
      case topicTelemetry: {
        const data = JSON.parse(message.toString());
        await telemetry.receive(data);
        break;
      }

      case topicAvailability: {
        const rawStatus = message.toString().trim();
        espStatus = rawStatus === "online" ? "online" : "offline";
        logger.info("ESP32", `Trạng thái ${DEVICE_ID}: ${espStatus}`);
        io.emit("device_status", { status: espStatus });
        break;
      }

      case topicPumpState: {
        const pumpData = JSON.parse(message.toString());
        pumpStatus = pumpData.pump === "ON" ? "ON" : "OFF";
        if (pumpData.mode === "AUTO" || pumpData.mode === "MANUAL") {
          pumpMode = pumpData.mode;
        }
        logger.info("ESP32", `Phản hồi bơm: ${pumpStatus} | Chế độ: ${pumpMode}`);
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
    logger.error("ESP32", `Lỗi xử lý dữ liệu từ ${topic}:`, error instanceof Error ? error.message : error);
  }
});

// ============================== SOCKET.IO ===========================
io.on("connection", (socket) => {
  logger.info("SOCKET", `Client kết nối: ${socket.id}`);

  // Gửi trạng thái ban đầu ngay khi client kết nối
  socket.emit("initial_state", getDeviceState());
  // A page may register listeners after Socket.IO has already connected.
  socket.on("request_state", () => socket.emit("initial_state", getDeviceState()));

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
    logger.info("SOCKET", `Client ngắt kết nối: ${socket.id}`);
  });
});

// ============================== REST ROUTES =========================
app.use("/api/users", UserRoute);
app.use("/api/infos", InfoRoute);

// API kiểm tra trạng thái thiết bị và dữ liệu mới nhất
app.get("/api/device/status", (_req, res) => {
  res.json({
    statusCode: 200,
    data: getDeviceState(),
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

app.use(GlobalErrorHandler);

// ============================== BOOTSTRAP ===========================
ConnectToMongoDB();

httpServer.listen(PORT, () => {
  logger.info("WEB", `Server đang chạy tại cổng ${PORT}`);
});
