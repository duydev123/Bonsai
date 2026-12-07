import dotenv from "dotenv";
// Đọc cấu hình từ backend/.env trước khi khởi tạo các kết nối.
dotenv.config({ path: new URL("../.env", import.meta.url) });

import express from "express";
import cors from "cors";
import { createServer as createHTTPServer } from "http";
import { Server } from "socket.io";
import mqtt from "mqtt";

import { ConnectToMongoDB } from "./configs/db.js";
import { StartGardenEmailAlerts } from "./modules/alerts/email-alert.service.js";
import infoModel from "./modules/infos/info.model.js";
import { GetLatestTelemetryService, SaveTelemetryService } from "./modules/infos/info.service.js";
import { ParseTelemetryPayload, TelemetryReceiver } from "./modules/infos/telemetry.js";
import InfoRoute from "./modules/infos/info.route.js";
import UserRoute from "./modules/users/user.route.js";
import { GlobalErrorHandler } from "./utils/ErrorHandler.js";
import { logger } from "./utils/logger.js";


// Cổng HTTP dùng chung cho REST API và Socket.IO.
const PORT = process.env.PORT || 3000;
// Broker MQTT chuyển tiếp bản tin và lệnh giữa backend với ESP32.
const MQTT_BROKER = process.env.MQTT_BROKER || "mqtt://broker.emqx.io:1883";
const DEVICE_ID = "garden-01";

// ESP32 gửi số đo lên telemetry, báo online/offline qua availability và báo trạng thái bơm qua pump/state.
const topicTelemetry = `garden/${DEVICE_ID}/telemetry`;
const topicAvailability = `garden/${DEVICE_ID}/availability`;
const topicPumpState = `garden/${DEVICE_ID}/pump/state`;
// Backend publish lệnh bơm vào pump/set và lệnh chế độ vào mode/set.
const topicPumpSet = `garden/${DEVICE_ID}/pump/set`;
const topicModeSet = `garden/${DEVICE_ID}/mode/set`;


// Giữ trạng thái thiết bị trong bộ nhớ để trả về cho giao diện khi vừa kết nối.
let espStatus: "online" | "offline" = "offline";
let pumpStatus: "ON" | "OFF" = "OFF";
let pumpMode: "MANUAL" | "AUTO" = "MANUAL";


// Khởi tạo Express, bật CORS và đọc nội dung JSON của yêu cầu HTTP.
const app = express();
app.use(cors());
app.use(express.json());

// Gắn Socket.IO lên cùng máy chủ HTTP với Express.
const httpServer = createHTTPServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

// Bật bộ theo dõi cảnh báo khi có cấu hình dịch vụ gửi email.
const emailAlerts = StartGardenEmailAlerts(DEVICE_ID);

// Nối bộ tiếp nhận số đo với MongoDB và các sự kiện gửi cho trình duyệt.
const telemetry = new TelemetryReceiver({
  // Ghi mẫu đo hợp lệ để sử dụng trong biểu đồ lịch sử.
  save: SaveTelemetryService,
  // Vấn đáp — Gửi nhiệt độ và độ ẩm đất lên frontend qua Socket.IO tại dòng phát telemetry này.
  onTelemetry: (sample) => io.emit("telemetry", sample),
  // Báo frontend tải lại biểu đồ sau khi mẫu đã được lưu vào MongoDB.
  onHistoryUpdated: (event) => io.emit("history_updated", event),
  onSaveError: (error) => logger.error("DB", "Lỗi lưu số đo cảm biến:", error instanceof Error ? error.message : error),
});

// Đóng gói trạng thái chip, bơm, chế độ, mẫu gần nhất và giờ server để đồng bộ giao diện.
const getDeviceState = () => ({
  espStatus,
  pumpStatus,
  pumpMode,
  latestTelemetry: telemetry.latest,
  serverNow: new Date().toISOString(),
});

// Mỗi lần MongoDB kết nối, nạp mẫu hợp lệ gần nhất với thời điểm gốc.
infoModel.db.on("connected", () => {
  void GetLatestTelemetryService().then((sample) => {
    if (sample) telemetry.restore(sample);
  }).catch((error: unknown) => {
    logger.error("DB", "Không khôi phục được số đo gần nhất:", error instanceof Error ? error.message : error);
  });
});


// Tạo MQTT client và đăng ký nhận ba topic khi kết nối thành công.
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

// Khi đường truyền MQTT mất, đặt lại bộ đếm chuỗi mẫu đất khô.
client.on("close", () => emailAlerts?.interruptMeasurements());

// Đọc phản hồi trạng thái bơm dưới dạng JSON hoặc CSV rồi chuẩn hóa pump và mode.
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


// Hàm nhận lệnh bật/tắt dùng chung cho Socket.IO và REST.
export const sendPumpCommand = (
  pump: "ON" | "OFF",
  maxRunSeconds?: number
) => {
  // Chấp nhận tùy chọn thời gian chạy trong khoảng 1–300 giây.
  const hasValidRunTime =
    typeof maxRunSeconds === "number" &&
    maxRunSeconds >= 1 &&
    maxRunSeconds <= 300;
  // Tạo lệnh dạng CSV cho chip.c++, có hoặc không có thời gian chạy.
  const payload = hasValidRunTime ? `${pump},${Math.round(maxRunSeconds)}` : pump;

  // Phản ánh trạng thái lệnh ngay trên giao diện rồi gửi lệnh xuống ESP32.
  pumpStatus = pump;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  // Vấn đáp — Backend gửi lệnh bật/tắt bơm xuống thiết bị tại đây.
  client.publish(topicPumpSet, payload);
  logger.info("ESP32", `Gửi lệnh bơm -> ${payload}`);
};


