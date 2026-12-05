import type { TelemetryData } from "../infos/telemetry.js";

export const DRY_SOIL_THRESHOLD = 35;
const DRY_DURATION_MS = 5 * 60_000;
const SIGNAL_TIMEOUT_MS = 60_000;
const MAX_SAMPLE_GAP_MS = 15_000;

export interface GardenAlert {
  kind: "dry-soil" | "signal-lost";
  deviceId: string;
  since: number;
  detectedAt: number;
  sample: TelemetryData | null;
}

export class GardenAlertMonitor {
  private latestSample: TelemetryData | null = null;
  private drySince: number | null = null;

  constructor(private readonly deviceId: string, private lastSignalAt = Date.now()) {}

  recordSample = (sample: TelemetryData): void => {
    const measuredAt = Date.parse(sample.updatedAt);
    if (measuredAt < this.lastSignalAt) return;

    if (measuredAt - this.lastSignalAt > MAX_SAMPLE_GAP_MS) this.interruptMeasurements();
    this.lastSignalAt = measuredAt;
    this.latestSample = sample;
    this.drySince = sample.humidityPercent < DRY_SOIL_THRESHOLD
      ? this.drySince ?? measuredAt
      : null;
  };

  recordOnline(now = Date.now()): void {
    this.lastSignalAt = now;
    this.interruptMeasurements();
  }

  interruptMeasurements(): void {
    this.drySince = null;
  }

  getAlert(now = Date.now()): GardenAlert | null {
    const details = { deviceId: this.deviceId, detectedAt: now, sample: this.latestSample };
    const silence = now - this.lastSignalAt;
    if (silence > SIGNAL_TIMEOUT_MS) {
      return { ...details, kind: "signal-lost", since: this.lastSignalAt };
    }

    if (
      this.drySince !== null && silence <= MAX_SAMPLE_GAP_MS &&
      this.lastSignalAt - this.drySince >= DRY_DURATION_MS
    ) {
      return { ...details, kind: "dry-soil", since: this.drySince };
    }

    return null;
  }
}
