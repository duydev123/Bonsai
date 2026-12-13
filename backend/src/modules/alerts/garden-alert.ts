import type { TelemetryData } from "../infos/telemetry.js";

// Mặc định, cảnh báo khi đất dưới 35% trong 5 phút hoặc thiết bị im lặng hơn 60 giây.
export const DRY_SOIL_THRESHOLD = 35;
const DEFAULT_ALERT_TIMING = {
  dryDurationMs: 5 * 60_000,
  signalTimeoutMs: 60_000,
};
const MAX_SAMPLE_GAP_MS = 15_000;

// Mô tả loại cảnh báo, thiết bị, thời gian và số đo gần nhất để soạn thư.
export interface GardenAlert {
  kind: "dry-soil" | "signal-lost";
  deviceId: string;
  since: number;
  detectedAt: number;
  thresholdMs: number;
  sample: TelemetryData | null;
}

// Bộ theo dõi tín hiệu thiết bị và chuỗi mẫu đất khô.
export class GardenAlertMonitor {
  private latestSample: TelemetryData | null = null;
  private drySince: number | null = null;

  constructor(
    private readonly deviceId: string,
    private lastSignalAt = Date.now(),
    private readonly timing: Readonly<typeof DEFAULT_ALERT_TIMING> = DEFAULT_ALERT_TIMING,
  ) {}

  recordSample = (sample: TelemetryData): void => {
    // Đọc timestamp của mẫu và bỏ mẫu đến trước tín hiệu mới nhất.
    const measuredAt = Date.parse(sample.updatedAt);
    if (measuredAt < this.lastSignalAt) return;

    // Khoảng ngắt lớn hơn 15 giây cắt chuỗi mẫu đang dùng để phát hiện đất khô.
    if (measuredAt - this.lastSignalAt > MAX_SAMPLE_GAP_MS) this.interruptMeasurements();
    this.lastSignalAt = measuredAt;
    this.latestSample = sample;
    // Ghi thời điểm bắt đầu khi đất dưới ngưỡng, đặt lại khi mẫu đạt từ 35%.
    this.drySince = sample.humidityPercent < DRY_SOIL_THRESHOLD
      ? this.drySince ?? measuredAt
      : null;
  };

  // Tín hiệu online bắt đầu một chuỗi theo dõi mới và cập nhật mốc tín hiệu.
  recordOnline(now = Date.now()): void {
    this.lastSignalAt = now;
    this.interruptMeasurements();
  }

  // Xóa thời điểm bắt đầu khô khi phép đo bị gián đoạn.
  interruptMeasurements(): void {
    this.drySince = null;
  }

  getAlert(now = Date.now()): GardenAlert | null {
    const details = { deviceId: this.deviceId, detectedAt: now, sample: this.latestSample };
    const silence = now - this.lastSignalAt;
    const { dryDurationMs, signalTimeoutMs } = this.timing;
    // Ưu tiên báo mất tín hiệu khi thời gian im lặng vượt ngưỡng.
    if (silence > signalTimeoutMs) {
      return { ...details, kind: "signal-lost", since: this.lastSignalAt, thresholdMs: signalTimeoutMs };
    }

    // Vấn đáp — Báo đất khô khi chuỗi mẫu kéo dài đủ thời gian và mẫu gần nhất còn mới.
    if (
      this.drySince !== null && silence <= MAX_SAMPLE_GAP_MS &&
      this.lastSignalAt - this.drySince >= dryDurationMs
    ) {
      return { ...details, kind: "dry-soil", since: this.drySince, thresholdMs: dryDurationMs };
    }

    return null;
  }
}
