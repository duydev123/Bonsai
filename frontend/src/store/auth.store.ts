import { create } from "zustand";
import axios from "axios";
import toast from "react-hot-toast";
import {
  TOKEN_KEY,
  checkAuthApi,
  getStoredToken,
  loginApi,
  registerApi,
} from "../services/auth.service";
import type { AuthUser, LoginPayload, RegisterPayload } from "../types/auth";

// Dữ liệu phiên và các thao tác xác thực trong Zustand.
interface AuthState {
  user: AuthUser | null;
  token: string | null;

  login: (payload: LoginPayload) => Promise<boolean>;
  register: (payload: RegisterPayload) => Promise<boolean>;
  checkAuth: () => Promise<void>;
  logout: () => void;
}

// Ưu tiên thông báo lỗi từ backend, sau đó dùng lỗi cục bộ hoặc thông báo mặc định.
const getErrorMsg = (err: unknown, fallback: string) => {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.msg || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
};

// Nạp JWT từ localStorage khi tạo store.
export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),

  // Đăng nhập, lưu JWT và tài khoản, rồi thông báo kết quả cho trang.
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

  // Đăng ký và tạo phiên ngay từ phản hồi của API.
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

  // Kiểm tra token đã lưu bằng API xác thực khi ứng dụng khởi tạo.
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
      // Chỉ xóa phiên lỗi nếu localStorage vẫn đang giữ token đã được kiểm tra.
      if (localStorage.getItem(TOKEN_KEY) === currentToken) {
        localStorage.removeItem(TOKEN_KEY);
        set({ user: null, token: null });
      }
    }
  },

  // Xóa JWT và dữ liệu tài khoản khi người dùng đăng xuất.
  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    set({ user: null, token: null });
    toast.success("Đã đăng xuất!");
  },
}));
