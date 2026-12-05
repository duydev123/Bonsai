import { create } from "zustand";
import { turnOnPump, turnOffPump, setMode, initSocketEvents } from "../services/garden.socket";
import type { DeviceSnapshot, PumpStateData, TelemetryData } from "../types/garden";
import { getDeviceSnapshot } from "../services/history.service";
import { mergeTelemetry } from "../utils/telemetry";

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

  receiveTelemetry: (data) => {
    set((previous) => mergeTelemetry(previous, data));
  },

  receiveSnapshot: (data, clientTime = Date.now()) => {
    const serverTime = data.serverNow ? Date.parse(data.serverNow) : NaN;
    set((previous) => ({
      deviceStatus: data.espStatus,
      pump: data.pumpStatus,
      mode: data.pumpMode,
      serverOffsetMs: Number.isFinite(serverTime) ? serverTime - clientTime : previous.serverOffsetMs,
    }));
    if (data.latestTelemetry) get().receiveTelemetry(data.latestTelemetry);
  },

  init: () => {
    let disposed = false;
    let pending: AbortController | null = null;
    const refreshStatus = async () => {
      if (disposed || pending) return;
      const request = new AbortController();
      pending = request;
      const startedAt = Date.now();
      try {
        const snapshot = await getDeviceSnapshot(request.signal);
        if (!disposed) get().receiveSnapshot(snapshot, (startedAt + Date.now()) / 2);
      } catch {
        // Giữ số đo cũ với timestamp cũ; giao diện sẽ báo quá hạn thay vì giả có mẫu mới.
      } finally {
        if (pending === request) pending = null;
      }
    };
    const refresh = () => { void refreshStatus(); };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const cleanupSocket = initSocketEvents({
      onTelemetry: (data: TelemetryData) => get().receiveTelemetry(data),
      onPumpState: (data: PumpStateData) => set({ pump: data.pump, mode: data.mode }),
      onSnapshot: (data: DeviceSnapshot) => get().receiveSnapshot(data),
      onDeviceStatus: (data) => set({ deviceStatus: data.status }),
      onConnection: (isConnected) => { set({ isConnected }); if (isConnected) refresh(); },
    });
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);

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

  turnOn: () => {
    if (get().pump === "ON") return;
    turnOnPump();
    set({ pump: "ON", mode: "MANUAL" });
  },

  turnOff: () => {
    if (get().pump === "OFF") return;
    turnOffPump();
    set({ pump: "OFF", mode: "MANUAL" });
  },

  changeMode: (mode: "MANUAL" | "AUTO") => {
    if (get().mode === mode) return;
    setMode(mode);
    set({ mode });
  },
}));
