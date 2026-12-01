import { io } from "socket.io-client";
import type { TelemetryData, PumpStateData, DeviceSnapshot } from "../types/garden";
import { BACKEND_URL } from "./api.config";

// Chỉ kết nối sau khi đã đăng ký listener để không bỏ lỡ initial_state.
export const socket = io(BACKEND_URL || undefined, {
  autoConnect: false,
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});

// --- Lệnh điều khiển gửi lên Backend ---

/**
 * Điều khiển bơm thủ công:
 * Đồng thời chuyển chế độ sang MANUAL để ESP32 không bị chế độ AUTO tự động đè lệnh
 */
export const turnOnPump = () => {
  socket.emit("pump_control", { pump: "ON" });
  socket.emit("mode_control", { mode: "MANUAL" });
};

export const turnOffPump = () => {
  socket.emit("pump_control", { pump: "OFF" });
  socket.emit("mode_control", { mode: "MANUAL" });
};

export const setMode = (mode: "AUTO" | "MANUAL") => {
  socket.emit("mode_control", { mode });
};

// --- Lắng nghe dữ liệu từ Backend ---
interface SocketHandlers {
  onTelemetry: (data: TelemetryData) => void;
  onPumpState: (data: PumpStateData) => void;
  onSnapshot: (data: DeviceSnapshot) => void;
  onDeviceStatus: (data: { status: "online" | "offline" }) => void;
  onConnection: (connected: boolean) => void;
}

export const initSocketEvents = (handlers: SocketHandlers) => {
  const onConnect = () => {
    handlers.onConnection(true);
    socket.emit("request_state");
  };
  const onDisconnect = () => handlers.onConnection(false);
  socket.on("telemetry", handlers.onTelemetry);
  socket.on("pump_state", handlers.onPumpState);
  socket.on("initial_state", handlers.onSnapshot);
  socket.on("device_status", handlers.onDeviceStatus);
  socket.on("connect", onConnect);
  socket.on("disconnect", onDisconnect);
  socket.on("connect_error", onDisconnect);
  if (socket.connected) onConnect();
  else socket.connect();

  return () => {
    socket.off("telemetry", handlers.onTelemetry);
    socket.off("pump_state", handlers.onPumpState);
    socket.off("initial_state", handlers.onSnapshot);
    socket.off("device_status", handlers.onDeviceStatus);
    socket.off("connect", onConnect);
    socket.off("disconnect", onDisconnect);
    socket.off("connect_error", onDisconnect);
    socket.disconnect();
  };
};
