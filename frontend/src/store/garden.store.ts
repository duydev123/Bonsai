import { create } from "zustand";
import { turnOnPump, turnOffPump, setMode, initSocketEvents } from "../services/garden.socket";
import type { TelemetryData, PumpStateData } from "../types/garden";

interface GardenState {
  temperature: number | null;
  humidity: number | null;
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";

  init: () => () => void;
  turnOn: () => void;
  turnOff: () => void;
  changeMode: (mode: "MANUAL" | "AUTO") => void;
}

export const useGardenStore = create<GardenState>((set) => ({
  temperature: null,
  humidity: null,
  pump: "OFF",
  mode: "MANUAL",

  init: () => {
    return initSocketEvents(
      (data: TelemetryData) => {
        set({
          temperature: data.temperatureC ?? null,
          humidity: data.humidityPercent ?? null,
        });
      },
      (data: PumpStateData) => {
        // Cập nhật cả trạng thái bơm lẫn chế độ khi backend/Wokwi báo về
        set({
          pump: data.pump,
          mode: data.mode,
        });
      }
    );
  },

  // Khi điều khiển thủ công Bật bơm -> Chuyển ngay chế độ sang MANUAL
  turnOn: () => {
    turnOnPump();
    set({ pump: "ON", mode: "MANUAL" });
  },

  // Khi điều khiển thủ công Tắt bơm -> Chuyển ngay chế độ sang MANUAL
  turnOff: () => {
    turnOffPump();
    set({ pump: "OFF", mode: "MANUAL" });
  },

  // Đổi chế độ chủ động (AUTO hoặc MANUAL)
  changeMode: (mode: "MANUAL" | "AUTO") => {
    setMode(mode);
    set({ mode });
  },
}));
