import axios from "axios";
import type {
  ApiResponse,
  AuthData,
  AuthUser,
  LoginPayload,
  RegisterPayload,
} from "../types/auth";

export const TOKEN_KEY = "smart_garden_token";

export const getStoredToken = (): string | null => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token || token === "undefined" || token === "null") {
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }
  return token;
};

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:3000/api/users",
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const extractAuthData = (res: ApiResponse<AuthData>): AuthData => {
  const authData = res.data;
  if (!authData?.token || !authData?.user) {
    throw new Error(
      "Server không trả về token đăng nhập. Hãy khởi động lại backend!",
    );
  }
  return authData;
};

export const loginApi = async (payload: LoginPayload): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/login", payload);
  return extractAuthData(data);
};

export const registerApi = async (
  payload: RegisterPayload,
): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/register", payload);
  return extractAuthData(data);
};

export const checkAuthApi = async (): Promise<AuthUser> => {
  const { data } = await api.get<ApiResponse<AuthUser>>("/auth");
  if (!data.data) {
    throw new Error("Phiên đăng nhập không hợp lệ");
  }
  return data.data;
};
