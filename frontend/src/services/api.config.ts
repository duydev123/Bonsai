// Địa chỉ gốc backend và endpoint tài khoản lấy từ biến môi trường (mặc định localhost:3000)
export const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL ??
  import.meta.env.VITE_API_URL?.replace(/\/api\/users\/?$/, "") ??
  "http://localhost:3000"
).replace(/\/$/, "");

export const AUTH_API_URL = import.meta.env.VITE_API_URL || `${BACKEND_URL}/api/users`;
