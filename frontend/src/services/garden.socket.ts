import { io } from "socket.io-client";
import type { TelemetryData, PumpStateData, DeviceSnapshot } from "../types";
import { BACKEND_URL } from "./api.config";

// Socket.IO client kết nối tới backend (tự kết nối khi vào trang chủ)
export const socket = io(BACKEND_URL || undefined, {
  autoConnect: false,
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});

// Các hàm gửi lệnh bật/tắt bơm và đổi chế độ AUTO/MANUAL qua Socket.IO
export const turnOnPump = () => {
  socket.emit("pump_control", { pump: "ON" });
};

export const turnOffPump = () => {
  socket.emit("pump_control", { pump: "OFF" });
};

export const setMode = (mode: "AUTO" | "MANUAL") => {
  socket.emit("mode_control", { mode });
};

interface SocketHandlers {
  onTelemetry: (data: TelemetryData) => void;
  onPumpState: (data: PumpStateData) => void;
  onSnapshot: (data: DeviceSnapshot) => void;
  onDeviceStatus: (data: { status: "online" | "offline" }) => void;
  onConnection: (connected: boolean) => void;
}

// Đăng ký các listener Socket.IO, mở kết nối và trả về hàm dọn dẹp khi unmount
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
