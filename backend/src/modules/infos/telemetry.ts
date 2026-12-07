// Mẫu chuẩn từ backend. humidityPercent biểu diễn phần trăm độ ẩm đất.
export interface TelemetryData {
  temperatureC: number;
  humidityPercent: number;
  updatedAt: string;
}

// Giải mã nội dung MQTT theo định dạng mà firmware gửi lên.
export const ParseTelemetryPayload = (raw: string): unknown => {
  const trimmed = raw.trim();
  // Giải mã JSON khi dữ liệu bắt đầu bằng dấu ngoặc nhọn.
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);

  // chip.c++ publishes temperature and soil moisture as two CSV fields.
  const parts = trimmed.split(",").map((part) => part.trim());
  // Trường thứ hai trong CSV của chip.c++ là độ ẩm đất.
  if (parts.length === 2) {
    return { temperatureC: parts[0], humidityPercent: parts[1] };
  }
  throw new Error(`Định dạng telemetry không hợp lệ: "${trimmed}"`);
};

// Kiểm tra số hữu hạn và chấp nhận chuỗi viết đúng định dạng số thập phân hoặc số mũ.
const finiteNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const numeric = value.trim();
  // Kiểm tra toàn bộ chuỗi trước khi chuyển kiểu để loại chuỗi rỗng, hệ hex và hậu tố đơn vị.
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(numeric)) return null;
  const result = Number(numeric);
  return Number.isFinite(result) ? result : null;
};

// Chuẩn hóa mẫu và gắn thời điểm backend tiếp nhận.
export const NormalizeTelemetry = (
  payload: unknown,
  receivedAt = new Date(),
): TelemetryData | null => {
  // Chỉ xử lý payload có hình dạng đối tượng.
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const temperatureC = finiteNumber(data.temperatureC);
  // JSON from esp32/main.ino includes a separate air humidity reading.
  // Vấn đáp — Ưu tiên soilMoisturePercent của firmware JSON, dùng humidityPercent khi trường đất vắng mặt.
  const humidityPercent = finiteNumber(data.soilMoisturePercent === undefined
    ? data.humidityPercent
    : data.soilMoisturePercent);
  // Loại mẫu nếu nhiệt độ hoặc độ ẩm không hợp lệ, độ ẩm ngoài 0–100%, hoặc thời điểm nhận lỗi.
  if (
    temperatureC === null || humidityPercent === null ||
    humidityPercent < 0 || humidityPercent > 100 ||
    !Number.isFinite(receivedAt.getTime())
  ) return null;

  return { temperatureC, humidityPercent, updatedAt: receivedAt.toISOString() };
};

// Đổi tên trường sang schema MongoDB và dùng cùng thời điểm với mẫu đã phát lên web.
export const TelemetryToRecord = (sample: TelemetryData) => ({
  temperature: sample.temperatureC,
  moisture: sample.humidityPercent,
  createdAt: new Date(sample.updatedAt),
  updatedAt: new Date(sample.updatedAt),
});

// Các thao tác lưu, phát sự kiện và xử lý lỗi do server truyền vào.
interface TelemetryReceiverOptions {
  now?: () => Date;
  save: (sample: TelemetryData) => Promise<unknown>;
  onTelemetry: (sample: TelemetryData) => void;
  onHistoryUpdated: (event: { recordedAt: string }) => void;
  onSaveError: (error: unknown) => void;
}

// Giữ mẫu mới nhất trong bộ nhớ và điều phối cập nhật trực tiếp với lưu lịch sử.
export class TelemetryReceiver {
  private current: TelemetryData | null = null;

  constructor(private readonly options: TelemetryReceiverOptions) {}

  get latest(): TelemetryData | null {
    return this.current;
  }

  async receive(payload: unknown, onSample?: (sample: TelemetryData) => void): Promise<boolean> {
    // Mẫu lỗi dừng ở đây trước khi phát sự kiện, theo dõi cảnh báo hoặc lưu MongoDB.
    const sample = NormalizeTelemetry(payload, this.options.now?.() ?? new Date());
    if (!sample) return false;
    // Giữ mẫu mới nhất để phục vụ snapshot.
    this.current = sample;
    // Vấn đáp — Gọi callback phát telemetry lên frontend ngay trước bước lưu MongoDB.
    this.options.onTelemetry(sample);
    // Đưa mẫu hợp lệ vào bộ theo dõi cảnh báo nếu bên gọi cung cấp callback.
    onSample?.(sample);

    try {
      // Lưu số đo và chỉ báo history_updated khi lưu thành công.
      await this.options.save(sample);
      this.options.onHistoryUpdated({ recordedAt: sample.updatedAt });
    } catch (error) {
      // Báo lỗi ghi dữ liệu. Mẫu trực tiếp đã được phát trước bước này.
      this.options.onSaveError(error);
    }
    return true;
  }

  // Khôi phục mẫu từ MongoDB khi mẫu đó mới hơn số đo đang giữ.
  restore(sample: TelemetryData): boolean {
    if (this.current && Date.parse(sample.updatedAt) <= Date.parse(this.current.updatedAt)) {
      return false;
    }

    this.current = sample;
    // Phát mẫu đã khôi phục với timestamp gốc để giao diện hiển thị đúng tuổi dữ liệu.
    this.options.onTelemetry(sample);
    return true;
  }
}