// Hàm nhận lệnh chuyển chế độ dùng chung cho Socket.IO và REST.
export const sendModeCommand = (
  mode: "AUTO" | "MANUAL",
  thresholdLow?: number,
  thresholdHigh?: number
) => {
  // Chỉ thêm cặp ngưỡng khi cả hai hợp lệ và ngưỡng thấp nhỏ hơn ngưỡng cao.
  const hasValidThresholds =
    typeof thresholdLow === "number" &&
    typeof thresholdHigh === "number" &&
    thresholdLow >= 0 &&
    thresholdHigh <= 100 &&
    thresholdLow < thresholdHigh;
  const payload = hasValidThresholds
    ? `${mode},${Math.round(thresholdLow)},${Math.round(thresholdHigh)}`
    : mode;

  // Cập nhật chế độ trên giao diện và publish lệnh chế độ qua MQTT.
  pumpMode = mode;
  io.emit("pump_state", { pump: pumpStatus, mode: pumpMode });
  client.publish(topicModeSet, payload);
  logger.info("ESP32", `Gửi lệnh chế độ -> ${payload}`);
};

// Nhận dữ liệu từ ESP32
client.on("message", async (topic, message, packet) => {
  try {
    switch (topic) {
      // Vấn đáp — Điểm backend nhận số đo độ ẩm đất từ MQTT.
      case topicTelemetry: {
        // Đọc bản tin CSV hoặc JSON rồi chuyển cho TelemetryReceiver kiểm tra và phân phối.
        const data = ParseTelemetryPayload(message.toString());
        // Dùng mẫu MQTT trực tiếp để theo dõi cảnh báo. Bản tin retained vẫn đi qua luồng số đo.
        await telemetry.receive(data, packet.retain ? undefined : emailAlerts?.recordSample);
        break;
      }

      // Cập nhật trạng thái chip từ topic availability.
      case topicAvailability: {
        const rawStatus = message.toString().trim();
        espStatus = rawStatus === "online" ? "online" : "offline";
        // Dùng tín hiệu online/offline mới để cập nhật bộ theo dõi cảnh báo.
        if (!packet.retain) {
          if (rawStatus === "online") emailAlerts?.recordOnline();
          else if (rawStatus === "offline") emailAlerts?.interruptMeasurements();
        }
        logger.info("ESP32", `Trạng thái thiết bị: ${espStatus}`);
        // Đẩy trạng thái online/offline lên giao diện qua Socket.IO.
        io.emit("device_status", { status: espStatus });
        break;
      }

      // Đọc phản hồi từ ESP32 rồi gửi trạng thái bơm và chế độ về web.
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

  // Gửi snapshot cho client mới và trả lại snapshot khi client yêu cầu.
  socket.emit("initial_state", getDeviceState());
  socket.on("request_state", () => socket.emit("initial_state", getDeviceState()));

  // Nhận thao tác bật/tắt bơm từ frontend và chỉ xử lý giá trị ON/OFF.
  socket.on("pump_control", (data: { pump: "ON" | "OFF"; maxRunSeconds?: number }) => {
    if (data?.pump === "ON" || data?.pump === "OFF") {
      sendPumpCommand(data.pump, data.maxRunSeconds);
    }
  });

  // Duy trì hai tên sự kiện điều khiển cũ, cùng gọi hàm gửi lệnh bơm.
  socket.on("turn_on_led", () => {
    sendPumpCommand("ON");
  });
  socket.on("turn_off_led", () => {
    sendPumpCommand("OFF");
  });

  // Nhận chế độ AUTO/MANUAL và các ngưỡng tùy chọn qua Socket.IO.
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
// Gắn tiền tố REST cho nhóm người dùng và nhóm số đo.
app.use("/api/users", UserRoute);
app.use("/api/infos", InfoRoute);

// Trả snapshot qua HTTP để frontend đồng bộ khi cần.
app.get("/api/device/status", (_req, res) => {
  res.json({
    statusCode: 200,
    data: getDeviceState(),
  });
});

// REST nhận lệnh bật/tắt, kiểm tra trạng thái rồi chuyển cho hàm gửi MQTT.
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

// REST nhận lệnh chế độ, kiểm tra AUTO/MANUAL rồi chuyển cho hàm gửi MQTT.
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

// Đặt middleware lỗi sau các route để nhận lỗi do handler chuyển tiếp.
app.use(GlobalErrorHandler);

// ============================== BOOTSTRAP ===========================
// Kết nối cơ sở dữ liệu và bắt đầu lắng nghe HTTP.
ConnectToMongoDB();

httpServer.listen(PORT, () => {
  logger.info("WEB", `Server đang chạy tại cổng ${PORT}`);
});
