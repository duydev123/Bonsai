import mongoose from "mongoose";
import { logger } from "../../utils/logger.js";
import { UserModel } from "../users/user.model.js";
import { GetAlertEmailSender, type AlertEmail, type DeliveryResult, type EmailSender } from "./email-transport.js";
import { DRY_SOIL_THRESHOLD, GardenAlertMonitor, type GardenAlert } from "./garden-alert.js";

const COOLDOWN_MS = 30 * 60_000;
const RETRY_INTERVAL_MS = 60_000;

const deliverySchema = new mongoose.Schema({
  _id: { type: String, required: true },
  nextAttemptAt: { type: Date, required: true },
}, { bufferCommands: false });
deliverySchema.index({ nextAttemptAt: 1 }, { expireAfterSeconds: 0 });
const DeliveryModel = mongoose.model("email_alert_delivery", deliverySchema);

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "medium",
});
const reading = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export const BuildAlertEmail = (alert: GardenAlert): Omit<AlertEmail, "to"> => {
  const drySoil = alert.kind === "dry-soil";
  const subject = drySoil ? "[Smart Garden] Cảnh báo đất khô" : "[Smart Garden] Thiết bị mất tín hiệu";
  const reason = drySoil
    ? `Độ ẩm đất dưới ${DRY_SOIL_THRESHOLD}% liên tục ít nhất 5 phút, từ ${dateTime.format(alert.since)}.`
    : "Backend không nhận được tín hiệu từ thiết bị trong hơn 60 giây.";
  const lines = [
    reason,
    `Thiết bị: ${alert.deviceId}`,
    `Thời điểm phát hiện: ${dateTime.format(alert.detectedAt)} (giờ Việt Nam)`,
  ];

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

const reserveDelivery = async (id: string, now: number): Promise<Date | null> => {
  const nextAttemptAt = new Date(now + COOLDOWN_MS);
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

export const SendAlertToUsers = async (sender: EmailSender, alert: GardenAlert): Promise<void> => {
  let accepted = 0;
  const message = BuildAlertEmail(alert);
  const users = UserModel.find({ email: { $type: "string", $ne: "" } })
    .select({ email: 1, _id: 0 }).lean().maxTimeMS(5_000).cursor();
  for await (const user of users) {
    const email = user.email.trim().toLowerCase();
    if (!email) continue;
    const id = JSON.stringify([alert.deviceId, alert.kind, email]);
    const reservedUntil = await reserveDelivery(id, Date.now());
    if (!reservedUntil) continue;

    let result: DeliveryResult;
    try {
      result = await sender.send({ to: email, ...message });
    } catch {
      // A provider may accept a message before a connection failure reaches the backend.
      logger.warn("EMAIL", `Chưa xác định được ${sender.name} đã nhận thư. Giữ thời gian chờ để tránh gửi trùng.`);
      continue;
    }

    if (result.status === "accepted") {
      accepted += 1;
      continue;
    }

    logger.warn("EMAIL", `${sender.name} từ chối yêu cầu gửi (${result.reason}).`);
    if (result.status === "retry") {
      await DeliveryModel.updateOne(
        { _id: id, nextAttemptAt: reservedUntil },
        { $set: { nextAttemptAt: new Date(Date.now() + RETRY_INTERVAL_MS) } },
      );
    }
  }

  if (accepted > 0) logger.info("EMAIL", `${sender.name} đã nhận ${accepted} yêu cầu gửi cảnh báo (${alert.kind}).`);
};

export const StartGardenEmailAlerts = (deviceId: string): GardenAlertMonitor | null => {
  const sender = GetAlertEmailSender();
  if (!sender) return null;
  logger.info("EMAIL", `Đã bật cảnh báo qua ${sender.name}.`);

  const monitor = new GardenAlertMonitor(deviceId);
  const nextCheck = { "dry-soil": 0, "signal-lost": 0 };
  let sending = false;

  setInterval(() => {
    if (sending || UserModel.db.readyState !== 1) return;
    const now = Date.now();
    const alert = monitor.getAlert(now);
    if (!alert || now < nextCheck[alert.kind]) return;

    sending = true;
    void SendAlertToUsers(sender, alert)
      .catch(() => logger.error("EMAIL", "Không truy cập được danh sách người nhận hoặc trạng thái gửi trong MongoDB."))
      .finally(() => {
        nextCheck[alert.kind] = Date.now() + RETRY_INTERVAL_MS;
        sending = false;
      });
  }, 1_000).unref();

  return monitor;
};
