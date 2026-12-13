export interface TelemetryData {
  temperatureC?: number;
  humidityPercent?: number;
  updatedAt?: string;
}

export interface DeviceSnapshot {
  espStatus: "online" | "offline";
  pumpStatus: "ON" | "OFF";
  pumpMode: "MANUAL" | "AUTO";
  latestTelemetry: TelemetryData | null;
}

export interface SensorHistoryPoint {
  timestamp: string;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

export interface SensorHistory {
  range: "30m";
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
