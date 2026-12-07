import { io } from "socket.io-client";
import type { TelemetryData, PumpStateData, DeviceSnapshot } from "../types/garden";
import { BACKEND_URL } from "./api.config";


// Tạo Socket.IO client, chờ gắn listener rồi mới kết nối và giới hạn độ trễ kết nối lại.
export const socket = io(BACKEND_URL || undefined, {
  autoConnect: false,
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});



// Gửi yêu cầu bật bơm và chuyển chế độ về MANUAL.
export const turnOnPump = () => {
  socket.emit("pump_control", { pump: "ON" });
  socket.emit("mode_control", { mode: "MANUAL" });
};

// Gửi yêu cầu tắt bơm và chuyển chế độ về MANUAL.
export const turnOffPump = () => {
  socket.emit("pump_control", { pump: "OFF" });
  socket.emit("mode_control", { mode: "MANUAL" });
};

// Gửi yêu cầu đổi chế độ AUTO hoặc MANUAL.
export const setMode = (mode: "AUTO" | "MANUAL") => {
  socket.emit("mode_control", { mode });
};



// Định nghĩa các callback cập nhật trạng thái do store cung cấp.
interface SocketHandlers {
  onTelemetry: (data: TelemetryData) => void;
  onPumpState: (data: PumpStateData) => void;
  onSnapshot: (data: DeviceSnapshot) => void;
  onDeviceStatus: (data: { status: "online" | "offline" }) => void;
  onConnection: (connected: boolean) => void;
}


export const initSocketEvents = (handlers: SocketHandlers) => {
  // Khi kết nối hoặc kết nối lại, đánh dấu kết nối và xin snapshot mới.
  const onConnect = () => {
    handlers.onConnection(true);
    socket.emit("request_state");
  };
  const onDisconnect = () => handlers.onConnection(false);
  // Vấn đáp — Frontend nhận telemetry chứa độ ẩm đất tại đây và chuyển mẫu cho onTelemetry.
  socket.on("telemetry", handlers.onTelemetry);
  // Nhận trạng thái bơm, snapshot ban đầu và trạng thái kết nối của ESP32.
  socket.on("pump_state", handlers.onPumpState);
  socket.on("initial_state", handlers.onSnapshot);
  socket.on("device_status", handlers.onDeviceStatus);
  // Theo dõi kết nối từ trình duyệt tới Socket.IO server.
  socket.on("connect", onConnect);
  socket.on("disconnect", onDisconnect);
  socket.on("connect_error", onDisconnect);
  // Mở kết nối sau khi gắn xong các listener hoặc xử lý ngay nếu đã kết nối.
  if (socket.connected) onConnect();
  else socket.connect();

  // Tháo từng listener và ngắt Socket.IO khi rời trang giám sát.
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
