import axios from "axios";
import type {
  ApiResponse,
  AuthData,
  AuthUser,
  LoginPayload,
  RegisterPayload,
} from "../types/auth";

export const TOKEN_KEY = "smart_garden_token";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:3000/api/users",
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const loginApi = async (payload: LoginPayload): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/login", payload);
  return data.data!;
};

export const registerApi = async (
  payload: RegisterPayload,
): Promise<AuthData> => {
  const { data } = await api.post<ApiResponse<AuthData>>("/register", payload);
  return data.data!;
};

export const checkAuthApi = async (): Promise<AuthUser> => {
  const { data } = await api.get<ApiResponse<AuthUser>>("/auth");
  return data.data!;
};
