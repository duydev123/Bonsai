import axios from "axios";
import { AUTH_API_URL } from "./api.config";
import type {
  ApiResponse,
  AuthData,
  AuthUser,
  LoginPayload,
  RegisterPayload,
} from "../types";

// Khóa lưu JWT trong localStorage
export const TOKEN_KEY = "smart_garden_token";

// Đọc JWT từ localStorage và xóa nếu giá trị không hợp lệ
export const getStoredToken = (): string | null => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token || token === "undefined" || token === "null") {
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }
  return token;
};

// Axios client cho nhóm API tài khoản, tự động gắn Bearer token
const api = axios.create({
  baseURL: AUTH_API_URL,
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Kiểm tra và trích xuất cặp { user, token } từ phản hồi đăng nhập/đăng ký
const extractAuthData = (res: ApiResponse<AuthData>): AuthData => {
  const authData = res.data;
  if (!authData?.token || !authData?.user) {
    throw new Error(
      "Server không trả về token đăng nhập. Hãy khởi động lại backend!",
    );
  }
  return authData;
};

// Gọi API đăng nhập POST /api/users/login
export const loginApi = async (payload: LoginPayload): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/login", payload);
  return extractAuthData(data);
};

// Gọi API đăng ký POST /api/users/register
export const registerApi = async (
  payload: RegisterPayload,
): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/register", payload);
  return extractAuthData(data);
};

// Gọi API xác thực phiên GET /api/users/auth
export const checkAuthApi = async (): Promise<AuthUser> => {
  const { data } = await api.get<ApiResponse<AuthUser>>("/auth");
  if (!data.data) {
    throw new Error("Phiên đăng nhập không hợp lệ");
  }
  return data.data;
};
