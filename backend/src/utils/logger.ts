// Nhóm nhật ký theo HTTP, MongoDB, Socket.IO, MQTT của ESP32 và email.
export type LogLayer = "WEB" | "DB" | "SOCKET" | "ESP32" | "EMAIL";

// Căn độ rộng tiền tố để log giữa các nhóm thẳng hàng.
const formatPrefix = (layer: LogLayer) => `[${layer}]`.padEnd(8, " ");

// Gọi phương thức console tương ứng với mức thông tin, cảnh báo hoặc lỗi.
export const logger = {
  info: (layer: LogLayer, message: string, ...args: unknown[]) => {
    console.log(`${formatPrefix(layer)} ${message}`, ...args);
  },
  warn: (layer: LogLayer, message: string, ...args: unknown[]) => {
    console.warn(`${formatPrefix(layer)} ${message}`, ...args);
  },
  error: (layer: LogLayer, message: string, ...args: unknown[]) => {
    console.error(`${formatPrefix(layer)} ${message}`, ...args);
  },
};
