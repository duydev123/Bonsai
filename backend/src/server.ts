import dotenv from "dotenv";
dotenv.config({ path: new URL("../.env", import.meta.url) });

import express from "express";
import cors from "cors";
import { createServer as createHTTPServer } from "http";
import { Server } from "socket.io";
import mqtt from "mqtt";

import { ConnectToMongoDB } from "./configs/db.js";
import {
  GetLatestTelemetryService,
  InfoRoute,
  ParseTelemetryPayload,
  SaveTelemetryService,
  StartGardenAlerts,
  UserRoute,
  type TelemetryData,
} from "./modules/index.js";
import { GlobalErrorHandler, logger } from "./utils/index.js";

// ===== CẤU HÌNH & TRẠNG THÁI =====
// Cổng HTTP, MQTT broker và các topic giao tiếp với ESP32
const PORT = process.env.PORT || 3000;
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://broker.emqx.io:1883";

const topicTelemetry = "garden/garden-01/telemetry";
const topicAvailability = "garden/garden-01/availability";
const topicPumpState = "garden/garden-01/pump/state";
const topicPumpSet = "garden/garden-01/pump/set";
const topicModeSet = "garden/garden-01/mode/set";

// Trạng thái thiết bị lưu trong RAM để đồng bộ realtime với web
let espStatus: "online" | "offline" = "offline";
let pumpStatus: "ON" | "OFF" = "OFF";
let pumpMode: "MANUAL" | "AUTO" = "MANUAL";
let latestTelemetry: TelemetryData | null = null;

// Khởi tạo Express, HTTP server, Socket.IO và bộ theo dõi cảnh báo email
const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createHTTPServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

const emailAlerts = StartGardenAlerts();

// Gom trạng thái hiện tại của thiết bị để gửi cho client khi kết nối
const getDeviceState = () => ({
  espStatus,
  pumpStatus,
  pumpMode,
  latestTelemetry,
});

// ===== MQTT =====
// Kết nối MQTT broker và đăng ký nhận dữ liệu từ ESP32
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

client.on("close", () => {
  emailAlerts?.interruptMeasurements();
});

// Tách chuỗi phản hồi trạng thái bơm "ON/OFF,AUTO/MANUAL" từ ESP32
const parsePumpStatePayload = (
  raw: string,
): { pump: "ON" | "OFF"; mode?: "AUTO" | "MANUAL" | undefined } => {
  const [rawPump, rawMode] = raw.trim().split(",").map((part) => part.trim());
  return {
    pump: rawPump === "ON" ? "ON" : "OFF",
    mode: rawMode === "AUTO" || rawMode === "MANUAL" ? rawMode : undefined,
  };
};

// Gửi lệnh bật/tắt bơm xuống ESP32 (luôn chuyển về MANUAL) và đồng bộ lên web
const sendPumpCommand = (pump: "ON" | "OFF") => {
  pumpStatus = pump;
  pumpMode = "MANUAL";
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicPumpSet, pump);
  logger.info("ESP32", `Gửi lệnh bơm -> ${pump}`);
};

// Gửi lệnh đổi chế độ AUTO/MANUAL xuống ESP32 và đồng bộ lên web
const sendModeCommand = (mode: "AUTO" | "MANUAL") => {
  pumpMode = mode;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicModeSet, mode);
  logger.info("ESP32", `Gửi lệnh chế độ -> ${mode}`);
};

// Xử lý bản tin số đo từ ESP32: phát realtime, cập nhật cảnh báo và lưu MongoDB
const handleTelemetryMessage = async (raw: string, isRetained: boolean) => {
  const sample = ParseTelemetryPayload(raw);
  if (!sample) return;

  latestTelemetry = sample;
  io.emit("telemetry", sample);
  if (!isRetained) emailAlerts?.recordSample(sample);

  try {
    await SaveTelemetryService(sample);
    io.emit("history_updated");
  } catch (error) {
    logger.error("DB", "Lỗi lưu số đo cảm biến:", error instanceof Error ? error.message : error);
  }
};

// Lắng nghe và điều phối các bản tin MQTT theo topic
client.on("message", async (topic, message, packet) => {
  try {
    switch (topic) {
      case topicTelemetry:
        await handleTelemetryMessage(message.toString(), Boolean(packet.retain));
        break;

      case topicAvailability: {
        const rawStatus = message.toString().trim();
        espStatus = rawStatus === "online" ? "online" : "offline";
        if (!packet.retain) {
          if (rawStatus === "online") emailAlerts?.recordOnline();
          else if (rawStatus === "offline") emailAlerts?.interruptMeasurements();
        }
        logger.info("ESP32", `Trạng thái thiết bị: ${espStatus}`);
        io.emit("device_status", { status: espStatus });
        break;
      }

      case topicPumpState: {
        const pumpData = parsePumpStatePayload(message.toString());
        pumpStatus = pumpData.pump;
        if (pumpData.mode) pumpMode = pumpData.mode;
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

// ===== SOCKET.IO =====
// Xử lý kết nối realtime và lệnh điều khiển từ frontend
io.on("connection", (socket) => {
  logger.info("SOCKET", `Client kết nối: ${socket.id}`);

  socket.on("request_state", () => socket.emit("initial_state", getDeviceState()));

  socket.on("pump_control", (data: { pump: "ON" | "OFF" }) => {
    if (data?.pump === "ON" || data?.pump === "OFF") {
      sendPumpCommand(data.pump);
    }
  });

  socket.on("mode_control", (data: { mode: "AUTO" | "MANUAL" }) => {
    if (data?.mode === "AUTO" || data?.mode === "MANUAL") {
      sendModeCommand(data.mode);
    }
  });

  socket.on("disconnect", () => {
    logger.info("SOCKET", `Client ngắt kết nối: ${socket.id}`);
  });
});

// ===== REST ROUTES =====
// Gắn các route API và middleware xử lý lỗi toàn cục
app.use("/api/users", UserRoute);
app.use("/api/infos", InfoRoute);
app.use(GlobalErrorHandler);

// ===== KHỞI ĐỘNG =====
// Kết nối MongoDB, khôi phục số đo gần nhất và mở cổng HTTP server
void ConnectToMongoDB()
  .then(() => GetLatestTelemetryService())
  .then((sample) => {
    if (!sample || latestTelemetry) return;
    latestTelemetry = sample;
    io.emit("telemetry", sample);
  })
  .catch((error: unknown) => {
    logger.error("DB", "Không khôi phục được số đo gần nhất:", error instanceof Error ? error.message : error);
  });

httpServer.listen(PORT, () => {
  logger.info("WEB", `Server đang chạy tại cổng ${PORT}`);
});
