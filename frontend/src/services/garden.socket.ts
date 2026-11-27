import { io } from "socket.io-client";
import type { TelemetryData, PumpStateData } from "../types/garden";

export const socket = io("http://localhost:3000");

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
export const initSocketEvents = (
  onTelemetry: (data: TelemetryData) => void,
  onPumpState: (data: PumpStateData) => void
) => {
  socket.on("telemetry", onTelemetry);
  
  // Khi Wokwi/Backend phản hồi trạng thái bơm và chế độ
  socket.on("pump_state", onPumpState);

  // Khi vừa kết nối, lấy trạng thái khởi tạo ban đầu
  socket.on("initial_state", (data: any) => {
    if (data.latestTelemetry) {
      onTelemetry(data.latestTelemetry);
    }
    if (data.pumpStatus || data.pumpMode) {
      onPumpState({
        pump: data.pumpStatus || "OFF",
        mode: data.pumpMode || "MANUAL",
      });
    }
  });

  return () => {
    socket.off("telemetry", onTelemetry);
    socket.off("pump_state", onPumpState);
    socket.off("initial_state");
  };
};
