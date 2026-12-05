export type LogLayer = "WEB" | "DB" | "SOCKET" | "ESP32" | "EMAIL";

const formatPrefix = (layer: LogLayer) => `[${layer}]`.padEnd(8, " ");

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
