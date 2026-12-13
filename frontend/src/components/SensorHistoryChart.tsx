import { useEffect, useRef } from "react";
import {
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import type { ChartOptions, ScatterDataPoint } from "chart.js";
import { AlertCircle, BarChart3, RefreshCw } from "lucide-react";
import { useSensorHistory } from "../hooks";
import type { SensorHistory } from "../types";
import { formatDateTime, formatHumidity, formatTemperature } from "../utils";

// Đăng ký các thành phần Chart.js cần dùng cho biểu đồ đường 2 trục
Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  Tooltip,
  Legend,
);

// Bộ định dạng mốc giờ trên trục X và số lượng mẫu đo
const tickFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const countFormat = new Intl.NumberFormat("vi-VN");

// Tạo cấu hình Chart.js (tooltip trắng, trục X thời gian và 2 trục Y nhiệt độ / độ ẩm đất)
function chartOptions(history: SensorHistory | null): ChartOptions<"line"> {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    parsing: false,
    normalized: true,
    font: { family: '"Be Vietnam Pro", sans-serif' },
    interaction: { mode: "index", intersect: false },
    layout: { padding: { top: 18, right: 8, left: 8 } },
    plugins: {
      legend: {
        position: "bottom",
        labels: {
          usePointStyle: true,
          boxWidth: 10,
          boxHeight: 8,
          padding: 20,
          color: "#525252",
          font: { size: 13 },
        },
      },
      tooltip: {
        backgroundColor: "rgba(255, 255, 255, 0.98)",
        borderColor: "#e5dfd9",
        borderWidth: 1,
        cornerRadius: 12,
        padding: 14,
        titleColor: "#171717",
        bodyColor: "#404040",
        footerColor: "#737373",
        titleMarginBottom: 8,
        bodySpacing: 6,
        footerMarginTop: 8,
        boxWidth: 8,
        boxHeight: 8,
        boxPadding: 6,
        usePointStyle: true,
        titleFont: { size: 13, weight: "bold" },
        bodyFont: { size: 13, weight: 500 },
        footerFont: { size: 12, weight: "normal" },
        callbacks: {
          title: (items) => {
            const timestamp = items[0]?.parsed.x;
            return typeof timestamp === "number" ? formatDateTime(timestamp) : "";
          },
          label: (item) => {
            const value = item.parsed.y;
            if (value === null) return `${item.dataset.label}: —`;
            return item.dataset.yAxisID === "temperature"
              ? `Nhiệt độ: ${formatTemperature(value)} °C`
              : `Độ ẩm đất: ${formatHumidity(value)} %`;
          },
          footer: (items) => {
            const point = history?.points[items[0]?.dataIndex];
            return point
              ? `Trung bình từ ${countFormat.format(point.sampleCount)} mẫu đo`
              : "";
          },
        },
      },
    },
    scales: {
      x: {
        type: "linear",
        min: history ? Date.parse(history.from) : undefined,
        max: history ? Date.parse(history.to) : undefined,
        offset: false,
        title: {
          display: true,
          text: "Thời gian",
          color: "#737373",
          font: { size: 13 },
        },
        grid: { display: false },
        border: { color: "#e5e5e5" },
        ticks: {
          maxTicksLimit: 7,
          maxRotation: 0,
          color: "#737373",
          font: { size: 12 },
          callback: (value) => tickFormat.format(new Date(Number(value))),
        },
      },
      temperature: {
        type: "linear",
        position: "left",
        min: 0,
        suggestedMax: 60,
        title: { display: false },
        grid: { color: "#ece8e4" },
        border: { display: false },
        ticks: { color: "#9a3412", stepSize: 10, font: { size: 12, weight: 500 } },
      },
      moisture: {
        type: "linear",
        position: "right",
        min: 0,
        max: 110,
        title: { display: false },
        grid: { drawOnChartArea: false },
        border: { display: false },
        ticks: {
          color: "#1e40af",
          stepSize: 20,
          font: { size: 12, weight: 500 },
          callback: (value) => (Number(value) <= 100 ? String(value) : ""),
        },
      },
    },
  };
}

