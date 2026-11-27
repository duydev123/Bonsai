export interface TelemetryData {
  temperatureC?: number;
  humidityPercent?: number;
}

export interface PumpStateData {
  pump: "ON" | "OFF";
  mode: "MANUAL" | "AUTO";
}
