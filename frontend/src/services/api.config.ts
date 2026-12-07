// Ưu tiên VITE_BACKEND_URL, rồi suy ra từ VITE_API_URL, cuối cùng dùng địa chỉ localhost.
export const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL ??
  import.meta.env.VITE_API_URL?.replace(/\/api\/users\/?$/, "") ??
  "http://localhost:3000"
).replace(/\/$/, "");

// Xác định URL gốc cho nhóm API đăng ký, đăng nhập và xác thực.
export const AUTH_API_URL = import.meta.env.VITE_API_URL || `${BACKEND_URL}/api/users`;
