import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { socket } from "../services/garden.socket";
import { DEVICE_ID } from "../services/api.config";
import { getSensorHistory } from "../services/history.service";
import type { SensorHistory, TimeRange } from "../types/garden";

interface HistoryState {
  range: TimeRange;
  history: SensorHistory | null;
  loading: boolean;
  error: string | null;
}

export default function useSensorHistory(range: TimeRange) {
  const [state, setState] = useState<HistoryState>({ range, history: null, loading: true, error: null });
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);

  useEffect(() => {
    let disposed = false;
    let pending: AbortController | null = null;
    let queued = false;
    let scheduled: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      if (disposed) return;
      // Gộp các lần yêu cầu khi API chậm. Không hủy rồi khởi động lại mãi theo mỗi mẫu 5 giây.
      if (pending) { queued = true; return; }
      const request = new AbortController();
      pending = request;
      setState((previous) => ({
        range, history: previous.range === range ? previous.history : null,
        loading: true, error: null,
      }));
      try {
        const history = await getSensorHistory(range, request.signal);
        if (!disposed) setState({ range, history, loading: false, error: null });
      } catch (error: unknown) {
        if (disposed || request.signal.aborted || axios.isCancel(error)) return;
        const message = axios.isAxiosError(error)
          ? error.response?.data?.msg || "Không kết nối được máy chủ để tải lịch sử."
          : error instanceof Error ? error.message : "Không tải được lịch sử cảm biến.";
        setState((previous) => ({ ...previous, loading: false, error: message }));
      } finally {
        if (pending === request) pending = null;
        if (queued && !disposed) { queued = false; void load(); }
      }
    };
    const reload = () => { void load(); };
    const onSaved = (data: { deviceId?: string }) => {
      if (DEVICE_ID && data.deviceId && data.deviceId !== DEVICE_ID) return;
      if (scheduled === null) {
        scheduled = setTimeout(() => { scheduled = null; reload(); }, 250);
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    refreshRef.current = reload;
    socket.on("connect", reload);
    socket.on("history_updated", onSaved);
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(reload, 15_000);
    reload();

    return () => {
      disposed = true;
      pending?.abort();
      if (scheduled !== null) clearTimeout(scheduled);
      window.clearInterval(timer);
      socket.off("connect", reload);
      socket.off("history_updated", onSaved);
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
      document.removeEventListener("visibilitychange", onVisible);
      refreshRef.current = () => {};
    };
  }, [range]);

  return {
    history: state.range === range ? state.history : null,
    loading: state.range !== range || state.loading,
    error: state.range === range ? state.error : null,
    refresh,
  };
}
