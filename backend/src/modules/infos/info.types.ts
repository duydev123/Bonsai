import type { HydratedDocument } from "mongoose";

// Dữ liệu một mẫu với temperature tính bằng °C và moisture là phần trăm độ ẩm đất.
export interface Info {
  temperature: number;
  moisture: number;
}

export type InfoDocument = HydratedDocument<Info>;

// Các cửa sổ thời gian REST API biểu đồ hỗ trợ.
export type ChartRange = "30m" | "1h" | "24h" | "7d";

export interface ChartQuery {
  range: ChartRange;
}

// Một điểm biểu đồ chứa giá trị đã tổng hợp và số mẫu trong nhóm.
export interface ChartPoint {
  timestamp: string;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

// Lịch sử gồm ranh giới thời gian, độ rộng nhóm, các điểm và thời điểm ghi gần nhất.
export interface ChartHistory extends ChartQuery {
  from: string;
  to: string;
  bucketMs: number;
  points: ChartPoint[];
  sampleCount: number;
  lastRecordedAt: string | null;
}
