import type { EmailPayload } from "../email/email.service.js";
import { DRY_SOIL_THRESHOLD, type GardenAlert } from "./garden-alert.js";

// Bộ định dạng ngày giờ (giờ Việt Nam) và số đo 1 chữ số thập phân
const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  dateStyle: "short",
  timeStyle: "medium",
});

const readingFormatter = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

// Định dạng mốc thời gian theo giờ Việt Nam
export const formatAlertDateTime = (value: number | Date): string =>
  dateTimeFormatter.format(value);

// Định dạng số đo nhiệt độ / độ ẩm theo kiểu Việt Nam
export const formatAlertReading = (value: number): string =>
  readingFormatter.format(value);

// Tạo tiêu đề và nội dung email cảnh báo từ đối tượng GardenAlert
export const BuildAlertEmail = (alert: GardenAlert): Omit<EmailPayload, "to"> => {
  const drySoil = alert.kind === "dry-soil";
  const subject = drySoil
    ? "[Smart Garden] Cảnh báo đất khô"
    : "[Smart Garden] Thiết bị mất tín hiệu";
  const seconds = alert.thresholdMs / 1_000;
  const dryDuration = seconds % 60 === 0 ? `${seconds / 60} phút` : `${seconds} giây`;
  const reason = drySoil
    ? `Độ ẩm đất dưới ${DRY_SOIL_THRESHOLD}% liên tục ít nhất ${dryDuration}, từ ${formatAlertDateTime(alert.since)}.`
    : `Backend không nhận được tín hiệu từ thiết bị trong hơn ${seconds} giây.`;

  const lines = [
    reason,
    `Thời điểm phát hiện: ${formatAlertDateTime(alert.detectedAt)} (giờ Việt Nam)`,
  ];

  if (alert.sample) {
    lines.push(
      "",
      `Số đo gần nhất lúc ${formatAlertDateTime(new Date(alert.sample.updatedAt))} (giờ Việt Nam):`,
      `Độ ẩm đất: ${formatAlertReading(alert.sample.humidityPercent)}%`,
      `Nhiệt độ: ${formatAlertReading(alert.sample.temperatureC)} °C`,
    );
  } else {
    lines.push("", "Chưa có số đo trong phiên theo dõi hiện tại.");
  }

  return { subject, text: lines.join("\n") };
};
