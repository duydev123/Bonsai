import axios from "axios";
import type { ApiResponse, SensorHistory } from "../types";
import { BACKEND_URL } from "./api.config";
import { getStoredToken } from "./auth.service";

// Tải dữ liệu lịch sử biểu đồ 30 phút gần nhất từ GET /api/infos/chart
export async function getSensorHistory(signal: AbortSignal): Promise<SensorHistory> {
  const token = getStoredToken();
  const { data } = await axios.get<ApiResponse<SensorHistory>>(`${BACKEND_URL}/api/infos/chart`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
    timeout: 12_000,
  });
  if (!data.success || !data.data) throw new Error(data.msg || "Không tải được lịch sử cảm biến.");
  return data.data;
}
