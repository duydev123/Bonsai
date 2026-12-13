import type { TelemetryData } from "../infos/info.types.js";

// Ngưỡng độ ẩm đất khô (%) và khoảng gián đoạn tối đa giữa 2 mẫu liên tiếp
export const DRY_SOIL_THRESHOLD = 35;
const MAX_SAMPLE_GAP_MS = 15_000;

// Kiểu dữ liệu cấu hình và trạng thái cảnh báo
export interface AlertTiming {
  dryDurationMs: number;
  signalTimeoutMs: number;
}

export interface GardenAlert {
  kind: "dry-soil" | "signal-lost";
  since: number;
  detectedAt: number;
  thresholdMs: number;
  sample: TelemetryData | null;
}

export interface AlertMonitor {
  recordSample: (sample: TelemetryData) => void;
  recordOnline: (now?: number) => void;
  interruptMeasurements: () => void;
  getAlert: (now?: number) => GardenAlert | null;
}

// Tạo bộ theo dõi trạng thái đất khô liên tục và mất tín hiệu từ ESP32
export const createGardenAlertMonitor = (
  timing: AlertTiming,
  initialSignalAt = Date.now(),
): AlertMonitor => {
  let latestSample: TelemetryData | null = null;
  let drySince: number | null = null;
  let lastSignalAt = initialSignalAt;

  // Đặt lại chuỗi đếm đất khô khi mất kết nối hoặc gián đoạn đo
  const interruptMeasurements = () => {
    drySince = null;
  };

  // Ghi nhận mẫu số đo mới và cập nhật mốc bắt đầu đất khô
  const recordSample = (sample: TelemetryData) => {
    const measuredAt = Date.parse(sample.updatedAt);
    if (measuredAt < lastSignalAt) return;

    if (measuredAt - lastSignalAt > MAX_SAMPLE_GAP_MS) {
      interruptMeasurements();
    }
    lastSignalAt = measuredAt;
    latestSample = sample;
    drySince = sample.humidityPercent < DRY_SOIL_THRESHOLD
      ? (drySince ?? measuredAt)
      : null;
  };

  // Ghi nhận thiết bị vừa online trở lại
  const recordOnline = (now = Date.now()) => {
    lastSignalAt = now;
    interruptMeasurements();
  };

  // Kiểm tra hiện tại có vượt ngưỡng mất tín hiệu hoặc đất khô liên tục hay không
  const getAlert = (now = Date.now()): GardenAlert | null => {
    const silence = now - lastSignalAt;

    if (silence > timing.signalTimeoutMs) {
      return {
        kind: "signal-lost",
        since: lastSignalAt,
        detectedAt: now,
        thresholdMs: timing.signalTimeoutMs,
        sample: latestSample,
      };
    }

    if (
      drySince !== null &&
      silence <= MAX_SAMPLE_GAP_MS &&
      lastSignalAt - drySince >= timing.dryDurationMs
    ) {
      return {
        kind: "dry-soil",
        since: drySince,
        detectedAt: now,
        thresholdMs: timing.dryDurationMs,
        sample: latestSample,
      };
    }

    return null;
  };

  return { recordSample, recordOnline, interruptMeasurements, getAlert };
};
