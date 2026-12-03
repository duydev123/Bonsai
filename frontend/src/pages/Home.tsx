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

  const [clientNow, setClientNow] = useState(() => Date.now());

  useEffect(() => {
    const cleanup = init();
    const timer = setInterval(() => setClientNow(Date.now()), 1000);

    return () => {
      cleanup();
      clearInterval(timer);
    };
  }, [init]);

  const serverNow = clientNow + serverOffsetMs;
  const currentTime = formatTime(serverNow);
  const sampleTimes = [temperatureUpdatedAt, humidityUpdatedAt].filter((value): value is string => value !== null);
  const stale = sampleTimes.some((value) => serverNow - Date.parse(value) > SENSOR_STALE_MS);
  const statusMessage = sampleTimes.length === 0
    ? "Đang chờ dữ liệu cảm biến"
    : deviceStatus === "offline"
      ? "Chip ngoại tuyến · đang hiển thị số đo cuối"
      : stale
        ? "Chưa nhận số đo mới (quá 15 giây)"
        : "Chip hoạt động · cập nhật mỗi 5 giây";

  const clampedHumidity =
    humidity !== null ? Math.max(0, Math.min(100, humidity)) : 0;

  return (
    <div className="min-h-screen w-full bg-[#E69079] flex flex-col">
      <Navbar />

      <main className="w-full max-w-7xl mx-auto px-6 md:px-12 pt-6 pb-12 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 flex flex-col gap-6">
          <div className="card-shadow bg-white rounded-3xl px-6 py-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-xl md:text-2xl font-semibold text-neutral-800">
                Giám sát môi trường
              </h1>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 shrink-0">
                <Clock className="w-4 h-4" />
                {currentTime}
              </span>
            </div>

            <div className="pt-3 border-t border-neutral-100 flex flex-col gap-2 text-sm">
              <div
                data-testid="telemetry-status"
                role="status"
                className={`inline-flex items-center gap-2 ${
                  stale || deviceStatus === "offline"
                    ? "text-amber-700"
                    : "text-emerald-700"
                }`}
              >
                <Cpu className="w-4 h-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>

              <div
                className={`inline-flex items-center gap-2 ${
                  isConnected ? "text-emerald-700" : "text-neutral-400"
                }`}
              >
                {isConnected ? (
                  <Wifi className="w-4 h-4 shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isConnected ? "Wi-Fi / Kết nối trực tiếp: Đã kết nối" : "Wi-Fi / Kết nối trực tiếp: Mất kết nối"}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col justify-between min-h-[195px]">
              <div className="flex items-center justify-between">
                <span className="text-base font-medium text-neutral-500">
                  Nhiệt độ
                </span>
                <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-amber-600">
                  <ThermometerSun className="w-5 h-5" />
                </div>
              </div>

              <div className="my-4">
                {temperature !== null ? (
                  <div className="flex items-baseline gap-1 text-neutral-800">
                    <span data-testid="temperature-value" className="text-4xl xl:text-5xl font-semibold tracking-tight">
                      {formatTemperature(temperature)}
                    </span>
                    <span className="text-2xl font-medium text-neutral-500">
                      °C
                    </span>
                  </div>
                ) : (
                  <p className="text-lg font-medium text-neutral-400">
                    Đang chờ dữ liệu...
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-start justify-between gap-1 text-[13px] text-neutral-500">
                <span>Cập nhật</span>
                <span data-testid="temperature-updated-at" className="text-right">
                  {temperatureUpdatedAt ? formatDateTime(temperatureUpdatedAt) : "Chưa có số đo"}
                </span>
              </div>
            </div>

            <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col justify-between min-h-[195px]">
              <div className="flex items-stretch justify-between gap-4">
                <div className="flex flex-col justify-between flex-1">
                  <div className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-sky-600">
                      <Droplets className="w-5 h-5" />
                    </div>
                    <span className="text-base font-medium text-neutral-500">
                      Độ ẩm đất
                    </span>
                  </div>

                  <div className="my-4">
                    {humidity !== null ? (
                      <div className="flex items-baseline gap-1 text-neutral-800">
                        <span data-testid="humidity-value" className="text-4xl xl:text-5xl font-semibold tracking-tight">
                          {formatHumidity(humidity)}
                        </span>
                        <span className="text-2xl font-medium text-neutral-500">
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

                <div className="flex items-center shrink-0">
                  <div className="w-4 h-24 rounded-full bg-neutral-100 p-1 flex flex-col justify-end overflow-hidden">
                    <div
                      className="w-full rounded-full bg-sky-500 transition-all duration-500"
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

              <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-start justify-between gap-1 text-[13px] text-neutral-500">
                <span>Cập nhật</span>
                <span data-testid="humidity-updated-at" className="text-right">
                  {humidityUpdatedAt ? formatDateTime(humidityUpdatedAt) : "Chưa có số đo"}
                </span>
              </div>
            </div>
          </div>

          <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-700">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-neutral-800">
                    Điều khiển tưới cây
                  </h2>
                  <p className="text-sm text-neutral-400">
                    Bơm hiện tại:{" "}
                    <span
                      className={
                        pump === "ON"
                          ? "text-emerald-700 font-medium"
                          : "text-neutral-600 font-medium"
                      }
                    >
                      {pump === "ON" ? "Đang bật" : "Đang tắt"}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-neutral-500">
                Chế độ hoạt động
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-neutral-100">
                <button
                  type="button"
                  onClick={() => changeMode("MANUAL")}
                  className={`py-2.5 px-3 rounded-lg text-[15px] font-medium transition-colors cursor-pointer ${
                    mode === "MANUAL"
                      ? "bg-white text-neutral-800 soft-pill-shadow"
                      : "text-neutral-500 hover:text-neutral-700"
                  }`}
                >
                  Thủ công
                </button>
                <button
                  type="button"
                  onClick={() => changeMode("AUTO")}
                  className={`py-2.5 px-3 rounded-lg text-[15px] font-medium transition-colors cursor-pointer ${
                    mode === "AUTO"
                      ? "bg-white text-neutral-800 soft-pill-shadow"
                      : "text-neutral-500 hover:text-neutral-700"
                  }`}
                >
                  Tự động
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={turnOn}
                className={`inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-[15px] font-medium transition-colors cursor-pointer ${
                  pump === "ON"
                    ? "bg-emerald-600 text-white"
                    : "bg-neutral-900 text-white hover:bg-neutral-800"
                }`}
              >
                <Power className="w-4 h-4" />
                Bật bơm
              </button>

              <button
                type="button"
                onClick={turnOff}
                className={`inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-[15px] font-medium border transition-colors cursor-pointer ${
                  pump === "OFF"
                    ? "bg-neutral-100 border-neutral-200 text-neutral-500"
                    : "bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-50"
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

        <section className="lg:col-span-7 flex flex-col min-w-0">
          <SensorHistoryChart />
        </section>
      </main>
    </div>
  );
};

export default Home;
