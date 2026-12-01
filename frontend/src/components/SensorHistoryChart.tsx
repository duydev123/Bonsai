import { useEffect, useId, useRef, useState } from "react";
import {
  BarController,
  BarElement,
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import type { ChartOptions, Plugin, ScatterDataPoint } from "chart.js";
import { AlertCircle, BarChart3, RefreshCw } from "lucide-react";
import useSensorHistory from "../hooks/useSensorHistory";
import type { SensorHistory, TimeRange } from "../types/garden";

type MixedChartType = "bar" | "line";

Chart.register(
  BarController, BarElement, LineController, LineElement, PointElement,
  LinearScale, Tooltip, Legend,
);

const ranges: { key: TimeRange; label: string }[] = [
  { key: "1h", label: "1 giờ" },
  { key: "24h", label: "24 giờ" },
  { key: "7d", label: "7 ngày" },
];
const vietnamTimeZone = "Asia/Ho_Chi_Minh";
const temperatureFormat = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const humidityFormat = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 1,
});
const countFormat = new Intl.NumberFormat("vi-VN");
const dateTimeFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: vietnamTimeZone,
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
  timeZoneName: "short",
});

function formatDateTime(timestamp: string | number) {
  return dateTimeFormat.format(new Date(timestamp));
}

function aggregationLabel(bucketMs: number) {
  if (bucketMs === 300_000) return "Trung bình mỗi 5 phút";
  if (bucketMs === 3_600_000) return "Trung bình mỗi giờ";
  if (bucketMs === 21_600_000) return "Trung bình mỗi 6 giờ";
  return "Giá trị trung bình theo khoảng thời gian";
}

interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// Vẽ mọi giá trị, kể cả khi không rê chuột; dịch nhãn khi hai chuỗi ở gần nhau.
const valueLabels: Plugin<MixedChartType> = {
  id: "sensor-value-labels",
  afterDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    if (chartArea.width <= 0 || chartArea.height <= 0) return;

    const labels: { x: number; y: number; text: string; color: string }[] = [];
    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (!chart.isDatasetVisible(datasetIndex)) return;
      const meta = chart.getDatasetMeta(datasetIndex);
      const isTemperature = dataset.type === "line";
      meta.data.forEach((element, index) => {
        const point = dataset.data[index];
        const value = point && typeof point === "object" && "y" in point ? point.y : null;
        if (typeof value !== "number" || !Number.isFinite(value) || !Number.isFinite(element.x) || !Number.isFinite(element.y)) return;
        labels.push({
          x: element.x,
          y: element.y,
          text: isTemperature
            ? `${temperatureFormat.format(value)}°C`
            : `${humidityFormat.format(value)}%`,
          color: isTemperature ? "#92400e" : "#075985",
        });
      });
    });

    ctx.save();
    ctx.font = '600 11px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const occupied: LabelBox[] = [];

    labels.sort((a, b) => a.x - b.x).forEach((label) => {
      const halfWidth = ctx.measureText(label.text).width / 2 + 4;
      const x = Math.max(chartArea.left + halfWidth, Math.min(chartArea.right - halfWidth, label.x));
      const preferredY = Math.max(chartArea.top + 9, Math.min(chartArea.bottom - 9, label.y - 13));
      let y = preferredY;
      let box: LabelBox = { left: x - halfWidth, right: x + halfWidth, top: y - 8, bottom: y + 8 };

      // Không bỏ bớt nhãn khi biểu đồ dày: thử các hàng trên/dưới điểm đo.
      for (let attempt = 0; attempt <= 40; attempt += 1) {
        const distance = Math.ceil(attempt / 2) * 19;
        const offset = attempt % 2 === 1 ? -distance : distance;
        const candidateY = preferredY + offset;
        if (candidateY < chartArea.top + 9 || candidateY > chartArea.bottom - 9) continue;
        const candidate = { left: x - halfWidth, right: x + halfWidth, top: candidateY - 8, bottom: candidateY + 8 };
        const overlaps = occupied.some((other) =>
          candidate.left < other.right + 2 && candidate.right > other.left - 2
          && candidate.top < other.bottom + 2 && candidate.bottom > other.top - 2,
        );
        if (!overlaps) {
          y = candidateY;
          box = candidate;
          break;
        }
      }

      occupied.push(box);
      if (Math.abs(y - label.y) > 22 || Math.abs(x - label.x) > 5) {
        ctx.beginPath();
        ctx.moveTo(label.x, label.y);
        ctx.lineTo(x, y + (label.y > y ? 8 : -8));
        ctx.strokeStyle = "rgba(115, 115, 115, 0.5)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.strokeText(label.text, x, y);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, x, y);
    });
    ctx.restore();
  },
};

