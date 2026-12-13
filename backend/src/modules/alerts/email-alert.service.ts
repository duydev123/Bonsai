import mongoose from "mongoose";
import { logger } from "../../utils/logger.js";
import { UserModel } from "../users/user.model.js";
import { GetAlertEmailSender, type AlertEmail, type DeliveryResult, type EmailSender } from "./email-transport.js";
import { DRY_SOIL_THRESHOLD, GardenAlertMonitor, type GardenAlert } from "./garden-alert.js";

// Thời gian giãn cách và thử lại mặc định, tính riêng cho từng người nhận, thiết bị và loại cảnh báo.
const COOLDOWN_MS = 30 * 60_000;
const RETRY_INTERVAL_MS = 60_000;
const DEMO_ALERT_DURATION_MS = 10_000;
const DEMO_SEND_INTERVAL_MS = 10_000;

// Lưu thời điểm thử gửi tiếp theo trong MongoDB, dùng tính duy nhất của _id để giữ lượt gửi.
const deliverySchema = new mongoose.Schema({
  _id: { type: String, required: true },
  nextAttemptAt: { type: Date, required: true },
}, { bufferCommands: false });
// Chỉ mục TTL cho phép MongoDB dọn các lượt gửi đã hết thời hạn.
deliverySchema.index({ nextAttemptAt: 1 }, { expireAfterSeconds: 0 });
const DeliveryModel = mongoose.model("email_alert_delivery", deliverySchema);

// Định dạng giờ Việt Nam và trình bày số đo với một chữ số thập phân.
const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "medium",
});
const reading = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

// Soạn tiêu đề và nội dung dựa trên loại cảnh báo do bộ theo dõi phát hiện.
export const BuildAlertEmail = (alert: GardenAlert): Omit<AlertEmail, "to"> => {
  const drySoil = alert.kind === "dry-soil";
  const subject = drySoil ? "[Smart Garden] Cảnh báo đất khô" : "[Smart Garden] Thiết bị mất tín hiệu";
  const seconds = alert.thresholdMs / 1_000;
  const dryDuration = seconds % 60 === 0 ? `${seconds / 60} phút` : `${seconds} giây`;
  const reason = drySoil
    ? `Độ ẩm đất dưới ${DRY_SOIL_THRESHOLD}% liên tục ít nhất ${dryDuration}, từ ${dateTime.format(alert.since)}.`
    : `Backend không nhận được tín hiệu từ thiết bị trong hơn ${seconds} giây.`;
  const lines = [
    reason,
    `Thiết bị: ${alert.deviceId}`,
    `Thời điểm phát hiện: ${dateTime.format(alert.detectedAt)} (giờ Việt Nam)`,
  ];

  // Thêm nhiệt độ, độ ẩm đất và giờ đo nếu phiên theo dõi có mẫu hợp lệ.
  if (alert.sample) {
    lines.push(
      "",
      `Số đo gần nhất lúc ${dateTime.format(new Date(alert.sample.updatedAt))} (giờ Việt Nam):`,
      `Độ ẩm đất: ${reading.format(alert.sample.humidityPercent)}%`,
      `Nhiệt độ: ${reading.format(alert.sample.temperatureC)} °C`,
    );
  } else {
    lines.push("", "Chưa có số đo trong phiên theo dõi hiện tại.");
  }

  return { subject, text: lines.join("\n") };
};

// Giữ lượt gửi bằng một lần upsert khi chưa có lượt hoặc lượt trước đã hết hạn.
const reserveDelivery = async (id: string, now: number, cooldownMs: number): Promise<Date | null> => {
  const nextAttemptAt = new Date(now + cooldownMs);
  try {
    await DeliveryModel.updateOne(
      { _id: id, nextAttemptAt: { $lte: new Date(now) } },
      { $set: { nextAttemptAt } },
      { upsert: true },
    );
    return nextAttemptAt;
  } catch (error) {
    // A reservation already covering this address and alert causes the upsert to collide on _id.
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) return null;
    throw error;
  }
};

