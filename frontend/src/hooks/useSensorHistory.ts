import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { getSensorHistory, socket } from "../services";
import type { SensorHistory } from "../types";

// Hook tải lịch sử biểu đồ 30 phút và tự động cập nhật khi có mẫu mới hoặc mỗi 15 giây
export default function useSensorHistory() {
  const [history, setHistory] = useState<SensorHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  // Hủy request cũ nếu còn chạy và tải lại dữ liệu lịch sử từ backend
  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);

    try {
      const data = await getSensorHistory(controller.signal);
      setHistory(data);
      setLoading(false);
    } catch (err: unknown) {
      if (controller.signal.aborted || axios.isCancel(err)) return;
      const message = axios.isAxiosError(err)
        ? err.response?.data?.msg || "Mất kết nối máy chủ."
        : err instanceof Error
          ? err.message
          : "Không tải được lịch sử.";
      setError(message);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const reload = () => {
      void load();
    };

    reload();
    const timer = window.setInterval(reload, 15_000);
    socket.on("connect", reload);
    socket.on("history_updated", reload);

    return () => {
      controllerRef.current?.abort();
      window.clearInterval(timer);
      socket.off("connect", reload);
      socket.off("history_updated", reload);
    };
  }, [load]);

  return { history, loading, error, refresh: load };
}
