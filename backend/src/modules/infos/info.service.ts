import infoModel from "./info.model.js";
import { AppError } from "../../utils/ErrorHandler.js";
import { BuildChartPipeline, CHART_RANGES, ValidSensorSampleMatch } from "./info.chart.js";
import type { ChartHistory, ChartQuery, Info } from "./info.types.js";
import { NormalizeTelemetry, TelemetryToRecord, type TelemetryData } from "./telemetry.js";

export const SaveInfoService = async (data: Info) => {
  return await infoModel.create({
    deviceId: data.deviceId || "garden-01",
    temperature: data.temperature,
    moisture: data.moisture,
  });
};

export const GetLatestInfoService = async (limit: number = 20) => {
  return await infoModel.find().sort({ createdAt: -1 }).limit(limit);
};

export const SaveTelemetryService = async (sample: TelemetryData) => {
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu để lưu số đo", 503);
  }
  return await infoModel.create(TelemetryToRecord(sample));
};

export const GetLatestTelemetryService = async (deviceId: string): Promise<TelemetryData | null> => {
  if (infoModel.db.readyState !== 1) return null;
  const [record] = await infoModel.aggregate<{
    deviceId: string;
    temperature: number;
    moisture: number;
    createdAt: Date;
  }>([
    { $match: { deviceId, createdAt: { $lte: new Date() } } },
    ValidSensorSampleMatch,
    { $sort: { createdAt: -1 } },
    { $limit: 1 },
    { $project: { _id: 0, deviceId: 1, temperature: 1, moisture: 1, createdAt: 1 } },
  ], { maxTimeMS: 10_000 });
  return record ? NormalizeTelemetry({
    deviceId: record.deviceId,
    temperatureC: record.temperature,
    humidityPercent: record.moisture,
  }, deviceId, record.createdAt) : null;
};

interface ChartBucket {
  timestamp: Date;
  lastSampleAt: Date;
  temperature: number;
  moisture: number;
  sampleCount: number;
}

export const GetChartHistoryService = async (
  query: ChartQuery,
  now = new Date(),
): Promise<ChartHistory> => {
  if (infoModel.db.readyState !== 1) {
    throw new AppError("Chưa kết nối cơ sở dữ liệu. Vui lòng thử tải lịch sử sau.", 503);
  }

  const { durationMs, bucketMs } = CHART_RANGES[query.range];
  const from = new Date(Math.floor((now.getTime() - durationMs) / bucketMs) * bucketMs);
  const buckets = await infoModel.aggregate<ChartBucket>(
    BuildChartPipeline(query.deviceId, from, now, bucketMs),
    { maxTimeMS: 10_000 },
  );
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
    sampleCount: points.reduce((total, point) => total + point.sampleCount, 0),
    lastRecordedAt: buckets.at(-1)?.lastSampleAt.toISOString() ?? null,
  };
};
