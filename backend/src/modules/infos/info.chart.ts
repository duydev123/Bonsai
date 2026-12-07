import type { PipelineStage } from "mongoose";
import { AppError } from "../../utils/ErrorHandler.js";
import type { ChartQuery, ChartRange } from "./info.types.js";

// Quy định độ dài cửa sổ và độ rộng mỗi nhóm tính trung bình.
export const CHART_RANGES: Record<ChartRange, { durationMs: number; bucketMs: number }> = {
  "30m": { durationMs: 30 * 60 * 1000, bucketMs: 60 * 1000 },
  "1h": { durationMs: 60 * 60 * 1000, bucketMs: 5 * 60 * 1000 },
  "24h": { durationMs: 24 * 60 * 60 * 1000, bucketMs: 60 * 60 * 1000 },
  "7d": { durationMs: 7 * 24 * 60 * 60 * 1000, bucketMs: 6 * 60 * 60 * 1000 },
};

// Lọc bản ghi có nhiệt độ hữu hạn và độ ẩm đất trong khoảng 0–100%.
export const ValidSensorSampleMatch: PipelineStage.Match = {
  $match: {
    $expr: {
      $and: [
        { $isNumber: "$temperature" },
        { $gte: ["$temperature", -Number.MAX_VALUE] },
        { $lte: ["$temperature", Number.MAX_VALUE] },
        { $isNumber: "$moisture" },
        { $gte: ["$moisture", 0] },
        { $lte: ["$moisture", 100] },
      ],
    },
  },
};

// Đọc tham số range, mặc định 30m và từ chối giá trị ngoài danh sách.
export const ParseChartQuery = (query: { range?: unknown }): ChartQuery => {
  const range = query.range === undefined ? "30m" : query.range;
  if (typeof range !== "string" || !Object.hasOwn(CHART_RANGES, range)) {
    throw new AppError("Khoảng thời gian phải là 30m, 1h, 24h hoặc 7d", 400);
  }

  return { range: range as ChartRange };
};

// Tạo pipeline MongoDB để gom số đo thành các điểm trên biểu đồ.
export const BuildChartPipeline = (
  from: Date,
  to: Date,
  bucketMs: number,
): PipelineStage[] => [
  // Chỉ lấy bản ghi trong cửa sổ truy vấn và đạt các điều kiện hợp lệ.
  { $match: { createdAt: { $gte: from, $lte: to } } },
  ValidSensorSampleMatch,
  {
    $group: {
      // Tính mã nhóm bằng cách chia timestamp cho độ rộng mỗi nhóm rồi làm tròn xuống.
      _id: { $floor: { $divide: [{ $toLong: "$createdAt" }, bucketMs] } },
      // Giữ giờ mẫu cuối của nhóm để báo thời điểm đo gần nhất.
      lastSampleAt: { $max: "$createdAt" },
      // Tính nhiệt độ trung bình, độ ẩm đất trung bình và số mẫu của nhóm.
      temperature: { $avg: "$temperature" },
      moisture: { $avg: "$moisture" },
      sampleCount: { $sum: 1 },
    },
  },
  // Sắp xếp các nhóm theo thời gian tăng dần.
  { $sort: { _id: 1 } },
  {
    $project: {
      _id: 0,
      // Đổi mã nhóm về timestamp đầu nhóm để vẽ trục thời gian.
      timestamp: { $toDate: { $multiply: ["$_id", bucketMs] } },
      lastSampleAt: 1,
      temperature: 1,
      moisture: 1,
      sampleCount: 1,
    },
  },
];
