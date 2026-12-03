import type { PipelineStage } from "mongoose";
import { AppError } from "../../utils/ErrorHandler.js";
import type { ChartQuery, ChartRange } from "./info.types.js";

export const CHART_RANGES: Record<ChartRange, { durationMs: number; bucketMs: number }> = {
  "30m": { durationMs: 30 * 60 * 1000, bucketMs: 60 * 1000 },
  "1h": { durationMs: 60 * 60 * 1000, bucketMs: 5 * 60 * 1000 },
  "24h": { durationMs: 24 * 60 * 60 * 1000, bucketMs: 60 * 60 * 1000 },
  "7d": { durationMs: 7 * 24 * 60 * 60 * 1000, bucketMs: 6 * 60 * 60 * 1000 },
};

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

export const ParseChartQuery = (
  query: { range?: unknown; deviceId?: unknown },
  defaultDeviceId = process.env.DEVICE_ID || "garden-01",
): ChartQuery => {
  const range = query.range === undefined ? "30m" : query.range;
  if (typeof range !== "string" || !Object.hasOwn(CHART_RANGES, range)) {
    throw new AppError("Khoảng thời gian phải là 30m, 1h, 24h hoặc 7d", 400);
  }

  const rawDeviceId = query.deviceId === undefined ? defaultDeviceId : query.deviceId;
  if (
    typeof rawDeviceId !== "string" ||
    !rawDeviceId.trim() ||
    rawDeviceId.length > 128 ||
    /[\u0000-\u001f\u007f]/u.test(rawDeviceId)
  ) {
    throw new AppError("Mã thiết bị phải là chuỗi từ 1 đến 128 ký tự", 400);
  }

  return { range: range as ChartRange, deviceId: rawDeviceId.trim() };
};

export const BuildChartPipeline = (
  deviceId: string,
  from: Date,
  to: Date,
  bucketMs: number,
): PipelineStage[] => [
  { $match: { deviceId, createdAt: { $gte: from, $lte: to } } },
  ValidSensorSampleMatch,
  {
    $group: {
      _id: { $floor: { $divide: [{ $toLong: "$createdAt" }, bucketMs] } },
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
      timestamp: { $toDate: { $multiply: ["$_id", bucketMs] } },
      lastSampleAt: 1,
      temperature: 1,
      moisture: 1,
      sampleCount: 1,
    },
  },
];
