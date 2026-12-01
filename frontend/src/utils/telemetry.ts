import type { TelemetryData } from "../types/garden";

export const SENSOR_STALE_MS = 15_000;

export interface SensorReadings {
  temperature: number | null;
  humidity: number | null;
  temperatureUpdatedAt: string | null;
  humidityUpdatedAt: string | null;
}

// Giữ số đo mới nhất của từng cảm biến; snapshot HTTP chậm không được ghi đè socket mới.
export function mergeTelemetry(previous: SensorReadings, data: TelemetryData): SensorReadings {
  const timestamp = typeof data.updatedAt === "string" ? Date.parse(data.updatedAt) : NaN;
  if (!Number.isFinite(timestamp)) return previous;
  const next: SensorReadings = {
    temperature: previous.temperature,
    humidity: previous.humidity,
    temperatureUpdatedAt: previous.temperatureUpdatedAt,
    humidityUpdatedAt: previous.humidityUpdatedAt,
  };
  if (typeof data.temperatureC === "number" && Number.isFinite(data.temperatureC) &&
      (!previous.temperatureUpdatedAt || timestamp >= Date.parse(previous.temperatureUpdatedAt))) {
    next.temperature = data.temperatureC;
    next.temperatureUpdatedAt = new Date(timestamp).toISOString();
  }
  if (typeof data.humidityPercent === "number" && Number.isFinite(data.humidityPercent) &&
      data.humidityPercent >= 0 && data.humidityPercent <= 100 &&
      (!previous.humidityUpdatedAt || timestamp >= Date.parse(previous.humidityUpdatedAt))) {
    next.humidity = data.humidityPercent;
    next.humidityUpdatedAt = new Date(timestamp).toISOString();
  }
  return next;
}
