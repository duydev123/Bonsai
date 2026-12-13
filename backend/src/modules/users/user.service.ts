import bcrypt from "bcrypt";
import { AppError, CreateToken } from "../../utils/index.js";
import type {
  AuthResponse,
  UserLogin,
  UserRegister,
  UserResponse,
} from "./types.js";
import { UserModel } from "./user.model.js";

// Biểu thức kiểm tra định dạng email
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Đăng ký tài khoản mới: kiểm tra dữ liệu, băm mật khẩu bcrypt, lưu DB và trả về JWT
export const RegisterService = async (
  data: UserRegister,
): Promise<AuthResponse> => {
  const username = data.username?.trim();
  const email = data.email?.trim().toLowerCase();
  const password = data.password;

  if (!username || !email || !password) {
    throw new AppError("Vui lòng nhập đầy đủ tên người dùng, email và mật khẩu", 400);
  }

  if (username.length < 3 || username.length > 30) {
    throw new AppError("Tên người dùng phải từ 3 đến 30 ký tự", 400);
  }

  if (email.length > 100 || !EMAIL_REGEX.test(email)) {
    throw new AppError("Email không đúng định dạng", 400);
  }

  if (password.length < 6 || password.length > 50) {
    throw new AppError("Mật khẩu phải từ 6 đến 50 ký tự", 400);
  }

  const existingEmail = await UserModel.findOne({ email });
  if (existingEmail) {
    throw new AppError("Email đã được sử dụng", 400);
  }

  const existingUsername = await UserModel.findOne({ username });
  if (existingUsername) {
    throw new AppError("Tên người dùng đã được sử dụng", 400);
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = await UserModel.create({
    username,
    email,
    password: hashedPassword,
  });

  const userObj = newUser.toObject();
  const { password: _password, ...userWithoutPassword } = userObj;
  const user = userWithoutPassword as UserResponse;
  const token = CreateToken(user);

  return { user, token };
};

// Đăng nhập: xác thực email, đối chiếu mật khẩu bcrypt và cấp JWT
export const LoginService = async (data: UserLogin): Promise<AuthResponse> => {
  const email = data.email?.trim().toLowerCase();
  const password = data.password;

  if (!email || !password) {
    throw new AppError("Vui lòng nhập đầy đủ email và mật khẩu", 400);
  }

  if (email.length > 100 || !EMAIL_REGEX.test(email)) {
    throw new AppError("Email không đúng định dạng", 400);
  }

  if (password.length < 6 || password.length > 50) {
    throw new AppError("Mật khẩu phải từ 6 đến 50 ký tự", 400);
  }

  const existingUser = await UserModel.findOne({ email });
  if (!existingUser) {
    throw new AppError("Email hoặc mật khẩu không đúng", 401);
  }

  const isPasswordValid = await bcrypt.compare(password, existingUser.password);
  if (!isPasswordValid) {
    throw new AppError("Email hoặc mật khẩu không đúng", 401);
  }

  const userObj = existingUser.toObject();
  const { password: _password, ...userWithoutPassword } = userObj;
  const user = userWithoutPassword as UserResponse;
  const token = CreateToken(user);

  return { user, token };
};

// Lấy thông tin tài khoản hiện tại theo userId từ JWT (loại bỏ trường password)
export const AuthService = async (userId: string): Promise<UserResponse> => {
  const existingUser = await UserModel.findById(userId).select("-password");
  if (!existingUser) {
    throw new AppError("Phiên đăng nhập không hợp lệ", 401);
  }

  return existingUser.toObject() as UserResponse;
};
