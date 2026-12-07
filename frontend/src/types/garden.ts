// Mẫu Socket.IO, trong đó humidityPercent là phần trăm độ ẩm đất.
export interface TelemetryData {
  temperatureC?: number;
  humidityPercent?: number;
  updatedAt?: string;
}

// Snapshot đồng bộ trạng thái thiết bị, chế độ, bơm, giờ server và mẫu gần nhất.
export interface DeviceSnapshot {
  espStatus: "online" | "offline";
  pumpStatus: "ON" | "OFF";
  pumpMode: "MANUAL" | "AUTO";
  latestTelemetry: TelemetryData | null;
  serverNow?: string;
}

// Các cửa sổ thời gian mà API lịch sử hỗ trợ.
export type TimeRange = "30m" | "1h" | "24h" | "7d";

// Mỗi điểm lịch sử là trung bình của một nhóm mẫu theo thời gian.
export interface SensorHistoryPoint {
  timestamp: string;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

// Lịch sử trả về cho biểu đồ, có ranh giới truy vấn, tổng số mẫu và thời điểm đo gần nhất.
export interface SensorHistory {
  range: TimeRange;
  from: string;
  to: string;
  bucketMs: number;
  points: SensorHistoryPoint[];
  sampleCount: number;
  lastRecordedAt: string | null;
}

// Nội dung sự kiện Socket.IO cập nhật bơm và chế độ.
export interface PumpStateData {
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";
}
