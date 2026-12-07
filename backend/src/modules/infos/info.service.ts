import infoModel from "./info.model.js";
import { AppError } from "../../utils/ErrorHandler.js";
import { BuildChartPipeline, CHART_RANGES, ValidSensorSampleMatch } from "./info.chart.js";
import type { ChartHistory, ChartQuery, Info } from "./info.types.js";
import { NormalizeTelemetry, TelemetryToRecord, type TelemetryData } from "./telemetry.js";

// Lưu mẫu từ REST API theo tên trường temperature và moisture.
export const SaveInfoService = async (data: Info) => {
  return await infoModel.create({
    temperature: data.temperature,
    moisture: data.moisture,
  });
};

// Lấy số đo mới nhất trước, giới hạn số bản ghi trả về.
export const GetLatestInfoService = async (limit: number = 20) => {
  return await infoModel.find().sort({ createdAt: -1 }).limit(limit);
};

// Vấn đáp — Lưu mẫu MQTT đã chuẩn hóa vào MongoDB qua TelemetryToRecord.
export const SaveTelemetryService = async (sample: TelemetryData) => {
  // Báo lỗi ngay nếu MongoDB chưa kết nối.
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu để lưu số đo", 503);
  }
  return await infoModel.create(TelemetryToRecord(sample));
};

// Tìm mẫu hợp lệ gần nhất để phục hồi snapshot sau khi kết nối lại MongoDB.
export const GetLatestTelemetryService = async (): Promise<TelemetryData | null> => {
  if (infoModel.db.readyState !== 1) return null;
  const [record] = await infoModel.aggregate<{
    temperature: number;
    moisture: number;
    createdAt: Date;
  }>([
    // Loại mẫu có thời gian trong tương lai trước khi lấy bản ghi mới nhất.
    { $match: { createdAt: { $lte: new Date() } } },
    ValidSensorSampleMatch,
    { $sort: { createdAt: -1 } },
    { $limit: 1 },
    { $project: { _id: 0, temperature: 1, moisture: 1, createdAt: 1 } },
  ], { maxTimeMS: 10_000 });
  // Đổi trường trong MongoDB về định dạng Socket.IO và giữ createdAt làm timestamp.
  return record ? NormalizeTelemetry({
    temperatureC: record.temperature,
    humidityPercent: record.moisture,
  }, record.createdAt) : null;
};

// Cấu trúc dữ liệu một nhóm thời gian trả về từ pipeline.
interface ChartBucket {
  timestamp: Date;
  lastSampleAt: Date;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

// Lấy lịch sử đã gom nhóm cho biểu đồ.
export const GetChartHistoryService = async (
  query: ChartQuery,
  now = new Date(),
): Promise<ChartHistory> => {
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu. Vui lòng thử tải lịch sử sau.", 503);
  }

  // Chọn độ rộng nhóm và căn đầu cửa sổ về mốc bắt đầu nhóm.
  const { durationMs, bucketMs } = CHART_RANGES[query.range];
  const from = new Date(Math.floor((now.getTime() - durationMs) / bucketMs) * bucketMs);
  // Chạy pipeline với giới hạn thời gian truy vấn 10 giây.
  const buckets = await infoModel.aggregate<ChartBucket>(
    BuildChartPipeline(from, now, bucketMs),
    { maxTimeMS: 10_000 },
  );
  // Chuyển từng nhóm thành một điểm có timestamp ISO và số mẫu.
  const points = buckets.map((bucket) => ({
    timestamp: bucket.timestamp.toISOString(),
    temperature: bucket.temperature,
    moisture: bucket.moisture,
    sampleCount: bucket.sampleCount,
  }));

  return {
    ...query,
    from: from.toISOString(),
    to: now.toISOString(),
    bucketMs,
    points,
    // Tính tổng số mẫu và lấy thời điểm mẫu cuối của nhóm mới nhất.
    sampleCount: points.reduce((total, point) => total + point.sampleCount, 0),
    lastRecordedAt: buckets.at(-1)?.lastSampleAt.toISOString() ?? null,
  };
};
