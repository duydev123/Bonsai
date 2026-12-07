import type { HydratedDocument } from "mongoose";
import type { BaseDocument } from "../../types/global.types.js";

// Thông tin client gửi khi đăng nhập.
export interface UserLogin {
  email: string;
  password: string;
}

// Đăng ký bổ sung tên người dùng.
export interface UserRegister extends UserLogin {
  username: string;
}

// Các trường tài khoản được lưu trong cơ sở dữ liệu.
export interface User {
  username: string;
  email: string;
  password: string;
}

export type UserDocument = HydratedDocument<User>;

// Dữ liệu tài khoản trả ra API loại trường mật khẩu.
export type UserResponse = Omit<User, "password"> & BaseDocument;

// Đăng ký và đăng nhập trả về tài khoản cùng JWT.
export interface AuthResponse {
  user: UserResponse;
  token: string;
}
