import type { TelemetryData } from "../types/garden";

// Trang giám sát dùng ngưỡng 15 giây để đánh dấu số đo cũ.
export const SENSOR_STALE_MS = 15_000;

// Giữ giá trị và timestamp riêng cho từng cảm biến.
export interface SensorReadings {
  temperature: number | null;
  humidity: number | null;
  temperatureUpdatedAt: string | null;
  humidityUpdatedAt: string | null;
}

// Giữ số đo mới nhất của từng cảm biến; snapshot HTTP chậm không được ghi đè socket mới.
export function mergeTelemetry(previous: SensorReadings, data: TelemetryData): SensorReadings {
  // Chỉ xử lý mẫu có timestamp hợp lệ từ backend.
  const timestamp = typeof data.updatedAt === "string" ? Date.parse(data.updatedAt) : NaN;
  if (!Number.isFinite(timestamp)) return previous;
  const next: SensorReadings = {
    temperature: previous.temperature,
    humidity: previous.humidity,
    temperatureUpdatedAt: previous.temperatureUpdatedAt,
    humidityUpdatedAt: previous.humidityUpdatedAt,
  };
  // Cập nhật nhiệt độ hữu hạn khi mẫu ít nhất mới bằng mốc đang hiển thị.
  if (typeof data.temperatureC === "number" && Number.isFinite(data.temperatureC) &&
      (!previous.temperatureUpdatedAt || timestamp >= Date.parse(previous.temperatureUpdatedAt))) {
    next.temperature = data.temperatureC;
    next.temperatureUpdatedAt = new Date(timestamp).toISOString();
  }
  // Vấn đáp — Dùng humidityPercent để cập nhật độ ẩm đất và giờ đo nếu hợp lệ và đủ mới.
  if (typeof data.humidityPercent === "number" && Number.isFinite(data.humidityPercent) &&
      data.humidityPercent >= 0 && data.humidityPercent <= 100 &&
      (!previous.humidityUpdatedAt || timestamp >= Date.parse(previous.humidityUpdatedAt))) {
    next.humidity = data.humidityPercent;
    next.humidityUpdatedAt = new Date(timestamp).toISOString();
  }
  return next;
}
