import { create } from "zustand";
import { turnOnPump, turnOffPump, setMode, initSocketEvents } from "../services";
import type { DeviceSnapshot, PumpStateData, TelemetryData } from "../types";

// Trạng thái cảm biến, kết nối, bơm và chế độ điều khiển trong Zustand
interface GardenState {
  temperature: number | null;
  humidity: number | null;
  updatedAt: string | null;
  deviceStatus: "online" | "offline" | "unknown";
  isConnected: boolean;
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";

  init: () => () => void;
  turnOn: () => void;
  turnOff: () => void;
  changeMode: (mode: "MANUAL" | "AUTO") => void;
}

// Store đồng bộ dữ liệu realtime và gửi lệnh điều khiển tới backend qua Socket.IO
export const useGardenStore = create<GardenState>((set, get) => ({
  temperature: null,
  humidity: null,
  updatedAt: null,
  deviceStatus: "unknown",
  isConnected: false,
  pump: "OFF",
  mode: "MANUAL",

  // Kết nối Socket.IO và cập nhật state khi có dữ liệu mới
  init: () => {
    const updateTelemetry = (data: TelemetryData) => {
      if (typeof data.temperatureC !== "number" || typeof data.humidityPercent !== "number") return;
      set({
        temperature: data.temperatureC,
        humidity: data.humidityPercent,
        updatedAt: data.updatedAt ?? new Date().toISOString(),
      });
    };

    return initSocketEvents({
      onTelemetry: updateTelemetry,
      onPumpState: (data: PumpStateData) => set({ pump: data.pump, mode: data.mode }),
      onDeviceStatus: (data) => set({ deviceStatus: data.status }),
      onConnection: (isConnected) => set({ isConnected }),
      onSnapshot: (data: DeviceSnapshot) => {
        set({
          deviceStatus: data.espStatus,
          pump: data.pumpStatus,
          mode: data.pumpMode,
        });
        if (data.latestTelemetry) updateTelemetry(data.latestTelemetry);
      },
    });
  },

  // Bật bơm thủ công (bỏ qua nếu bơm đang bật)
  turnOn: () => {
    if (get().pump === "ON") return;
    turnOnPump();
    set({ pump: "ON", mode: "MANUAL" });
  },

  // Tắt bơm thủ công (bỏ qua nếu bơm đang tắt)
  turnOff: () => {
    if (get().pump === "OFF") return;
    turnOffPump();
    set({ pump: "OFF", mode: "MANUAL" });
  },

  // Đổi chế độ AUTO/MANUAL (bỏ qua nếu trùng chế độ hiện tại)
  changeMode: (mode: "MANUAL" | "AUTO") => {
    if (get().mode === mode) return;
    setMode(mode);
    set({ mode });
  },
}));
