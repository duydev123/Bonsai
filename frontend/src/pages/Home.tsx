import React, { useEffect, useState } from "react";
import { useGardenStore } from "../store/garden.store";
import { socket } from "../services/garden.socket";
import Navbar from "../components/Navbar";
import {
  ThermometerSun,
  Droplets,
  Clock,
  Power,
  PowerOff,
  SlidersHorizontal,
  BarChart3,
  Wifi,
  WifiOff,
} from "lucide-react";

type TimeRange = "1h" | "24h" | "7d";

const Home: React.FC = () => {
  const {
    temperature,
    humidity,
    pump,
    mode,
    init,
    turnOn,
    turnOff,
    changeMode,
  } = useGardenStore();

  const [now, setNow] = useState<Date>(() => new Date());
  const [isConnected, setIsConnected] = useState<boolean>(socket.connected);
  const [timeRange, setTimeRange] = useState<TimeRange>("24h");

  useEffect(() => {
    const cleanup = init();
    const timer = setInterval(() => setNow(new Date()), 30000);

    const handleConnect = () => setIsConnected(true);
    const handleDisconnect = () => setIsConnected(false);

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);

    return () => {
      cleanup();
      clearInterval(timer);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
    };
  }, [init]);

  const currentTime = now.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const currentDate = now.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const clampedHumidity =
    humidity !== null ? Math.max(0, Math.min(100, humidity)) : 0;

  return (
    <div className="min-h-screen w-full bg-[#E69079] flex flex-col">
      <Navbar />

      <main className="flex-1 w-full max-w-7xl mx-auto px-6 md:px-12 pt-8 pb-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        <section className="lg:col-span-5 flex flex-col gap-6">

          <div className="card-shadow bg-white rounded-2xl px-6 py-4 flex items-center justify-between gap-3">
            <h1 className="text-lg md:text-xl font-semibold text-neutral-800">
              Giám sát môi trường
            </h1>
            <div className="flex items-center gap-3 text-xs text-neutral-500">
              <span
                className={`inline-flex items-center gap-1 ${
                  isConnected ? "text-emerald-700" : "text-neutral-400"
                }`}
              >
                {isConnected ? (
                  <Wifi className="w-3.5 h-3.5" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isConnected ? "Đã kết nối" : "Mất kết nối"}
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {currentTime}
              </span>
            </div>
          </div>


          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col justify-between min-h-[185px]">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-neutral-500">
                  Nhiệt độ
                </span>
                <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-amber-600">
                  <ThermometerSun className="w-5 h-5" />
                </div>
              </div>

              <div className="my-4">
                {temperature !== null ? (
                  <div className="flex items-baseline gap-1 text-neutral-800">
                    <span className="text-4xl font-semibold tracking-tight">
                      {Math.round(temperature)}
                    </span>
                    <span className="text-xl font-medium text-neutral-500">
                      °C
                    </span>
                  </div>
                ) : (
                  <p className="text-base font-medium text-neutral-400">
                    Đang chờ dữ liệu...
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-400">
                <span>Cảm biến nhiệt độ</span>
                <span>{currentTime}</span>
              </div>
            </div>

            {/* Thẻ Độ ẩm đất */}
            <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col justify-between min-h-[185px]">
              <div className="flex items-stretch justify-between gap-4">
                <div className="flex flex-col justify-between flex-1">
                  <div className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-sky-600">
                      <Droplets className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-medium text-neutral-500">
                      Độ ẩm đất
                    </span>
                  </div>

                  <div className="my-4">
                    {humidity !== null ? (
                      <div className="flex items-baseline gap-1 text-neutral-800">
                        <span className="text-4xl font-semibold tracking-tight">
                          {Math.round(humidity)}
                        </span>
                        <span className="text-xl font-medium text-neutral-500">
                          %
                        </span>
                      </div>
                    ) : (
                      <p className="text-base font-medium text-neutral-400">
                        Đang chờ dữ liệu...
                      </p>
                    )}
                  </div>
                </div>

                {/* Thanh mức độ ẩm */}
                <div className="flex items-center shrink-0">
                  <div className="w-4 h-24 rounded-full bg-neutral-100 p-1 flex flex-col justify-end overflow-hidden">
                    <div
                      className="w-full rounded-full bg-sky-500 transition-all duration-500"
                      style={{
                        height:
                          humidity !== null
                            ? `${Math.max(12, clampedHumidity)}%`
                            : "0%",
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-400">
                <span>Cảm biến độ ẩm</span>
                <span>{currentDate}</span>
              </div>
            </div>
          </div>


          <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-700">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-neutral-800">
                    Điều khiển tưới cây
                  </h2>
                  <p className="text-xs text-neutral-400">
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
              <span className="text-xs font-medium text-neutral-500">
                Chế độ hoạt động
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-neutral-100">
                <button
                  type="button"
                  onClick={() => changeMode("MANUAL")}
                  className={`py-2 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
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
                  className={`py-2 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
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
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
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
                className={`inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  pump === "OFF"
                    ? "bg-neutral-100 border-neutral-200 text-neutral-500"
                    : "bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-50"
                }`}
              >
                <PowerOff className="w-4 h-4" />
                Tắt bơm
              </button>
            </div>

            <p className="text-xs text-neutral-600 leading-relaxed">
              {mode === "AUTO"
                ? "Chế độ tự động: tự động điều khiển thiết bị."
                : "Chế độ thủ công: bấm Bật/Tắt để gửi lệnh trực tiếp đến thiết bị."}
            </p>
          </div>
        </section>


        <section className="lg:col-span-7 flex flex-col h-full">
          <div className="card-shadow bg-white rounded-3xl p-6 flex flex-col flex-1 min-h-[460px]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-700">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base md:text-lg font-semibold text-neutral-800">
                    Biểu đồ lịch sử
                  </h2>
                  <p className="text-xs text-neutral-400">
                    Theo dõi biến thiên độ ẩm đất & nhiệt độ theo thời gian
                  </p>
                </div>
              </div>

    
              <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100">
                {(
                  [
                    { key: "1h", label: "1 giờ" },
                    { key: "24h", label: "24 giờ" },
                    { key: "7d", label: "7 ngày" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTimeRange(item.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      timeRange === item.key
                        ? "bg-white text-neutral-800 soft-pill-shadow"
                        : "text-neutral-500 hover:text-neutral-700"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

      
            <div className="flex-1 rounded-2xl border-2 border-dashed border-neutral-200 bg-neutral-50/70 flex flex-col items-center justify-center p-8 text-center">
              <BarChart3 className="w-10 h-10 text-neutral-300 mb-3" />
              <p className="text-sm font-medium text-neutral-500">
                Khu vực hiển thị biểu đồ Chart.js
              </p>
              <p className="text-xs text-neutral-400 mt-1">
                Khoảng thời gian đang chọn: {timeRange}
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

export default Home;
