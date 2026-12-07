import type { Request, Response } from "express";
import {
  AuthService,
  LoginService,
  RegisterService,
} from "./user.service.js";
import { CatchAsync } from "../../utils/CatchAsync.js";
import { SendResponse } from "../../utils/SendResponse.js";
import { AppError } from "../../utils/ErrorHandler.js";
import type { UserLogin, UserRegister } from "./types.js";

// Nhận dữ liệu đăng ký, chuyển service xử lý và trả HTTP 201.
export const Register = CatchAsync(async (req: Request, res: Response) => {
  const data = req.body as UserRegister;
  const result = await RegisterService(data);
  return SendResponse(res, {
    statusCode: 201,
    msg: "Đăng ký thành công!",
    data: result,
  });
});

// Nhận thông tin đăng nhập, chuyển service xử lý và trả token cùng tài khoản.
export const Login = CatchAsync(async (req: Request, res: Response) => {
  const data = req.body as UserLogin;
  const result = await LoginService(data);
  return SendResponse(res, {
    statusCode: 200,
    msg: "Đăng nhập thành công!",
    data: result,
  });
});

// Dùng ID do middleware xác thực gắn vào request để lấy tài khoản hiện tại.
export const Auth = CatchAsync(async (req: Request, res: Response) => {
  const userId = req.user?._id;
  if (!userId) {
    throw new AppError("Phiên đăng nhập không hợp lệ", 401);
  }

  const user = await AuthService(userId);
  return SendResponse(res, {
    statusCode: 200,
    msg: "Xác thực thành công!",
    data: user,
  });
});
