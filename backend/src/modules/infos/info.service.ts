import infoModel from "./info.model.js";
import { AppError } from "../../utils/ErrorHandler.js";
import type { ChartHistory, TelemetryData } from "./info.types.js";

// Cửa sổ biểu đồ 30 phút gần nhất, gom trung bình mỗi 1 phút
const CHART_DURATION_MS = 30 * 60 * 1000;
const CHART_BUCKET_MS = 60 * 1000;

// Phân tích chuỗi CSV "nhiệt_độ,độ_ẩm_đất" từ ESP32 và kiểm tra giá trị hợp lệ
export const ParseTelemetryPayload = (raw: string): TelemetryData | null => {
  const parts = raw.trim().split(",").map((part) => part.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const temperatureC = Number(parts[0]);
  const humidityPercent = Number(parts[1]);
  if (
    !Number.isFinite(temperatureC) ||
    !Number.isFinite(humidityPercent) ||
    humidityPercent < 0 ||
    humidityPercent > 100
  ) {
    return null;
  }

  return {
    temperatureC,
    humidityPercent,
    updatedAt: new Date().toISOString(),
  };
};

// Lưu một mẫu số đo cảm biến vào MongoDB
export const SaveTelemetryService = async (sample: TelemetryData) => {
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu để lưu số đo", 503);
  }

  const recordedAt = new Date(sample.updatedAt);
  return await infoModel.create({
    temperature: sample.temperatureC,
    moisture: sample.humidityPercent,
    createdAt: recordedAt,
    updatedAt: recordedAt,
  });
};

// Lấy mẫu số đo mới nhất trong MongoDB để khôi phục trạng thái khi server khởi động
export const GetLatestTelemetryService = async (): Promise<TelemetryData | null> => {
  if (infoModel.db.readyState !== 1) return null;

  const record = await infoModel
    .findOne()
    .sort({ createdAt: -1 })
    .select({ temperature: 1, moisture: 1, createdAt: 1, _id: 0 })
    .lean<{ temperature: number; moisture: number; createdAt: Date }>();

  if (!record) return null;

  return {
    temperatureC: record.temperature,
    humidityPercent: record.moisture,
    updatedAt: record.createdAt.toISOString(),
  };
};

interface ChartBucket {
  timestamp: Date;
  lastSampleAt: Date;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

// Gom trung bình nhiệt độ và độ ẩm đất theo từng phút trong 30 phút gần nhất để vẽ biểu đồ
export const GetChartHistoryService = async (
  now = new Date(),
): Promise<ChartHistory> => {
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu. Vui lòng thử tải lịch sử sau.", 503);
  }

  const from = new Date(
    Math.floor((now.getTime() - CHART_DURATION_MS) / CHART_BUCKET_MS) * CHART_BUCKET_MS,
  );

  const buckets = await infoModel.aggregate<ChartBucket>([
    { $match: { createdAt: { $gte: from, $lte: now } } },
    {
      $group: {
        _id: { $floor: { $divide: [{ $toLong: "$createdAt" }, CHART_BUCKET_MS] } },
        lastSampleAt: { $max: "$createdAt" },
        temperature: { $avg: "$temperature" },
        moisture: { $avg: "$moisture" },
        sampleCount: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 0,
        timestamp: { $toDate: { $multiply: ["$_id", CHART_BUCKET_MS] } },
        lastSampleAt: 1,
        temperature: 1,
        moisture: 1,
        sampleCount: 1,
      },
    },
  ]);

  const points = buckets.map((bucket) => ({
    timestamp: bucket.timestamp.toISOString(),
    temperature: bucket.temperature,
    moisture: bucket.moisture,
    sampleCount: bucket.sampleCount,
  }));

  return {
    range: "30m",
    from: from.toISOString(),
    to: now.toISOString(),
    bucketMs: CHART_BUCKET_MS,
    points,
    sampleCount: points.reduce((total, point) => total + point.sampleCount, 0),
    lastRecordedAt: buckets.at(-1)?.lastSampleAt.toISOString() ?? null,
  };
};
