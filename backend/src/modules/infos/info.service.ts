import infoModel from "./info.model.js";
import { AppError } from "../../utils/ErrorHandler.js";
import { BuildChartPipeline, CHART_RANGES } from "./info.chart.js";
import type { ChartHistory, ChartQuery, Info } from "./info.types.js";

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

interface ChartBucket {
  timestamp: Date;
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
  const from = new Date(now.getTime() - durationMs);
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
    lastRecordedAt: points.at(-1)?.timestamp ?? null,
  };
};
