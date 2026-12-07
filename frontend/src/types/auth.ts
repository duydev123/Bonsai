// Thông tin tài khoản frontend nhận từ backend.
export interface AuthUser {
  _id: string;
  username: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

// Dữ liệu gửi khi đăng nhập. Đăng ký thêm username.
export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload extends LoginPayload {
  username: string;
}

// Dữ liệu có JWT và tài khoản sau khi đăng ký hoặc đăng nhập.
export interface AuthData {
  user: AuthUser;
  token: string;
}

// Cấu trúc phản hồi API theo kiểu dữ liệu T.
export interface ApiResponse<T> {
  success: boolean;
  msg: string;
  data: T | null;
}
