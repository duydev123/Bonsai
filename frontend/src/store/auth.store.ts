import { create } from "zustand";
import axios from "axios";
import toast from "react-hot-toast";
import {
  TOKEN_KEY,
  checkAuthApi,
  loginApi,
  registerApi,
} from "../services/auth.service";
import type { AuthUser, LoginPayload, RegisterPayload } from "../types/auth";

interface AuthState {
  user: AuthUser | null;
  token: string | null;

  login: (payload: LoginPayload) => Promise<boolean>;
  register: (payload: RegisterPayload) => Promise<boolean>;
  checkAuth: () => Promise<void>;
  logout: () => void;
}

const getErrorMsg = (err: unknown, fallback: string) =>
  axios.isAxiosError(err) ? err.response?.data?.msg || fallback : fallback;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: localStorage.getItem(TOKEN_KEY),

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

  checkAuth: async () => {
    if (!localStorage.getItem(TOKEN_KEY)) return;

    try {
      const user = await checkAuthApi();
      set({ user });
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      set({ user: null, token: null });
    }
  },

  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    set({ user: null, token: null });
    toast.success("Đã đăng xuất!");
  },
}));
