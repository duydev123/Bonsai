import mongoose from "mongoose";
import { logger } from "../../utils/logger.js";
import { UserModel } from "../users/user.model.js";
import { DRY_SOIL_THRESHOLD, GardenAlertMonitor, type GardenAlert } from "./garden-alert.js";

const COOLDOWN_MS = 30 * 60_000;
const RETRY_INTERVAL_MS = 60_000;
const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

const deliverySchema = new mongoose.Schema({
  _id: { type: String, required: true },
  nextAttemptAt: { type: Date, required: true },
}, { bufferCommands: false });
deliverySchema.index({ nextAttemptAt: 1 }, { expireAfterSeconds: 0 });
const DeliveryModel = mongoose.model("email_alert_delivery", deliverySchema);

interface BrevoConfig {
  apiKey: string;
  senderEmail: string;
}

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "medium",
});
const reading = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export const SendBrevoAlert = async (config: BrevoConfig, email: string, alert: GardenAlert): Promise<number> => {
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

  const response = await fetch(BREVO_ENDPOINT, {
    method: "POST",
    headers: {
      "api-key": config.apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: "Smart Garden", email: config.senderEmail },
      to: [{ email }],
      subject,
      textContent: lines.join("\n"),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  // The status records whether Brevo accepted the request. The provider body may contain recipient data.
  void response.body?.cancel().catch(() => {});
  return response.status;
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

export const SendAlertToUsers = async (config: BrevoConfig, alert: GardenAlert): Promise<void> => {
  let accepted = 0;
  const users = UserModel.find({ email: { $type: "string", $ne: "" } })
    .select({ email: 1, _id: 0 }).lean().maxTimeMS(5_000).cursor();
  for await (const user of users) {
    const email = user.email.trim().toLowerCase();
    if (!email) continue;
    const id = JSON.stringify([alert.deviceId, alert.kind, email]);
    const reservedUntil = await reserveDelivery(id, Date.now());
    if (!reservedUntil) continue;

    let status: number;
    try {
      status = await SendBrevoAlert(config, email, alert);
    } catch {
      // Brevo may have accepted the request before a timeout or connection failure.
      logger.warn("EMAIL", "Chưa xác định được Brevo đã nhận yêu cầu. Giữ thời gian chờ để tránh gửi trùng.");
      continue;
    }

    if (status === 201) {
      accepted += 1;
      continue;
    }

    logger.warn("EMAIL", `Brevo từ chối yêu cầu gửi (HTTP ${status}).`);
    if (status === 429 || status >= 500) {
      await DeliveryModel.updateOne(
        { _id: id, nextAttemptAt: reservedUntil },
        { $set: { nextAttemptAt: new Date(Date.now() + RETRY_INTERVAL_MS) } },
      );
    }
  }

  if (accepted > 0) logger.info("EMAIL", `Brevo đã nhận ${accepted} yêu cầu gửi cảnh báo (${alert.kind}).`);
};

export const StartGardenEmailAlerts = (deviceId: string): GardenAlertMonitor | null => {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  if (!apiKey || !senderEmail) {
    logger.info("EMAIL", "Cần BREVO_API_KEY và BREVO_SENDER_EMAIL để bật cảnh báo qua Brevo.");
    return null;
  }

  const config = { apiKey, senderEmail };
  const monitor = new GardenAlertMonitor(deviceId);
  const nextCheck = { "dry-soil": 0, "signal-lost": 0 };
  let sending = false;

  setInterval(() => {
    if (sending || UserModel.db.readyState !== 1) return;
    const now = Date.now();
    const alert = monitor.getAlert(now);
    if (!alert || now < nextCheck[alert.kind]) return;

    sending = true;
    void SendAlertToUsers(config, alert)
      .catch(() => logger.error("EMAIL", "Không truy cập được danh sách người nhận hoặc trạng thái gửi trong MongoDB."))
      .finally(() => {
        nextCheck[alert.kind] = Date.now() + RETRY_INTERVAL_MS;
        sending = false;
      });
  }, 1_000).unref();

  return monitor;
};
