import React, { useEffect, useState } from "react";
import { useGardenStore } from "../store/garden.store";
import Navbar from "../components/Navbar";
import SensorHistoryChart from "../components/SensorHistoryChart";
import { formatDateTime, formatHumidity, formatTemperature, formatTime } from "../utils/dateTime";
import { SENSOR_STALE_MS } from "../utils/telemetry";
import {
  ThermometerSun,
  Droplets,
  Clock,
  Cpu,
  Power,
  PowerOff,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from "lucide-react";

// Trang giám sát và tưới cây, lấy số đo hiện tại cùng các thao tác từ store.
const Home: React.FC = () => {
  const {
    temperature,
    humidity,
    temperatureUpdatedAt,
    humidityUpdatedAt,
    deviceStatus,
    isConnected,
    serverOffsetMs,
    pump,
    mode,
    init,
    turnOn,
    turnOff,
    changeMode,
  } = useGardenStore();

  // Cập nhật đồng hồ mỗi giây để tính tuổi số đo ngay cả khi thiếu mẫu mới.
  const [clientNow, setClientNow] = useState(() => Date.now());

  useEffect(() => {
    // Khởi tạo Socket.IO và đồng bộ snapshot HTTP khi trang được mở.
    const cleanup = init();
    const timer = setInterval(() => setClientNow(Date.now()), 1000);

    // Dọn bộ lắng nghe và đồng hồ khi rời trang.
    return () => {
      cleanup();
      clearInterval(timer);
    };
  }, [init]);

  // Ước lượng giờ server từ giờ trình duyệt cộng độ lệch đã tính trong store.
  const serverNow = clientNow + serverOffsetMs;
  const currentTime = formatTime(serverNow);
  // Dựa vào timestamp của từng cảm biến để phát hiện dữ liệu cũ hơn 15 giây.
  const sampleTimes = [temperatureUpdatedAt, humidityUpdatedAt].filter((value): value is string => value !== null);
  const stale = sampleTimes.some((value) => serverNow - Date.parse(value) > SENSOR_STALE_MS);
  const isChipHealthy = sampleTimes.length > 0 && deviceStatus !== "offline" && !stale;
  // Chọn thông báo tùy theo có mẫu, trạng thái MQTT của chip và tuổi mẫu.
  const statusMessage = sampleTimes.length === 0
    ? "Đang chờ dữ liệu cảm biến"
    : deviceStatus === "offline"
      ? "Chip ngoại tuyến · đang hiển thị số đo cuối"
      : stale
        ? "Chưa nhận số đo mới (quá 15 giây)"
        : "Chip hoạt động · cập nhật mỗi 5 giây";

  // Giới hạn chiều cao thanh đo ở khoảng 0–100%.
  const clampedHumidity =
    humidity !== null ? Math.max(0, Math.min(100, humidity)) : 0;

  return (
    <div className="min-h-screen w-full canvas-bg flex flex-col">
      <Navbar />

      <main className="w-full max-w-7xl mx-auto px-6 md:px-12 pt-6 pb-12 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 flex flex-col gap-6">
          {/* Thẻ Giám sát môi trường */}
          <div className="card-shadow rounded-3xl px-6 py-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-xl md:text-2xl font-bold text-neutral-950 tracking-tight">
                Giám sát môi trường
              </h1>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-neutral-100 border border-neutral-300/80 inset-well text-sm font-semibold text-neutral-800 tabular-nums shrink-0">
                <Clock className="w-3.5 h-3.5 text-neutral-700" />
                {currentTime}
              </span>
            </div>

            {/* Hiển thị riêng trạng thái chip ESP32 và kết nối Socket.IO giữa web với backend. */}
            <div className="rounded-2xl bg-[#F5F1EE] border border-neutral-300/70 inset-well px-4 py-3 flex flex-col gap-2 text-sm">
              <div
                data-testid="telemetry-status"
                role="status"
                className={`inline-flex items-center gap-2.5 font-semibold ${
                  isChipHealthy ? "text-emerald-900" : "text-amber-900"
                }`}
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  {isChipHealthy && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      isChipHealthy ? "bg-emerald-600" : "bg-amber-600"
                    }`}
                  />
                </span>
                <Cpu className="w-4 h-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>

              {/* Chỉ báo kết nối Socket.IO của trình duyệt. */}
              <div
                className={`inline-flex items-center gap-2.5 font-semibold ${
                  isConnected ? "text-emerald-900" : "text-neutral-700"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                    isConnected ? "bg-emerald-600" : "bg-neutral-400"
                  }`}
                />
                {isConnected ? (
                  <Wifi className="w-4 h-4 shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isConnected
                    ? "Wi-Fi / Kết nối trực tiếp: Đã kết nối"
                    : "Wi-Fi / Kết nối trực tiếp: Mất kết nối"}
                </span>
              </div>
            </div>
          </div>

          {/* Cặp thẻ Cảm biến */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* Thẻ Nhiệt độ */}
            <div className="card-shadow relative overflow-hidden rounded-3xl p-6 flex flex-col justify-between min-h-50">
              <div className="pointer-events-none absolute -top-10 -right-10 w-28 h-28 rounded-full bg-amber-400/12 blur-2xl" />

              <div className="relative flex items-center justify-between">
                <span className="text-base font-semibold text-neutral-700">
                  Nhiệt độ
                </span>
                <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-amber-50 to-orange-100/80 border border-amber-200/70 shadow-xs flex items-center justify-center text-amber-700">
                  <ThermometerSun className="w-5 h-5" />
                </div>
              </div>

              <div className="relative my-4">
                {/* Hiển thị nhiệt độ từ store và chờ mẫu đầu tiên khi giá trị còn null. */}
                {temperature !== null ? (
                  <div className="flex items-baseline gap-1 text-neutral-950 tabular-nums">
                    <span data-testid="temperature-value" className="text-4xl xl:text-5xl font-bold tracking-tight">
                      {formatTemperature(temperature)}
                    </span>
                    <span className="text-2xl font-semibold text-neutral-500">
                      °C
                    </span>
                  </div>
                ) : (
                  <p className="text-lg font-medium text-neutral-400">
                    Đang chờ dữ liệu...
                  </p>
                )}
              </div>

              <div className="relative flex flex-col gap-2.5">
                <div className="h-[2.5px] w-full rounded-full bg-linear-to-r from-amber-600 via-amber-400/80 to-neutral-200" />
                {/* Hiển thị giờ nhận mẫu nhiệt độ theo giờ Việt Nam. */}
                <div className="flex flex-wrap items-start justify-between gap-1 text-[13px] font-medium text-neutral-700">
                  <span className="font-semibold text-neutral-800">Cập nhật</span>
                  <span data-testid="temperature-updated-at" className="text-right tabular-nums text-neutral-600">
                    {temperatureUpdatedAt ? formatDateTime(temperatureUpdatedAt) : "Chưa có số đo"}
                  </span>
                </div>
              </div>
            </div>

            {/* Thẻ Độ ẩm đất */}
            <div className="card-shadow relative overflow-hidden rounded-3xl p-6 flex flex-col justify-between min-h-50">
              <div className="pointer-events-none absolute -top-10 -right-10 w-28 h-28 rounded-full bg-sky-400/12 blur-2xl" />

              <div className="relative flex items-stretch justify-between gap-4">
                <div className="flex flex-col justify-between flex-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-sky-50 to-cyan-100/80 border border-sky-200/70 shadow-xs flex items-center justify-center text-sky-700 shrink-0">
                      <Droplets className="w-5 h-5" />
                    </div>
                    <span className="text-base font-semibold text-neutral-700">
                      Độ ẩm đất
                    </span>
                  </div>

                  <div className="my-4">
                    {/* Vấn đáp — Hiển thị độ ẩm đất nhận từ store. Điều kiện khác null cho phép hiển thị 0%. */}
                    {humidity !== null ? (
                      <div className="flex items-baseline gap-1 text-neutral-950 tabular-nums">
                        <span data-testid="humidity-value" className="text-4xl xl:text-5xl font-bold tracking-tight">
                          {formatHumidity(humidity)}
                        </span>
                        <span className="text-2xl font-semibold text-neutral-500">
                          %
                        </span>
                      </div>
                    ) : (
                      <p className="text-lg font-medium text-neutral-400">
                        Đang chờ dữ liệu...
                      </p>
                    )}
                  </div>
                </div>

                {/* Thanh đo độ ẩm lõm có chiều sâu */}
                <div className="flex items-center shrink-0">
                  <div className="w-4.5 h-26 rounded-full bg-neutral-100 border border-neutral-200/70 inset-well p-1 flex flex-col justify-end overflow-hidden">
                    <div
                      className="w-full rounded-full bg-linear-to-t from-sky-600 via-sky-500 to-cyan-400 shadow-[0_0_10px_rgba(14,165,233,0.45)] transition-all duration-500"
                      style={{
                        height:
                          humidity !== null
                            ? `${clampedHumidity}%`
                            : "0%",
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="relative flex flex-col gap-2.5">
                <div className="h-[2.5px] w-full rounded-full bg-linear-to-r from-sky-600 via-sky-400/80 to-neutral-200" />
                {/* Hiển thị giờ nhận mẫu độ ẩm đất theo giờ Việt Nam. */}
                <div className="flex flex-wrap items-start justify-between gap-1 text-[13px] font-medium text-neutral-700">
                  <span className="font-semibold text-neutral-800">Cập nhật</span>
                  <span data-testid="humidity-updated-at" className="text-right tabular-nums text-neutral-600">
                    {humidityUpdatedAt ? formatDateTime(humidityUpdatedAt) : "Chưa có số đo"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Thẻ Điều khiển tưới cây */}
          <div className="card-shadow rounded-3xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-linear-to-br from-neutral-50 to-neutral-100 border border-neutral-200/80 shadow-xs flex items-center justify-center text-neutral-700">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-neutral-800 tracking-tight">
                    Điều khiển tưới cây
                  </h2>
                  <p className="text-sm text-neutral-400">
                    Bơm hiện tại:{" "}
                    <span
                      className={
                        pump === "ON"
                          ? "text-emerald-700 font-semibold"
                          : "text-neutral-600 font-medium"
                      }
                    >
                      {pump === "ON" ? "Đang bật" : "Đang tắt"}
                    </span>
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide border ${
                  pump === "ON"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-neutral-100/90 border-neutral-200/70 text-neutral-500 inset-well"
                }`}
              >
                <span className="relative flex h-2 w-2">
                  {pump === "ON" && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-70" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      pump === "ON" ? "bg-emerald-500" : "bg-neutral-400"
                    }`}
                  />
                </span>
                {pump === "ON" ? "ON" : "OFF"}
              </span>
            </div>

            {/* Chuyển chế độ bằng changeMode và khóa nút của chế độ đang chọn. */}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-neutral-500">
                Chế độ hoạt động
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-neutral-100/90 border border-neutral-200/70 inset-well">
                <button
                  type="button"
                  disabled={mode === "MANUAL"}
                  onClick={() => changeMode("MANUAL")}
                  className={`py-2.5 px-3 rounded-xl text-[15px] font-medium transition-all ${
                    mode === "MANUAL"
                      ? "bg-white text-neutral-800 soft-pill-shadow cursor-default"
                      : "text-neutral-500 hover:text-neutral-700 cursor-pointer"
                  }`}
                >
                  Thủ công
                </button>
                <button
                  type="button"
                  disabled={mode === "AUTO"}
                  onClick={() => changeMode("AUTO")}
                  className={`py-2.5 px-3 rounded-xl text-[15px] font-medium transition-all ${
                    mode === "AUTO"
                      ? "bg-white text-neutral-800 soft-pill-shadow cursor-default"
                      : "text-neutral-500 hover:text-neutral-700 cursor-pointer"
                  }`}
                >
                  Tự động
                </button>
              </div>
            </div>

            {/* Vấn đáp — Nút Bật/Tắt gọi turnOn hoặc turnOff trong store để gửi lệnh. */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={pump === "ON"}
                onClick={turnOn}
                className={`inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-[15px] font-medium transition-all ${
                  pump === "ON"
                    ? "bg-emerald-600 text-white shadow-[0_6px_16px_-4px_rgba(5,150,105,0.45)] cursor-default"
                    : "bg-neutral-900 text-white hover:bg-neutral-800 shadow-[0_6px_14px_-4px_rgba(23,23,23,0.35)] active:scale-[0.98] cursor-pointer"
                }`}
              >
                <Power className="w-4 h-4" />
                Bật bơm
              </button>

              <button
                type="button"
                disabled={pump === "OFF"}
                onClick={turnOff}
                className={`inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-[15px] font-medium border transition-all ${
                  pump === "OFF"
                    ? "bg-neutral-100/90 border-neutral-200/80 text-neutral-400 inset-well cursor-default"
                    : "bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-50 shadow-xs active:scale-[0.98] cursor-pointer"
                }`}
              >
                <PowerOff className="w-4 h-4" />
                Tắt bơm
              </button>
            </div>

            <p className="text-sm text-neutral-600 leading-relaxed">
              {mode === "AUTO"
                ? "Chế độ tự động: tự động điều khiển thiết bị."
                : "Chế độ thủ công: bấm Bật/Tắt để gửi lệnh đến thiết bị."}
            </p>
          </div>
        </section>

        {/* Biểu đồ tải lịch sử đã lưu độc lập với các thẻ số đo trực tiếp. */}
        <section className="lg:col-span-7 flex flex-col min-w-0">
          <SensorHistoryChart />
        </section>
      </main>
    </div>
  );
};

export default Home;
