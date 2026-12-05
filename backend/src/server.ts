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

const topicTelemetry = "garden/garden-01/telemetry";
const topicAvailability = "garden/garden-01/availability";
const topicPumpState = "garden/garden-01/pump/state";
const topicPumpSet = "garden/garden-01/pump/set";
const topicModeSet = "garden/garden-01/mode/set";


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
  save: SaveTelemetryService,
  onTelemetry: (sample) => io.emit("telemetry", sample),
  onHistoryUpdated: (event) => io.emit("history_updated", event),
  onSaveError: (error) => logger.error("DB", "Lỗi lưu số đo cảm biến:", error instanceof Error ? error.message : error),
});

const getDeviceState = () => ({
  espStatus,
  pumpStatus,
  pumpMode,
  latestTelemetry: telemetry.latest,
  serverNow: new Date().toISOString(),
});

infoModel.db.on("connected", () => {
  void GetLatestTelemetryService().then((sample) => {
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
      logger.info("ESP32", "Đã subscribe 3 topic MQTT");
    }
  });
});

client.on("error", (err) => {
  logger.error("ESP32", `Lỗi kết nối MQTT: ${err.message}`);
});

const parseTelemetryPayload = (raw: string): unknown => {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);

  // Format CSV tu chip.c++: "nhiet_do,do_am_dat"
  const parts = trimmed.split(",").map((part) => part.trim());
  if (parts.length === 2) {
    return { temperatureC: parts[0], humidityPercent: parts[1] };
  }
  throw new Error(`Định dạng telemetry không hợp lệ: "${trimmed}"`);
};

const parsePumpStatePayload = (
  raw: string
): { pump: "ON" | "OFF"; mode?: "AUTO" | "MANUAL" | undefined } => {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    const data = JSON.parse(trimmed);
    return {
      pump: data.pump === "ON" ? "ON" : "OFF",
      mode: data.mode === "AUTO" || data.mode === "MANUAL" ? data.mode : undefined,
    };
  }

  // Format CSV tu chip.c++: "ON,MANUAL" hoac "OFF,AUTO"
  const [rawPump, rawMode] = trimmed.split(",").map((part) => part.trim());
  return {
    pump: rawPump === "ON" ? "ON" : "OFF",
    mode: rawMode === "AUTO" || rawMode === "MANUAL" ? rawMode : undefined,
  };
};


export const sendPumpCommand = (
  pump: "ON" | "OFF",
  maxRunSeconds?: number
) => {
  const hasValidRunTime =
    typeof maxRunSeconds === "number" &&
    maxRunSeconds >= 1 &&
    maxRunSeconds <= 300;
  const payload = hasValidRunTime ? `${pump},${Math.round(maxRunSeconds)}` : pump;

  pumpStatus = pump;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicPumpSet, payload);
  logger.info("ESP32", `Gửi lệnh bơm -> ${payload}`);
};


export const sendModeCommand = (
  mode: "AUTO" | "MANUAL",
  thresholdLow?: number,
  thresholdHigh?: number
) => {
  const hasValidThresholds =
    typeof thresholdLow === "number" &&
    typeof thresholdHigh === "number" &&
    thresholdLow >= 0 &&
    thresholdHigh <= 100 &&
    thresholdLow < thresholdHigh;
  const payload = hasValidThresholds
    ? `${mode},${Math.round(thresholdLow)},${Math.round(thresholdHigh)}`
    : mode;

  pumpMode = mode;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicModeSet, payload);
  logger.info("ESP32", `Gửi lệnh chế độ -> ${payload}`);
};

// Nhận dữ liệu từ ESP32
client.on("message", async (topic, message) => {
  try {
    switch (topic) {
      case topicTelemetry: {
        const data = parseTelemetryPayload(message.toString());
        await telemetry.receive(data);
        break;
      }

      case topicAvailability: {
        const rawStatus = message.toString().trim();
        espStatus = rawStatus === "online" ? "online" : "offline";
        logger.info("ESP32", `Trạng thái thiết bị: ${espStatus}`);
        io.emit("device_status", { status: espStatus });
        break;
      }

      case topicPumpState: {
        const pumpData = parsePumpStatePayload(message.toString());
        pumpStatus = pumpData.pump;
        if (pumpData.mode) {
          pumpMode = pumpData.mode;
        }
        logger.info("ESP32", `Phản hồi bơm: ${pumpStatus} | Chế độ: ${pumpMode}`);
        io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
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

  socket.emit("initial_state", getDeviceState());
  socket.on("request_state", () => socket.emit("initial_state", getDeviceState()));

  socket.on("pump_control", (data: { pump: "ON" | "OFF"; maxRunSeconds?: number }) => {
    if (data?.pump === "ON" || data?.pump === "OFF") {
      sendPumpCommand(data.pump, data.maxRunSeconds);
    }
  });

  socket.on("turn_on_led", () => {
    sendPumpCommand("ON");
  });
  socket.on("turn_off_led", () => {
    sendPumpCommand("OFF");
  });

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

app.get("/api/device/status", (_req, res) => {
  res.json({
    statusCode: 200,
    data: getDeviceState(),
  });
});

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