// Thẻ biểu đồ lịch sử nhiệt độ và độ ẩm đất trong 30 phút gần nhất
export default function SensorHistoryChart() {
  const { history, loading, error, refresh } = useSensorHistory();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart<"line", ScatterDataPoint[]> | null>(null);
  const hasPoints = Boolean(history?.points.length);

  // Khởi tạo đối tượng Chart.js khi mount và hủy khi unmount
  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart<"line", ScatterDataPoint[]>(canvasRef.current, {
      type: "line",
      data: { datasets: [] },
      options: chartOptions(null),
    });
    chartRef.current = chart;
    return () => {
      chart.destroy();
      chartRef.current = null;
    };
  }, []);

  // Cập nhật 2 chuỗi dữ liệu nhiệt độ và độ ẩm đất mỗi khi history thay đổi
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const points = history?.points ?? [];
    chart.data.datasets = [
      {
        order: 1,
        label: "Nhiệt độ (°C)",
        yAxisID: "temperature",
        showLine: true,
        clip: false,
        borderColor: "#c2410c",
        backgroundColor: "#c2410c",
        borderWidth: 3,
        pointRadius: 4.5,
        pointHoverRadius: 6.5,
        pointHitRadius: 12,
        pointBackgroundColor: "#c2410c",
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        tension: 0.25,
        spanGaps: true,
        data: points.map((point) => ({
          x: Date.parse(point.timestamp),
          y: point.temperature,
        })),
      },
      {
        order: 2,
        label: "Độ ẩm đất (%)",
        yAxisID: "moisture",
        showLine: true,
        clip: false,
        borderColor: "#1d4ed8",
        backgroundColor: "#1d4ed8",
        borderWidth: 3,
        pointRadius: 4.5,
        pointHoverRadius: 6.5,
        pointHitRadius: 12,
        pointBackgroundColor: "#1d4ed8",
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        tension: 0.25,
        spanGaps: true,
        data: points.map((point) => ({
          x: Date.parse(point.timestamp),
          y: point.moisture,
        })),
      },
    ];
    chart.options = chartOptions(history);
    chart.update("none");
    chart.resize();
  }, [history]);

  return (
    <section className="card-shadow rounded-3xl p-6 flex flex-col flex-1 h-full min-w-0 max-w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-neutral-50 to-neutral-100 border border-neutral-200/80 shadow-xs flex items-center justify-center text-neutral-700 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <h2 className="text-xl md:text-2xl font-semibold text-neutral-800 tracking-tight">
            Biểu đồ lịch sử
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3.5 py-2 rounded-xl bg-neutral-100/90 border border-neutral-200/70 inset-well text-sm font-medium text-neutral-700">
            30 phút gần nhất
          </span>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            aria-label="Làm mới biểu đồ"
            title="Làm mới biểu đồ"
            className="p-2.5 rounded-xl bg-white border border-neutral-200/90 shadow-xs text-neutral-600 hover:bg-neutral-50 hover:border-neutral-300 active:scale-[0.96] cursor-pointer disabled:opacity-50 disabled:cursor-wait transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && hasPoints && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-800"
        >
          <p className="flex-1">Chưa cập nhật được dữ liệu mới.</p>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="font-semibold underline cursor-pointer disabled:opacity-50 shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      <div className="relative flex-1 min-h-75 min-w-0 max-w-full rounded-2xl bg-[#FCF9F7] border border-neutral-200/70 inset-well">
        <div className="absolute inset-3">
          <canvas ref={canvasRef} className={hasPoints ? "" : "opacity-0"} />
        </div>

        {!hasPoints && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-neutral-50/70 p-6 text-center">
            {loading ? (
              <>
                <RefreshCw className="w-7 h-7 text-neutral-400 animate-spin" />
                <p className="text-sm text-neutral-500">Đang tải lịch sử đo…</p>
              </>
            ) : error ? (
              <>
                <AlertCircle className="w-8 h-8 text-[#C85F45]" />
                <div>
                  <p className="text-sm font-medium text-neutral-700">
                    Không tải được lịch sử đo
                  </p>
                  <p className="text-xs text-neutral-500 mt-1">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={refresh}
                  className="rounded-xl bg-[#C85F45] px-4 py-2 text-xs font-medium text-white hover:bg-[#B45038] cursor-pointer"
                >
                  Thử lại
                </button>
              </>
            ) : (
              <>
                <BarChart3 className="w-9 h-9 text-neutral-300" />
                <div>
                  <p className="text-sm font-medium text-neutral-500">
                    Chưa có dữ liệu trong 30 phút qua
                  </p>
                  <p className="text-xs text-neutral-400 mt-1">
                    Biểu đồ sẽ hiển thị khi có số đo mới được lưu.
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 text-sm text-neutral-500">
        <p>
          {history
            ? `Trung bình mỗi phút · ${countFormat.format(history.sampleCount)} mẫu đo`
            : "Lịch sử nhiệt độ (°C) và độ ẩm đất (%)"}
        </p>
        <p>
          {history?.lastRecordedAt
            ? `Đo gần nhất: ${formatDateTime(history.lastRecordedAt)}`
            : "Chưa có thời điểm đo"}
        </p>
      </div>
    </section>
  );
}