function chartOptions(range: TimeRange, history: SensorHistory | null): ChartOptions<MixedChartType> {
  const tickFormat = new Intl.DateTimeFormat("vi-VN", {
    timeZone: vietnamTimeZone,
    ...(range === "7d"
      ? { day: "2-digit", month: "2-digit" } as const
      : { hour: "2-digit", minute: "2-digit" } as const),
  });

  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    parsing: false,
    normalized: true,
    font: { family: '"Be Vietnam Pro", sans-serif' },
    interaction: { mode: "index", intersect: false },
    layout: { padding: { top: 12 } },
    plugins: {
      legend: {
        position: "bottom",
        labels: { usePointStyle: true, boxWidth: 10, boxHeight: 8, padding: 20, color: "#525252", font: { size: 11 } },
      },
      tooltip: {
        backgroundColor: "#262626",
        padding: 12,
        callbacks: {
          title: (items) => {
            const timestamp = items[0]?.parsed.x;
            return typeof timestamp === "number" ? formatDateTime(timestamp) : "";
          },
          label: (item) => {
            const value = item.parsed.y;
            if (value === null) return `${item.dataset.label}: —`;
            return item.dataset.type === "line"
              ? `Nhiệt độ: ${temperatureFormat.format(value)} °C`
              : `Độ ẩm đất: ${humidityFormat.format(value)} %`;
          },
          afterBody: (items) => {
            const point = history?.points[items[0]?.dataIndex];
            return point ? `Trung bình từ ${countFormat.format(point.sampleCount)} mẫu đo` : "";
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
        title: { display: true, text: "Thời gian · Giờ Việt Nam (GMT+7)", color: "#737373", font: { size: 11 } },
        grid: { display: false },
        border: { color: "#e5e5e5" },
        ticks: {
          maxTicksLimit: range === "7d" ? 8 : 10,
          maxRotation: 0,
          color: "#737373",
          font: { size: 10 },
          callback: (value) => tickFormat.format(new Date(Number(value))),
        },
      },
      temperature: {
        type: "linear",
        position: "left",
        suggestedMin: 0,
        suggestedMax: 50,
        grace: "10%",
        title: { display: true, text: "Nhiệt độ (°C)", color: "#b45309", font: { size: 11 } },
        grid: { color: "#f0f0f0" },
        border: { display: false },
        ticks: { color: "#b45309", maxTicksLimit: 6, font: { size: 10 } },
      },
      moisture: {
        type: "linear",
        position: "right",
        min: 0,
        max: 100,
        title: { display: true, text: "Độ ẩm đất (%)", color: "#0369a1", font: { size: 11 } },
        grid: { drawOnChartArea: false },
        border: { display: false },
        ticks: { color: "#0369a1", maxTicksLimit: 6, font: { size: 10 } },
      },
    },
  };
}

export default function SensorHistoryChart() {
  const [range, setRange] = useState<TimeRange>("1h");
  const { history, loading, error, refresh } = useSensorHistory(range);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart<MixedChartType, ScatterDataPoint[]> | null>(null);
  const followLatestRef = useRef(true);
  const headingId = useId();
  const summaryId = useId();
  const currentHistory = history?.range === range ? history : null;
  const points = currentHistory?.points;
  const hasPoints = Boolean(points?.length);
  const rangeLabel = ranges.find((item) => item.key === range)?.label;
  const minimumChartWidth = Math.max(560, (points?.length ?? 0) * 66 + 120);

  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart<MixedChartType, ScatterDataPoint[]>(canvasRef.current, {
      type: "bar",
      data: { datasets: [] },
      options: chartOptions("1h", null),
      plugins: [valueLabels],
    });
    chartRef.current = chart;
    return () => {
      chart.destroy();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const historyPoints = currentHistory?.points ?? [];
    chart.data.datasets = [
      {
        type: "line",
        order: 1,
        label: "Nhiệt độ (°C) · đường",
        yAxisID: "temperature",
        borderColor: "#d97706",
        backgroundColor: "#d97706",
        borderWidth: 2.5,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointHitRadius: 12,
        pointBackgroundColor: "#d97706",
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        tension: 0,
        spanGaps: (currentHistory?.bucketMs ?? 300_000) * 2,
        data: historyPoints.map((point) => ({ x: Date.parse(point.timestamp), y: point.temperature })),
      },
      {
        type: "bar",
        order: 2,
        label: "Độ ẩm đất (%) · cột",
        yAxisID: "moisture",
        backgroundColor: "rgba(14, 165, 233, 0.5)",
        borderColor: "#0284c7",
        borderWidth: 1,
        borderRadius: 4,
        barThickness: 24,
        maxBarThickness: 32,
        categoryPercentage: 0.8,
        barPercentage: 0.85,
        grouped: false,
        data: historyPoints.map((point) => ({ x: Date.parse(point.timestamp), y: point.moisture })),
      },
    ];
    chart.options = chartOptions(range, currentHistory);
    chart.update("none");
    // Kích thước vùng cuộn thay đổi theo số điểm nhưng vẫn dùng cùng chart instance.
    chart.resize();
  }, [currentHistory, range]);

  useEffect(() => {
    followLatestRef.current = true;
  }, [range]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !currentHistory?.points.length || !followLatestRef.current) return;

    const showLatest = () => {
      // Lần mở đầu và khi đổi khoảng luôn nhìn thấy các số đo mới ở cuối biểu đồ.
      // Chỉ bám theo số đo mới nếu người dùng chưa cuộn về phần lịch sử.
      if (followLatestRef.current) {
        container.scrollLeft = container.scrollWidth - container.clientWidth;
      }
    };
    showLatest();
    const frame = window.requestAnimationFrame(showLatest);
    return () => window.cancelAnimationFrame(frame);
  }, [currentHistory, range]);

  return (
    <section aria-labelledby={headingId} className="card-shadow bg-white rounded-3xl p-5 sm:p-6 flex flex-col flex-1 min-h-[460px] min-w-0 max-w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-700 shrink-0">
            <BarChart3 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id={headingId} className="text-base md:text-lg font-semibold text-neutral-800">Biểu đồ lịch sử</h2>
            <p className="text-xs text-neutral-400 mt-0.5">Nhiệt độ dạng đường · Độ ẩm đất dạng cột</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100" role="group" aria-label="Khoảng thời gian biểu đồ">
            {ranges.map((item) => (
              <button key={item.key} type="button" aria-pressed={range === item.key} onClick={() => setRange(item.key)} className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C85F45] ${range === item.key ? "bg-white text-neutral-800 soft-pill-shadow" : "text-neutral-500 hover:text-neutral-700"}`}>
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={refresh} disabled={loading} aria-label="Làm mới biểu đồ" title="Làm mới biểu đồ" className="p-2.5 rounded-xl border border-neutral-200 text-neutral-500 hover:bg-neutral-50 cursor-pointer disabled:opacity-50 disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C85F45]">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="min-h-5 mb-2 text-xs text-neutral-500" role="status">
        {loading && hasPoints ? "Đang cập nhật dữ liệu…" : "Tự cập nhật khi có số đo mới"}
      </p>
      {error && hasPoints && (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <p className="flex-1">Chưa cập nhật được dữ liệu. Đang hiển thị lần tải thành công trước. {error}</p>
          <button type="button" onClick={refresh} disabled={loading} className="font-semibold underline cursor-pointer disabled:opacity-50">Thử lại</button>
        </div>
      )}

      <div className="relative min-w-0 max-w-full" aria-busy={loading}>
        <div
          ref={scrollRef}
          onScroll={(event) => {
            const container = event.currentTarget;
            followLatestRef.current = container.scrollWidth - container.clientWidth - container.scrollLeft <= 24;
          }}
          className="overflow-x-auto max-w-full rounded-xl focus-visible:outline-2 focus-visible:outline-[#C85F45]"
          tabIndex={hasPoints ? 0 : -1}
          role="region"
          aria-label="Biểu đồ có thể cuộn ngang để xem tất cả giá trị"
        >
          <div className="relative h-[350px] sm:h-[390px]" style={{ minWidth: hasPoints ? minimumChartWidth : undefined }}>
            <canvas ref={canvasRef} role="img" aria-label={`Biểu đồ nhiệt độ dạng đường và độ ẩm đất dạng cột trong ${rangeLabel} qua`} aria-describedby={summaryId} className={hasPoints ? "" : "opacity-0"}>
              Xem dữ liệu nhiệt độ và độ ẩm trong bảng mô tả biểu đồ.
            </canvas>
          </div>
        </div>
        {!hasPoints && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-neutral-50/70 p-6 text-center">
            {loading ? (
              <>
                <RefreshCw className="w-7 h-7 text-neutral-400 animate-spin" aria-hidden="true" />
                <p className="text-sm text-neutral-500" role="status">Đang tải lịch sử đo…</p>
              </>
            ) : error ? (
              <>
                <AlertCircle className="w-8 h-8 text-[#C85F45]" aria-hidden="true" />
                <div role="alert">
                  <p className="text-sm font-medium text-neutral-700">Không tải được lịch sử đo</p>
                  <p className="text-xs text-neutral-500 mt-1">{error}</p>
                </div>
                <button type="button" onClick={refresh} className="rounded-xl bg-[#C85F45] px-4 py-2 text-xs font-medium text-white hover:bg-[#B45038] cursor-pointer">Thử lại</button>
              </>
            ) : (
              <>
                <BarChart3 className="w-9 h-9 text-neutral-300" aria-hidden="true" />
                <div role="status">
                  <p className="text-sm font-medium text-neutral-500">Chưa có dữ liệu trong {rangeLabel} qua</p>
                  <p className="text-xs text-neutral-400 mt-1">Biểu đồ sẽ hiển thị khi có số đo mới được lưu.</p>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {hasPoints && <p className="text-xs text-neutral-400 mt-2">Cuộn ngang để xem đủ các mốc và số đo. Thời gian theo giờ Việt Nam (GMT+7).</p>}

      <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 text-xs text-neutral-500">
        <p>{currentHistory ? `${aggregationLabel(currentHistory.bucketMs)} · ${countFormat.format(currentHistory.sampleCount)} mẫu đo` : "Lịch sử nhiệt độ (°C) và độ ẩm đất (%)"}</p>
        <p>{currentHistory?.lastRecordedAt ? `Đo gần nhất: ${formatDateTime(currentHistory.lastRecordedAt)}` : "Chưa có thời điểm đo"}</p>
      </div>

      <div className="sr-only" id={summaryId}>
        {hasPoints && currentHistory ? (
          <table>
            <caption>{aggregationLabel(currentHistory.bucketMs)} trong {rangeLabel} qua, từ {formatDateTime(currentHistory.from)} đến {formatDateTime(currentHistory.to)}. Tổng cộng {countFormat.format(currentHistory.sampleCount)} mẫu đo.</caption>
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Nhiệt độ (°C)</th><th scope="col">Độ ẩm đất (%)</th><th scope="col">Số mẫu đo</th></tr></thead>
            <tbody>{currentHistory.points.map((point) => (
              <tr key={point.timestamp}><th scope="row">{formatDateTime(point.timestamp)}</th><td>{temperatureFormat.format(point.temperature)}</td><td>{humidityFormat.format(point.moisture)}</td><td>{countFormat.format(point.sampleCount)}</td></tr>
            ))}</tbody>
          </table>
        ) : <p>Chưa có dữ liệu biểu đồ cho khoảng thời gian đang chọn.</p>}
      </div>
    </section>
  );
}
