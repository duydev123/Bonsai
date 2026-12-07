import type { NextFunction, Request, Response } from "express";
import { VerifyToken } from "../utils/token.js";
import { CatchAsync } from "../utils/CatchAsync.js";
import { AppError } from "../utils/ErrorHandler.js";

// Middleware xác thực cho các route cần phiên đăng nhập.
export const AuthMiddleWare = CatchAsync(
  async (req: Request, _res: Response, next: NextFunction) => {
    // Chỉ lấy JWT từ header Authorization theo dạng Bearer.
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError("Thiếu token xác thực, vui lòng đăng nhập lại", 401);
    }

    // Tách token khỏi tiền tố Bearer và từ chối nếu phần token bị thiếu.
    const token = authHeader.split(" ")[1];
    if (!token) {
      throw new AppError("Token không hợp lệ", 401);
    }

    // Kiểm tra chữ ký và hạn dùng của JWT.
    const decoded = VerifyToken(token);
    if (!decoded) {
      throw new AppError("Token hết hạn hoặc không hợp lệ", 401);
    }

    // Gắn payload đã xác thực vào request để handler tiếp tục xử lý.
    req.user = decoded;
    next();
  },
);
