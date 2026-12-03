export interface TelemetryData {
  deviceId?: string;
  temperatureC?: number;
  humidityPercent?: number;
  updatedAt?: string;
}

export interface DeviceSnapshot {
  deviceId?: string;
  espStatus: "online" | "offline";
  pumpStatus: "ON" | "OFF";
  pumpMode: "MANUAL" | "AUTO";
  latestTelemetry: TelemetryData | null;
  serverNow?: string;
}

export type TimeRange = "30m" | "1h" | "24h" | "7d";

export interface SensorHistoryPoint {
  timestamp: string;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

export interface SensorHistory {
  deviceId: string;
  range: TimeRange;
  from: string;
  to: string;
  bucketMs: number;
  points: SensorHistoryPoint[];
  sampleCount: number;
  lastRecordedAt: string | null;
}

export interface PumpStateData {
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";
}
