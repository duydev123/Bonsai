export const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL ??
  import.meta.env.VITE_API_URL?.replace(/\/api\/users\/?$/, "") ??
  "http://localhost:3000"
).replace(/\/$/, "");

export const AUTH_API_URL = import.meta.env.VITE_API_URL || `${BACKEND_URL}/api/users`;
export const DEVICE_ID: string | undefined = import.meta.env.VITE_DEVICE_ID || undefined;
