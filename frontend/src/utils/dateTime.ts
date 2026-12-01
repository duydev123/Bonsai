const timeZone = "Asia/Ho_Chi_Minh";
const dateTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone, day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const time = new Intl.DateTimeFormat("vi-VN", {
  timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const temperature = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const humidity = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

export const formatDateTime = (value: string | number | Date) => dateTime.format(new Date(value));
export const formatTime = (value: string | number | Date) => time.format(new Date(value));
export const formatTemperature = (value: number) => temperature.format(value);
export const formatHumidity = (value: number) => humidity.format(value);
