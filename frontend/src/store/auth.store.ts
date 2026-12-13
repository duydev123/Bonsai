import { create } from "zustand";
import axios from "axios";
import toast from "react-hot-toast";
import {
  TOKEN_KEY,
  checkAuthApi,
  getStoredToken,
  loginApi,
  registerApi,
} from "../services";
import type { AuthUser, LoginPayload, RegisterPayload } from "../types";

// Trạng thái phiên đăng nhập và các hành động xác thực trong Zustand
interface AuthState {
  user: AuthUser | null;
  token: string | null;

  login: (payload: LoginPayload) => Promise<boolean>;
  register: (payload: RegisterPayload) => Promise<boolean>;
  checkAuth: () => Promise<void>;
  logout: () => void;
}

// Trích xuất thông báo lỗi ưu tiên từ phản hồi backend
const getErrorMsg = (err: unknown, fallback: string) => {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.msg || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
};

// Store quản lý phiên đăng nhập, đồng bộ JWT với localStorage
export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),

  // Đăng nhập, lưu JWT và thông báo kết quả
  login: async (payload) => {
    try {
      const { user, token } = await loginApi(payload);
      localStorage.setItem(TOKEN_KEY, token);
      set({ user, token });
      toast.success("Đăng nhập thành công!");
      return true;
    } catch (err) {
      toast.error(getErrorMsg(err, "Đăng nhập thất bại"));
      return false;
    }
  },

  // Đăng ký tài khoản mới và đăng nhập ngay
  register: async (payload) => {
    try {
      const { user, token } = await registerApi(payload);
      localStorage.setItem(TOKEN_KEY, token);
      set({ user, token });
      toast.success("Đăng ký thành công!");
      return true;
    } catch (err) {
      toast.error(getErrorMsg(err, "Đăng ký thất bại"));
      return false;
    }
  },

  // Kiểm tra tính hợp lệ của JWT đã lưu khi mở ứng dụng
  checkAuth: async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      set({ user: null, token: null });
      return;
    }

    try {
      const user = await checkAuthApi();
      set({ user, token: currentToken });
    } catch {
      if (localStorage.getItem(TOKEN_KEY) === currentToken) {
        localStorage.removeItem(TOKEN_KEY);
        set({ user: null, token: null });
      }
    }
  },

  // Xóa phiên đăng nhập hiện tại
  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    set({ user: null, token: null });
    toast.success("Đã đăng xuất!");
  },
}));
