import { logger } from "../../utils/logger.js";
import { createGmailMailer } from "../email/email.service.js";
import { UserModel } from "../users/user.model.js";
import { BuildAlertEmail } from "./alert.utils.js";
import {
  createGardenAlertMonitor,
  type AlertMonitor,
  type GardenAlert,
} from "./garden-alert.js";

// Cấu hình thời gian cảnh báo chế độ bình thường (đất khô 5 phút, mất tín hiệu 60s, giãn cách 30 phút)
const NORMAL_CONFIG = {
  dryDurationMs: 5 * 60_000,
  signalTimeoutMs: 60_000,
  cooldownMs: 30 * 60_000,
  retryMs: 60_000,
};

// Cấu hình thời gian cảnh báo chế độ demo (EMAIL_ALERT_DEMO=1: rút ngắn còn 10 giây)
const DEMO_CONFIG = {
  dryDurationMs: 10_000,
  signalTimeoutMs: 10_000,
  cooldownMs: 10_000,
  retryMs: 10_000,
};

// Khởi chạy vòng lặp kiểm tra cảnh báo mỗi giây và gửi email tới các tài khoản đã đăng ký
export const StartGardenAlerts = (env = process.env): AlertMonitor | null => {
  const mailer = createGmailMailer(env);
  if (!mailer) return null;

  const isDemo = env.EMAIL_ALERT_DEMO === "1";
  const config = isDemo ? DEMO_CONFIG : NORMAL_CONFIG;
  const monitor = createGardenAlertMonitor(config);

  logger.info("EMAIL", "Đã bật cảnh báo qua Gmail SMTP.");
  if (isDemo) {
    logger.info(
      "EMAIL",
      `Chế độ demo: ngưỡng cảnh báo ${config.dryDurationMs / 1_000}s, giãn cách gửi ${config.cooldownMs / 1_000}s.`,
    );
  }

  // Lưu mốc hết hạn giãn cách gửi theo key "loại_cảnh_báo:email" trong RAM
  const cooldownMap = new Map<string, number>();
  const nextCheckAt = { "dry-soil": 0, "signal-lost": 0 };
  let sending = false;

  // Dọn các mục cooldown đã hết hạn khỏi Map
  const cleanupExpired = (now: number) => {
    for (const [key, expireAt] of cooldownMap) {
      if (expireAt <= now) cooldownMap.delete(key);
    }
  };

  // Gửi email cảnh báo tới toàn bộ người dùng đã hết thời gian giãn cách
  const notifyUsers = async (alert: GardenAlert) => {
    const now = Date.now();
    cleanupExpired(now);

    const content = BuildAlertEmail(alert);
    const users = await UserModel.find({ email: { $type: "string", $ne: "" } })
      .select({ email: 1, _id: 0 })
      .lean();

    let sentCount = 0;
    for (const user of users) {
      const email = user.email.trim().toLowerCase();
      if (!email) continue;

      const key = `${alert.kind}:${email}`;
      if ((cooldownMap.get(key) ?? 0) > now) continue;

      cooldownMap.set(key, now + config.cooldownMs);
      const ok = await mailer.sendEmail({ to: email, ...content });

      if (ok) {
        sentCount += 1;
      } else {
        cooldownMap.set(key, Date.now() + config.retryMs);
      }
    }

    if (sentCount > 0) {
      logger.info("EMAIL", `Đã gửi ${sentCount} email cảnh báo (${alert.kind}).`);
    }
  };

  setInterval(() => {
    const now = Date.now();
    cleanupExpired(now);

    if (sending || UserModel.db.readyState !== 1) return;
    const alert = monitor.getAlert(now);
    if (!alert || now < nextCheckAt[alert.kind]) return;

    sending = true;
    void notifyUsers(alert)
      .catch(() => logger.error("EMAIL", "Lỗi khi gửi email cảnh báo."))
      .finally(() => {
        nextCheckAt[alert.kind] = Date.now() + config.retryMs;
        sending = false;
      });
  }, 1_000).unref();

  return monitor;
};