// Gửi cùng nội dung đến từng địa chỉ đã đăng ký.
export const SendAlertToUsers = async (sender: EmailSender, alert: GardenAlert, demoMode = false): Promise<void> => {
  let accepted = 0;
  const message = BuildAlertEmail(alert);
  const cooldownMs = demoMode ? DEMO_SEND_INTERVAL_MS : COOLDOWN_MS;
  const retryIntervalMs = demoMode ? DEMO_SEND_INTERVAL_MS : RETRY_INTERVAL_MS;
  // Chỉ lấy trường email và duyệt con trỏ MongoDB từng tài khoản.
  const users = UserModel.find({ email: { $type: "string", $ne: "" } })
    .select({ email: 1, _id: 0 }).lean().maxTimeMS(5_000).cursor();
  for await (const user of users) {
    // Chuẩn hóa email và tạo khóa theo thiết bị, loại cảnh báo và người nhận.
    const email = user.email.trim().toLowerCase();
    if (!email) continue;
    const recipientKey = [alert.deviceId, alert.kind, email];
    const id = JSON.stringify(demoMode ? [...recipientKey, "demo"] : recipientKey);
    // Bỏ qua người nhận đang trong thời gian giãn cách.
    const reservedUntil = await reserveDelivery(id, Date.now(), cooldownMs);
    if (!reservedUntil) continue;

    let result: DeliveryResult;
    try {
      // Gọi nhà cung cấp với một địa chỉ nhận cho mỗi yêu cầu.
      result = await sender.send({ to: email, ...message });
    } catch {
      // A provider may accept a message before a connection failure reaches the backend.
      logger.warn("EMAIL", `Chưa xác định được ${sender.name} đã nhận thư. Giữ thời gian chờ để tránh gửi trùng.`);
      continue;
    }

    // Nhà cung cấp đã nhận thì giữ thời hạn giãn cách hiện có.
    if (result.status === "accepted") {
      accepted += 1;
      continue;
    }

    logger.warn("EMAIL", `${sender.name} từ chối yêu cầu gửi (${result.reason}).`);
    // Đặt mốc thử lại sau lỗi tạm thời nếu lượt gửi vẫn thuộc tiến trình này.
    if (result.status === "retry") {
      await DeliveryModel.updateOne(
        { _id: id, nextAttemptAt: reservedUntil },
        { $set: { nextAttemptAt: new Date(Date.now() + retryIntervalMs) } },
      );
    }
  }

  if (accepted > 0) logger.info("EMAIL", `${sender.name} đã nhận ${accepted} yêu cầu gửi cảnh báo (${alert.kind}).`);
};

// Khởi tạo cảnh báo khi có cấu hình Gmail hoặc Brevo hợp lệ.
export const StartGardenEmailAlerts = (deviceId: string, env = process.env): GardenAlertMonitor | null => {
  const sender = GetAlertEmailSender(env);
  if (!sender) return null;
  logger.info("EMAIL", `Đã bật cảnh báo qua ${sender.name}.`);

  const demoMode = env.EMAIL_ALERT_DEMO === "1";
  const monitor = demoMode
    ? new GardenAlertMonitor(deviceId, Date.now(), {
        dryDurationMs: DEMO_ALERT_DURATION_MS,
        signalTimeoutMs: DEMO_ALERT_DURATION_MS,
      })
    : new GardenAlertMonitor(deviceId);
  if (demoMode) {
    logger.info("EMAIL", `Chế độ demo dùng ngưỡng cảnh báo ${DEMO_ALERT_DURATION_MS / 1_000} giây và giãn cách gửi ${DEMO_SEND_INTERVAL_MS / 1_000} giây.`);
  }
  const checkIntervalMs = demoMode ? DEMO_SEND_INTERVAL_MS : RETRY_INTERVAL_MS;
  const nextCheck = { "dry-soil": 0, "signal-lost": 0 };
  let sending = false;

  // Kiểm tra mỗi giây khi MongoDB sẵn sàng và chưa có đợt gửi đang chạy.
  setInterval(() => {
    if (sending || UserModel.db.readyState !== 1) return;
    const now = Date.now();
    const alert = monitor.getAlert(now);
    if (!alert || now < nextCheck[alert.kind]) return;

    sending = true;
    void SendAlertToUsers(sender, alert, demoMode)
      .catch(() => logger.error("EMAIL", "Không truy cập được danh sách người nhận hoặc trạng thái gửi trong MongoDB."))
      // Sau mỗi đợt, đặt thời điểm kiểm tra lại và cho phép đợt tiếp theo.
      .finally(() => {
        nextCheck[alert.kind] = Date.now() + checkIntervalMs;
        sending = false;
      });
  }, 1_000).unref();

  // Trả bộ theo dõi cho server để nhận tín hiệu MQTT và số đo trực tiếp.
  return monitor;
};
