import axios from "axios";
import type { ApiResponse } from "../types/auth";
import type { DeviceSnapshot, SensorHistory, TimeRange } from "../types/garden";
import { BACKEND_URL, DEVICE_ID } from "./api.config";
import { getStoredToken } from "./auth.service";

export async function getSensorHistory(range: TimeRange, signal: AbortSignal): Promise<SensorHistory> {
  const token = getStoredToken();
  const { data } = await axios.get<ApiResponse<SensorHistory>>(`${BACKEND_URL}/api/infos/chart`, {
    params: { range, deviceId: DEVICE_ID },
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
    timeout: 12_000,
  });
  if (!data.success || !data.data) throw new Error(data.msg || "Không tải được lịch sử cảm biến.");
  return data.data;
}

export async function getDeviceSnapshot(signal: AbortSignal): Promise<DeviceSnapshot> {
  const { data } = await axios.get<{ data: DeviceSnapshot }>(`${BACKEND_URL}/api/device/status`, {
    signal, timeout: 8_000,
  });
  return data.data;
}
