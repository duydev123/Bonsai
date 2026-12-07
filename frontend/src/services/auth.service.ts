import axios from "axios";
import { AUTH_API_URL } from "./api.config";
import type {
  ApiResponse,
  AuthData,
  AuthUser,
  LoginPayload,
  RegisterPayload,
} from "../types/auth";

// Khóa localStorage dành cho JWT của phiên đăng nhập.
export const TOKEN_KEY = "smart_garden_token";

// Đọc JWT và xóa các giá trị rỗng hoặc chuỗi undefined/null bị lưu trước đó.
export const getStoredToken = (): string | null => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token || token === "undefined" || token === "null") {
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }
  return token;
};

// Tạo Axios client riêng cho nhóm API tài khoản.
const api = axios.create({
  baseURL: AUTH_API_URL,
});

// Gắn Bearer token vào yêu cầu tài khoản nếu trình duyệt có phiên đã lưu.
api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Kiểm tra phản hồi đăng nhập/đăng ký có cả JWT và dữ liệu tài khoản.
const extractAuthData = (res: ApiResponse<AuthData>): AuthData => {
  const authData = res.data;
  if (!authData?.token || !authData?.user) {
    throw new Error(
      "Server không trả về token đăng nhập. Hãy khởi động lại backend!",
    );
  }
  return authData;
};

// Gửi email và mật khẩu tới POST /api/users/login.
export const loginApi = async (payload: LoginPayload): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/login", payload);
  return extractAuthData(data);
};

// Gửi tên, email và mật khẩu tới POST /api/users/register.
export const registerApi = async (
  payload: RegisterPayload,
): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/register", payload);
  return extractAuthData(data);
};

// Lấy tài khoản của phiên hiện tại từ GET /api/users/auth.
export const checkAuthApi = async (): Promise<AuthUser> => {
  const { data } = await api.get<ApiResponse<AuthUser>>("/auth");
  if (!data.data) {
    throw new Error("Phiên đăng nhập không hợp lệ");
  }
  return data.data;
};
