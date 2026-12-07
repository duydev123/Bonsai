import bcrypt from "bcrypt";
import { AppError } from "../../utils/ErrorHandler.js";
import { CreateToken } from "../../utils/token.js";
import type {
  AuthResponse,
  UserLogin,
  UserRegister,
  UserResponse,
} from "./types.js";
import { UserModel } from "./user.model.js";

// Biểu thức kiểm tra định dạng email dùng chung khi đăng ký và đăng nhập.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const RegisterService = async (
  data: UserRegister,
): Promise<AuthResponse> => {
  // Chuẩn hóa tên và email, giữ nguyên chuỗi mật khẩu người dùng nhập.
  const username = data.username?.trim();
  const email = data.email?.trim().toLowerCase();
  const password = data.password;

  // Kiểm tra trường bắt buộc trước khi kiểm tra độ dài và mẫu email.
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

  // Kiểm tra email và tên người dùng trùng trước khi tạo tài khoản.
  const existingEmail = await UserModel.findOne({ email });
  if (existingEmail) {
    throw new AppError("Email đã được sử dụng", 400);
  }

  const existingUsername = await UserModel.findOne({ username });
  if (existingUsername) {
    throw new AppError("Tên người dùng đã được sử dụng", 400);
  }

  // Vấn đáp — Băm mật khẩu bằng bcrypt trước khi đưa tài khoản vào MongoDB.
  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = await UserModel.create({
    username,
    email,
    password: hashedPassword,
  });

  // Bỏ mật khẩu đã băm khỏi dữ liệu trả về rồi tạo JWT.
  const userObj = newUser.toObject();
  const { password: _password, ...userWithoutPassword } = userObj;
  const user = userWithoutPassword as UserResponse;
  const token = CreateToken(user);

  return { user, token };
};

// Đăng nhập bằng email đã chuẩn hóa và mật khẩu do người dùng nhập.
export const LoginService = async (data: UserLogin): Promise<AuthResponse> => {
  const email = data.email?.trim().toLowerCase();
  const password = data.password;

  // Kiểm tra thông tin bắt buộc, định dạng email và độ dài mật khẩu.
  if (!email || !password) {
    throw new AppError("Vui lòng nhập đầy đủ email và mật khẩu", 400);
  }

  if (email.length > 100 || !EMAIL_REGEX.test(email)) {
    throw new AppError("Email không đúng định dạng", 400);
  }

  if (password.length < 6 || password.length > 50) {
    throw new AppError("Mật khẩu phải từ 6 đến 50 ký tự", 400);
  }

  // Tìm tài khoản đã đăng ký theo email.
  const existingUser = await UserModel.findOne({ email });
  if (!existingUser) {
    throw new AppError("Email hoặc mật khẩu không đúng", 401);
  }

  // So sánh mật khẩu nhập vào với bản băm đã lưu.
  const isPasswordValid = await bcrypt.compare(password, existingUser.password);
  if (!isPasswordValid) {
    throw new AppError("Email hoặc mật khẩu không đúng", 401);
  }

  // Tạo phản hồi tài khoản đã lọc mật khẩu và token đăng nhập.
  const userObj = existingUser.toObject();
  const { password: _password, ...userWithoutPassword } = userObj;
  const user = userWithoutPassword as UserResponse;
  const token = CreateToken(user);

  return { user, token };
};

// Xác thực tài khoản từ ID trong JWT, loại trường password ngay khi truy vấn.
export const AuthService = async (userId: string): Promise<UserResponse> => {
  const existingUser = await UserModel.findById(userId).select("-password");
  if (!existingUser) {
    throw new AppError("Phiên đăng nhập không hợp lệ", 401);
  }

  return existingUser.toObject() as UserResponse;
};
