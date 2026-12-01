export interface TelemetryData {
  deviceId: string;
  temperatureC: number;
  humidityPercent: number;
  updatedAt: string;
}

const finiteNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const numeric = value.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(numeric)) return null;
  const result = Number(numeric);
  return Number.isFinite(result) ? result : null;
};

export const NormalizeTelemetry = (
  payload: unknown,
  deviceId: string,
  receivedAt = new Date(),
): TelemetryData | null => {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  // The subscribed MQTT topic determines the device; never relabel another device's sample.
  if (data.deviceId !== undefined && data.deviceId !== deviceId) return null;
  const temperatureC = finiteNumber(data.temperatureC);
  const humidityPercent = finiteNumber(data.humidityPercent);
  if (
    temperatureC === null || humidityPercent === null ||
    humidityPercent < 0 || humidityPercent > 100 ||
    !Number.isFinite(receivedAt.getTime())
  ) return null;

  return { deviceId, temperatureC, humidityPercent, updatedAt: receivedAt.toISOString() };
};

export const TelemetryToRecord = (sample: TelemetryData) => ({
  deviceId: sample.deviceId,
  temperature: sample.temperatureC,
  moisture: sample.humidityPercent,
  // Keep the same receive time in live cards and persisted chart history.
  createdAt: new Date(sample.updatedAt),
  updatedAt: new Date(sample.updatedAt),
});

interface TelemetryReceiverOptions {
  deviceId: string;
  now?: () => Date;
  save: (sample: TelemetryData) => Promise<unknown>;
  onTelemetry: (sample: TelemetryData) => void;
  onHistoryUpdated: (event: { deviceId: string; recordedAt: string }) => void;
  onSaveError: (error: unknown) => void;
}

export class TelemetryReceiver {
  private current: TelemetryData | null = null;

  constructor(private readonly options: TelemetryReceiverOptions) {}

  get latest(): TelemetryData | null {
    return this.current;
  }

  async receive(payload: unknown): Promise<boolean> {
    const sample = NormalizeTelemetry(payload, this.options.deviceId, this.options.now?.() ?? new Date());
    if (!sample) return false;
    this.current = sample;
    this.options.onTelemetry(sample);

    try {
      await this.options.save(sample);
      this.options.onHistoryUpdated({ deviceId: sample.deviceId, recordedAt: sample.updatedAt });
    } catch (error) {
      this.options.onSaveError(error);
    }
    return true;
  }

  restore(sample: TelemetryData): boolean {
    if (
      sample.deviceId !== this.options.deviceId ||
      (this.current && Date.parse(sample.updatedAt) <= Date.parse(this.current.updatedAt))
    ) return false;

    this.current = sample;
    this.options.onTelemetry(sample);
    return true;
  }
}
