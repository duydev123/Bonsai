import { create } from "zustand";
import { turnOnPump, turnOffPump, setMode, initSocketEvents } from "../services/garden.socket";
import type { DeviceSnapshot, PumpStateData, TelemetryData } from "../types/garden";
import { getDeviceSnapshot } from "../services/history.service";
import { mergeTelemetry } from "../utils/telemetry";

// Trạng thái số đo, thời điểm từng mẫu, kết nối, bơm và chế độ mà Home sử dụng.
interface GardenState {
  temperature: number | null;
  humidity: number | null;
  temperatureUpdatedAt: string | null;
  humidityUpdatedAt: string | null;
  deviceStatus: "online" | "offline" | "unknown";
  isConnected: boolean;
  serverOffsetMs: number;
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";

  init: () => () => void;
  turnOn: () => void;
  turnOff: () => void;
  changeMode: (mode: "MANUAL" | "AUTO") => void;
  receiveTelemetry: (data: TelemetryData) => void;
  receiveSnapshot: (data: DeviceSnapshot, clientTime?: number) => void;
}

// Khởi tạo trạng thái trước khi nhận bản tin từ backend.
export const useGardenStore = create<GardenState>((set, get) => ({
  temperature: null,
  humidity: null,
  temperatureUpdatedAt: null,
  humidityUpdatedAt: null,
  deviceStatus: "unknown",
  isConnected: false,
  serverOffsetMs: 0,
  pump: "OFF",
  mode: "MANUAL",

  // Vấn đáp — Cập nhật số đo trực tiếp vào Zustand qua mergeTelemetry.
  receiveTelemetry: (data) => {
    set((previous) => mergeTelemetry(previous, data));
  },

  // Đồng bộ trạng thái thiết bị, bơm và chế độ từ snapshot.
  receiveSnapshot: (data, clientTime = Date.now()) => {
    const serverTime = data.serverNow ? Date.parse(data.serverNow) : NaN;
    set((previous) => ({
      deviceStatus: data.espStatus,
      pump: data.pumpStatus,
      mode: data.pumpMode,
      // Ước lượng độ lệch giờ giữa backend và trình duyệt.
      serverOffsetMs: Number.isFinite(serverTime) ? serverTime - clientTime : previous.serverOffsetMs,
    }));
    // Chuyển số đo trong snapshot qua cùng bộ lọc timestamp với Socket.IO.
    if (data.latestTelemetry) get().receiveTelemetry(data.latestTelemetry);
  },

  // Kết nối Socket.IO và bổ sung tải snapshot định kỳ qua HTTP.
  init: () => {
    let disposed = false;
    let pending: AbortController | null = null;
    const refreshStatus = async () => {
      // Giữ tối đa một yêu cầu snapshot đang chạy.
      if (disposed || pending) return;
      const request = new AbortController();
      pending = request;
      const startedAt = Date.now();
      try {
        const snapshot = await getDeviceSnapshot(request.signal);
        // Dùng mốc giữa lúc gửi và nhận HTTP để ước lượng giờ trình duyệt tương ứng với giờ server.
        if (!disposed) get().receiveSnapshot(snapshot, (startedAt + Date.now()) / 2);
      } catch {
        // Giữ số đo cũ với timestamp cũ; giao diện sẽ báo quá hạn thay vì giả có mẫu mới.
      } finally {
        if (pending === request) pending = null;
      }
    };
    const refresh = () => { void refreshStatus(); };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    // Gắn callback nhận số đo, phản hồi bơm, snapshot và các trạng thái kết nối.
    const cleanupSocket = initSocketEvents({
      onTelemetry: (data: TelemetryData) => get().receiveTelemetry(data),
      onPumpState: (data: PumpStateData) => set({ pump: data.pump, mode: data.mode }),
      onSnapshot: (data: DeviceSnapshot) => get().receiveSnapshot(data),
      onDeviceStatus: (data) => set({ deviceStatus: data.status }),
      onConnection: (isConnected) => { set({ isConnected }); if (isConnected) refresh(); },
    });
    // Đồng bộ ngay, mỗi 15 giây và khi trở lại tab hoặc có mạng.
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);

    // Hủy yêu cầu đang chạy, timer và listener khi rời trang.
    return () => {
      disposed = true;
      pending?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      cleanupSocket();
      set({ isConnected: false });
    };
  },

  // Gửi lệnh bật và cập nhật giao diện sang ON/MANUAL ngay.
  turnOn: () => {
    if (get().pump === "ON") return;
    turnOnPump();
    set({ pump: "ON", mode: "MANUAL" });
  },

  // Gửi lệnh tắt và cập nhật giao diện sang OFF/MANUAL ngay.
  turnOff: () => {
    if (get().pump === "OFF") return;
    turnOffPump();
    set({ pump: "OFF", mode: "MANUAL" });
  },

  // Gửi lệnh đổi chế độ nếu người dùng chọn chế độ khác hiện tại.
  changeMode: (mode: "MANUAL" | "AUTO") => {
    if (get().mode === mode) return;
    setMode(mode);
    set({ mode });
  },
}));
