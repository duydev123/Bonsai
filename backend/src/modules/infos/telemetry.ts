export interface TelemetryData {
  temperatureC: number;
  humidityPercent: number;
  updatedAt: string;
}

export const ParseTelemetryPayload = (raw: string): unknown => {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);

  // chip.c++ publishes temperature and soil moisture as two CSV fields.
  const parts = trimmed.split(",").map((part) => part.trim());
  if (parts.length === 2) {
    return { temperatureC: parts[0], humidityPercent: parts[1] };
  }
  throw new Error(`Định dạng telemetry không hợp lệ: "${trimmed}"`);
};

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
  receivedAt = new Date(),
): TelemetryData | null => {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const temperatureC = finiteNumber(data.temperatureC);
  // JSON from esp32/main.ino includes a separate air humidity reading.
  const humidityPercent = finiteNumber(data.soilMoisturePercent === undefined
    ? data.humidityPercent
    : data.soilMoisturePercent);
  if (
    temperatureC === null || humidityPercent === null ||
    humidityPercent < 0 || humidityPercent > 100 ||
    !Number.isFinite(receivedAt.getTime())
  ) return null;

  return { temperatureC, humidityPercent, updatedAt: receivedAt.toISOString() };
};

export const TelemetryToRecord = (sample: TelemetryData) => ({
  temperature: sample.temperatureC,
  moisture: sample.humidityPercent,
  createdAt: new Date(sample.updatedAt),
  updatedAt: new Date(sample.updatedAt),
});

interface TelemetryReceiverOptions {
  now?: () => Date;
  save: (sample: TelemetryData) => Promise<unknown>;
  onTelemetry: (sample: TelemetryData) => void;
  onHistoryUpdated: (event: { recordedAt: string }) => void;
  onSaveError: (error: unknown) => void;
}

export class TelemetryReceiver {
  private current: TelemetryData | null = null;

  constructor(private readonly options: TelemetryReceiverOptions) {}

  get latest(): TelemetryData | null {
    return this.current;
  }

  async receive(payload: unknown, onSample?: (sample: TelemetryData) => void): Promise<boolean> {
    const sample = NormalizeTelemetry(payload, this.options.now?.() ?? new Date());
    if (!sample) return false;
    this.current = sample;
    this.options.onTelemetry(sample);
    onSample?.(sample);

    try {
      await this.options.save(sample);
      this.options.onHistoryUpdated({ recordedAt: sample.updatedAt });
    } catch (error) {
      this.options.onSaveError(error);
    }
    return true;
  }

  restore(sample: TelemetryData): boolean {
    if (this.current && Date.parse(sample.updatedAt) <= Date.parse(this.current.updatedAt)) {
      return false;
    }

    this.current = sample;
    this.options.onTelemetry(sample);
    return true;
  }
}
