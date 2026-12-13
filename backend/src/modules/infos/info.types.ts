export interface TelemetryData {
  temperatureC: number;
  humidityPercent: number;
  updatedAt: string;
}

export interface ChartPoint {
  timestamp: string;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

export interface ChartHistory {
  range: "30m";
  from: string;
  to: string;
  bucketMs: number;
  points: ChartPoint[];
  sampleCount: number;
  lastRecordedAt: string | null;
}
