import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { socket } from "../services/garden.socket";
import { getSensorHistory } from "../services/history.service";
import type { SensorHistory, TimeRange } from "../types/garden";

// Trạng thái lịch sử gắn với khoảng thời gian của yêu cầu hiện tại.
interface HistoryState {
  range: TimeRange;
  history: SensorHistory | null;
  loading: boolean;
  error: string | null;
}

// Tải lịch sử cảm biến và cung cấp thao tác tải lại cho biểu đồ.
export default function useSensorHistory(range: TimeRange) {
  const [state, setState] = useState<HistoryState>({ range, history: null, loading: true, error: null });
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);

  // Mỗi lần đổi khoảng thời gian, tạo vòng tải và bộ lắng nghe mới.
  useEffect(() => {
    let disposed = false;
    let pending: AbortController | null = null;
    let queued = false;
    let scheduled: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      if (disposed) return;
      // Gộp các lần yêu cầu khi API chậm. Không hủy rồi khởi động lại mãi theo mỗi mẫu 5 giây.
      if (pending) { queued = true; return; }
      // Gắn AbortController để hủy yêu cầu khi hook bị dọn.
      const request = new AbortController();
      pending = request;
      // Giữ các điểm cũ trong khi tải thêm dữ liệu của cùng khoảng thời gian.
      setState((previous) => ({
        range, history: previous.range === range ? previous.history : null,
        loading: true, error: null,
      }));
      try {
        // Gọi API lịch sử và cập nhật kết quả khi hook còn hoạt động.
        const history = await getSensorHistory(range, request.signal);
        if (!disposed) setState({ range, history, loading: false, error: null });
      } catch (error: unknown) {
        // Bỏ qua lỗi do hủy yêu cầu và chuẩn hóa các lỗi còn lại để hiển thị.
        if (disposed || request.signal.aborted || axios.isCancel(error)) return;
        const message = axios.isAxiosError(error)
          ? error.response?.data?.msg || "Mất kết nối máy chủ."
          : error instanceof Error ? error.message : "Không tải được lịch sử.";
        setState((previous) => ({ ...previous, loading: false, error: message }));
      } finally {
        // Sau yêu cầu hiện tại, chạy thêm một lần nếu có yêu cầu cập nhật đang chờ.
        if (pending === request) pending = null;
        if (queued && !disposed) { queued = false; void load(); }
      }
    };
    const reload = () => { void load(); };
    // Vấn đáp — Khi backend đã lưu số đo, gộp các sự kiện lịch sử trong 250 ms trước khi gọi API.
    const onSaved = () => {
      if (scheduled === null) {
        scheduled = setTimeout(() => { scheduled = null; reload(); }, 250);
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    refreshRef.current = reload;
    // Tải lại khi Socket.IO kết nối hoặc có history_updated, khi tab hoạt động lại hoặc có mạng.
    socket.on("connect", reload);
    socket.on("history_updated", onSaved);
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    document.addEventListener("visibilitychange", onVisible);
    // Tải lần đầu ngay và định kỳ mỗi 15 giây để bù sự kiện bị lỡ.
    const timer = window.setInterval(reload, 15_000);
    reload();

    // Khi rời trang hoặc đổi khoảng, hủy yêu cầu, timer và các bộ lắng nghe cũ.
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

  // Chỉ trả dữ liệu và lỗi thuộc khoảng thời gian đang chọn.
  return {
    history: state.range === range ? state.history : null,
    loading: state.range !== range || state.loading,
    error: state.range === range ? state.error : null,
    refresh,
  };
}
